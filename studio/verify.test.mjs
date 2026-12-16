import {strict as assert} from 'node:assert'
import test from 'node:test'
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fork,spawn,execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import {check,monitor,failed,chooseModel,workerLimit} from './checks.mjs'
import {processStamp,stopGroup} from '../../sulion/scripts/tenant.mjs'
import {loadShared,createShared} from '../dist/app/shared-world.js'
import {DatabaseSync} from 'node:sqlite'

function temp(t){
 const cwd=mkdtempSync(join(tmpdir(),'testament-'))
 t.after(()=>rmSync(cwd,{force:true,recursive:true}))
 return cwd
}
test('failed check reuse, repeat cap, hung descendants and a quiet check',async t=>{
 const cwd=temp(t)
 execFileSync('git',['init','-q'],{cwd})
 const j={cwd,checks:[]}
 const run=()=>check(j,'failing',['node','-e','process.exit(1)'],()=>{})
 const first=await run()
 assert.equal(first.result,'failed')
 assert.equal(await run(),first)
 await assert.rejects(run,/Repeated unchanged/)
 writeFileSync(join(cwd,'change'),'one')
 assert.notEqual(await run(),first)
 const hung=await check(j,'hung',['sh','-c','sleep 300 & wait'],()=>{},180)
 assert.equal(hung.result,'timeout')
 assert.ok(hung.duration<3000)
 const quiet=await check(j,'slow',['node','-e','setTimeout(()=>{},450)'],()=>{},2500)
 assert.equal(quiet.result,'passed')
 assert.ok(quiet.duration>=450)
})
test('worker without an event stream cannot renew its deadline or repeat tests indefinitely',async t=>{
 const cwd=temp(t)
 execFileSync('git',['init','-q'],{cwd})
 writeFileSync(join(cwd,'a.test.mjs'),'await new Promise(resolve=>setTimeout(resolve,250))')
 const child=spawn('sh',['-c','while :; do node --test a.test.mjs; done'],{cwd,detached:true,stdio:'ignore'})
 const group={pid:child.pid,stamp:processStamp(child.pid)}
 const job={cwd,started:Date.now()},seen=new Map()
 const event=once(child,'exit')
 let reason
 try{
   assert.equal(monitor(job,group,seen,job.started+workerLimit),'Worker deadline')
   for(let i=0;i<100&&!reason;i++){await wait(40);reason=monitor(job,group,seen)}
 }finally{stopGroup(group)}
 await event
 assert.equal(reason,'Repeated unchanged command')
})
test('assignment attempts survive provider changes and yield to unrelated work',()=>{
 const q={queue:[{text:'unrelated'}],parked:[]},j={text:'broken'}
 for(let n=1;n<=3;n++){
   j.attempt=n
   j.model=chooseModel('engine',()=>n%2)
   if(n<3){assert.equal(failed(q,j),'in_progress');assert.equal(q.queue.shift(),j)}
   else assert.equal(failed(q,j),'blocked')
 }
 assert.equal(q.parked.length,1)
 assert.equal(q.queue.shift().text,'unrelated')
})
test('the world runs alone, checkpoints and restarts without a phantom player',async t=>{
 const cwd=temp(t)
 let worker
 const start=async()=>{
   worker=fork(new URL('world.mjs',import.meta.url),[cwd])
   return (await once(worker,'message'))[0].state
 }
 const stop=async()=>{const exit=once(worker,'exit');worker.disconnect();await exit}
 try{
   const first=await start()
   const next=(await once(worker,'message'))[0].state
   assert.ok(next.step>first.step)
   assert.notEqual(next.lamp.z,first.lamp.z)
   assert.deepEqual(next.physical,first.physical)
   worker.send({bridge:true,position:'crypt',possessions:['fake']})
   const change=(await once(worker,'message'))[0].state
   assert.equal(change.physical.bridge,true)
   assert.deepEqual(change.possessions,[])
   assert.ok(!('position' in change||'attention' in change||'absence' in change))
   await stop()
   assert.deepEqual(await start(),change)
   const db=new DatabaseSync(join(cwd,'world.sqlite'),{readOnly:true})
   const json=db.prepare('SELECT json FROM checkpoint').get().json
   assert.throws(()=>loadShared(JSON.stringify({...createShared(),version:99})),/Incompatible/)
   assert.deepEqual(loadShared(json),change)
   db.close()
 }finally{if(worker?.connected)await stop()}
})

test('release switching rejects incompatible saves and keeps a compatible checkpoint',async t=>{
 const cwd=temp(t)
 process.env.TESTAMENT_STATE=cwd
 const {promote}=await import('./release.mjs')
 const {read,store,file}=await import('./paths.mjs')
 const {cpSync}=await import('node:fs')
 const db=new DatabaseSync(file('world.sqlite'))
 db.exec('CREATE TABLE checkpoint(id INTEGER PRIMARY KEY, json TEXT)')
 const state=createShared()
 state.possessions=['bell']
 db.prepare('INSERT INTO checkpoint VALUES(1,?)').run(JSON.stringify(state))
 db.close()
 store('release.json',{id:'first'})
 for(const id of ['broken','next'])cpSync('dist',file('builds/'+id),{recursive:true})
 writeFileSync(file('builds/broken/app/shared-world.js'),"export function loadShared(){throw Error('incompatible')}")
 await assert.rejects(promote({id:'broken'},'first'),/incompatible/)
 assert.equal(read('release.json').id,'first')
 await promote({id:'next'},'first')
 assert.equal(read('release.json').previous,'first')
 assert.deepEqual(read('before-switch.json'),state)
})
