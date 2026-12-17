import {strict as assert} from 'node:assert'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {looping,project,select,tick} from './orchestration.mjs'
import {workerLimit} from './checks.mjs'

const now=Date.UTC(2026,11,17)
const phase={phase_id:'a',plan:'Studio',role:'engine',status:'pending',title:'Check input',description:"Don't expand $(touch injected)"}
const live={id:'worker',role:'engine',phase_id:'a',state:'live',started_at:new Date(now-1000)}
const roles={engine:{weight:3,claude:0.2},review:{weight:1,claude:0.8,readOnly:true}}

function setup(t,config=roles){
  const dir=mkdtempSync(join(tmpdir(),'studio-cli-'))
  t.after(()=>rmSync(dir,{force:true,recursive:true}))
  writeFileSync(join(dir,'roles.json'),JSON.stringify(config))
  return dir
}

test('the real subprocess adapter sends JSON to the tenant CLI and recovers from a lost response',async t=>{
  const dir=setup(t)
  const path=process.env.PATH
  t.after(()=>{process.env.PATH=path})
  process.env.PATH=dir
  writeFileSync(join(dir,'sulion'),`#!${process.execPath}
import fs from 'node:fs'
import assert from 'node:assert/strict'
const args=process.argv.slice(2)
assert.equal(process.env.SULION_PTY_ID,undefined)
assert.deepEqual(args.slice(0,3),['project','--tenant','testament'])
const file=import.meta.dirname+'/task'
const state=fs.existsSync(file)?[${JSON.stringify(live)}]:[]
if(args[3]==='list'){
  assert.equal(args[4],'testament')
  console.log(JSON.stringify({sessions:state,assignments:[${JSON.stringify(phase)}]}))
}else if(args[3]==='launch'){
  assert.equal(args[4],'testament')
  fs.appendFileSync(file,fs.readFileSync(0))
  console.error('lost response')
  process.exit(1)
}else{
  assert.deepEqual(args.slice(3),['status','worker'])
  console.log(JSON.stringify({state:'live',operations:[]}))
}`,{mode:0o700})
  await assert.rejects(tick(project,dir,now,()=>0.9),/lost response/)
  await tick(project,dir,now)
  const task=JSON.parse(readFileSync(join(dir,'task')))
  assert.equal(task.phase_id,phase.phase_id)
  assert.equal(task.agent,'codex')
  assert.equal(task.role,'engine')
  assert.ok(task.assignment.includes(phase.description))
})

test('role weights are independent of backlog and provider is drawn on every launch',t=>{
  const dir=setup(t)
  const state={sessions:[],assignments:[phase,{...phase,phase_id:'b'},{...phase,role:'review',phase_id:'c'}]}
  const draw=(a,b)=>{const draws=[a,b];return select(state,dir,now,()=>draws.shift())}
  assert.equal(draw(.74,.19).agent,'claude')
  assert.equal(draw(.74,.2).agent,'codex')
  assert.equal(draw(.75,.3).role,'review')
  assert.equal(draw(.75,.3).agent,'claude')
  assert.equal(draw(.9,.81).agent,'codex')
  assert.equal(draw(.1,.5).phase_id,'a')
})

test('a live writer leaves room for a reader, with no implicit retry of unfinished phases',t=>{
  const dir=setup(t,{...roles,content:roles.engine})
  const assignments=[phase,{...phase,role:'content',phase_id:'b'}]
  assert.equal(select({sessions:[live],assignments},dir),undefined)
  assignments.push({...phase,role:'review',phase_id:'c'})
  assert.equal(select({sessions:[live],assignments},dir).role,'review')
  assert.equal(select({sessions:[live,{...live,role:'review'}],assignments},dir),undefined)
  for(const status of ['in_progress','blocked','completed']){
    assert.equal(select({sessions:[],assignments:[{...phase,status}]},dir),undefined)
  }
})

test('recurring roles reload their skill and respect cadence across restarts',t=>{
  const dir=setup(t,{pm:{weight:1,claude:.5,everyMinutes:30}})
  const idle={sessions:[],assignments:[]}
  assert.equal(select(idle,dir,now),undefined)
  mkdirSync(join(dir,'roles/pm'),{recursive:true})
  const path=join(dir,'roles/pm/SKILL.md')
  writeFileSync(path,'first skill')
  const task=select(idle,dir,now)
  assert.match(task.instructions,/first skill/)
  assert.equal(task.phase_id,undefined)
  const state={...idle,sessions:[{...live,role:'pm',state:'dead'}]}
  assert.equal(select(state,dir,now),undefined)
  writeFileSync(path,'updated skill')
  assert.match(select(state,dir,now+1800000).instructions,/updated skill/)
})

test('repeated checks and overlong workers are interrupted through Sulion',async t=>{
  const dir=setup(t)
  const check={name:'bash',command:'pnpm test'}
  const repeated=[check,check,check]
  assert.equal(looping([check,check]),false)
  assert.equal(looping([check,{name:'apply_patch'},...repeated]),false)
  assert.equal(looping(repeated),true)
  for(const expired of [false,true]){
    const commands=[]
    await tick(async(cmd,target)=>{
      commands.push([cmd,target])
      if(cmd==='list')return {sessions:[live],assignments:[phase]}
      if(cmd==='status')return {state:'live',operations:repeated}
    },dir,now+(expired?workerLimit:0))
    assert.deepEqual(commands.at(-1),['interrupt',live.id])
    assert.equal(commands.length,expired?2:3)
  }
})

test('an unavailable status does not prevent interrupting another overdue session',async t=>{
  const dir=setup(t)
  const overdue={...live,id:'overdue',role:'review',started_at:new Date(now-workerLimit)}
  const interrupted=[]
  await assert.rejects(tick(async(cmd,target)=>{
    if(cmd==='list')return {sessions:[live,overdue],assignments:[]}
    if(cmd==='status')throw Error('status unavailable')
    if(cmd==='interrupt')interrupted.push(target)
  },dir,now),/status unavailable/)
  assert.deepEqual(interrupted,['overdue'])
})
