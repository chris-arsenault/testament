import test from 'node:test'
import {strict as assert} from 'node:assert'
import {chromium} from 'playwright'
import {fork} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,rmSync,writeFileSync,readFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'

test('pairing, two observers, opaque game sandbox and shared restart', {timeout:60000}, async t=>{
 const dir=mkdtempSync(join(tmpdir(),'testament-ui-'))
 const now=Date.now(),stamp=minutes=>new Date(now-minutes*60000)
 const team={
   sessions:[
     {id:'reader',role:'review',state:'live',phase_id:'a',agent:'claude',started_at:stamp(3)},
     {id:'writer',role:'pm',state:'live',agent:'codex',started_at:stamp(9)},
     {id:'prior',role:'engine',state:'dead',phase_id:'c',agent:'codex',started_at:stamp(42),ended_at:stamp(28),exit_code:1}
   ],
   assignments:[
     {phase_id:'a',role:'review',status:'in_progress',title:'Check the return path',description:'Revisit with an older save.'},
     {phase_id:'b',role:'play-tester',status:'pending',title:'Explore on a small screen'},
     {phase_id:'c',role:'engine',status:'in_progress',title:'Restore an earlier save',status_note:'Needs a clean reproduction.'}
   ].map(a=>({...a,plan_id:'p',plan:'Returning to the cathedral',updated_at:stamp(6)}))
 }
 const messages=[
   {id:1,sender_id:'prior',sender_role:'engine',recipient:'pm',body:'[blocked] I couldn’t reproduce the failure in a fresh profile.',created_at:stamp(29)},
   {id:2,sender_id:'writer',sender_role:'pm',recipient:'review',body:'[decision] Compare both saves before changing the loader.',created_at:stamp(7)},
   {id:3,sender_id:'reader',sender_role:'review',recipient:'pm',body:'[dissent] The older save predates the change. Try the same route with both versions.',created_at:stamp(2)},
   {id:4,sender_id:'writer',sender_role:'pm',recipient:'engine',body:'[research] <img src=x onerror=alert(1)> '+'x'.repeat(120),created_at:stamp(1)}
 ]
 writeFileSync(join(dir,'sulion'),`#!/bin/sh
case "$*" in
 "project --tenant testament list testament") echo '${JSON.stringify(team)}';;
 "project --tenant testament messages testament") echo '${JSON.stringify(messages)}';;
 "project --tenant testament status reader"|"project --tenant testament status writer")
 echo '{"state":"live","activity":{"summary":"Reviewing existing saves"},"operations":[{"name":"read_file","command":"private command"}]}';;
 *) exit 1;;
esac
`,{mode:0o700})
 const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']})
 let server,url
 async function start(){
   server=fork('studio/server.mjs',{env:{...process.env,TESTAMENT_STATE:dir,PORT:'0',PATH:dir},silent:true})
   server.stderr.pipe(process.stderr)
   const [line]=await once(server.stdout,'data')
   url='http://127.0.0.1:'+Number(line.toString().trim().split(' ').at(-1))
 }
 async function stop(){const done=once(server,'exit');server.kill();await done}
 t.after(async()=>{await browser.close();if(server.exitCode===null)await stop();rmSync(dir,{recursive:true,force:true})})
 await start()
 const context=await browser.newContext({viewport:{width:600,height:420},hasTouch:true})
 const page=await context.newPage()
 await page.goto(url)
 await page.waitForSelector('#access')
 assert.equal((await context.request.post(url+'/status',{data:{}})).status(),401)
 assert.equal((await context.request.post(url+'/agents',{data:{action:'start'}})).status(),401)
 const code=randomUUID()
 writeFileSync(join(dir,'pair.json'),JSON.stringify({code,until:Date.now()+60000}))
 await page.fill('#pair input',code)
 await page.click('#pair button')
 await page.waitForSelector('#studio')
 assert.equal((await context.request.post(url+'/pair',{data:{code}})).status(),403)
 await page.getByText('2 active').waitFor({timeout:8000})
 await page.getByText('Unfinished').waitFor()
 assert.equal(await page.locator('#history').getByText('Reviewing existing saves',{exact:false}).count(),2)
 const status=await page.evaluate(async()=>fetch('/status',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+localStorage.operator},body:'{}'}).then(r=>r.text()))
 assert.ok(!status.includes('private command'))
 await page.setViewportSize({width:1360,height:850})
 await page.getByText('Restore an earlier save').click()
 await page.getByText('Needs a clean reproduction.').waitFor()
 await page.getByRole('button',{name:'Messages'}).press('Enter')
 await page.getByText('The older save',{exact:false}).waitFor()
 assert.equal(await page.locator('#history img').count(),0)
 await page.selectOption('#topics','dissent')
 assert.equal(await page.locator('#history article').count(),1)
 await page.selectOption('#who','engine')
 await page.getByText('No messages to show.').waitFor()
 await page.selectOption('#topics','research')
 await page.setViewportSize({width:360,height:720})
 await page.reload()
 await page.getByText('<img',{exact:false}).waitFor()
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),360)
 await page.getByRole('button',{name:'Sessions'}).click()
 await page.getByText('Exit 1').waitFor()
 await page.locator('#history summary').last().click()
 await page.getByText('I couldn’t reproduce',{exact:false}).waitFor()
 await page.getByRole('button',{name:'Team'}).tap()
 await page.locator('#history').getByText('Art Direction').waitFor()
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),360)
 await page.getByRole('button',{name:'Pause agents'}).waitFor()
 const observers=await Promise.all([context.newPage(),context.newPage()])
 for(const o of observers){
   await o.goto(url+'/watch')
   const frame=o.frameLocator('iframe')
   await frame.getByText('WATCH THE NAVE').press('Enter',{timeout:20000})
   await frame.locator('#veil').waitFor({state:'hidden',timeout:8000})
   const sandbox=await frame.locator('#world').evaluate(async()=>{
     let access=false
     try{access=!!parent.localStorage.operator}catch{}
     let post=false
     try{post=(await fetch('/agents',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'start'})})).ok}catch{}
     return {access,post}
   })
   assert.deepEqual(sandbox,{access:false,post:false})
 }
 const time=page=>page.locator('#clock').evaluate(el=>parseFloat(el.textContent.split('·')[1]))
 const ticks=await Promise.all(observers.map(time))
 assert.ok(Math.abs(ticks[0]-ticks[1])<=.51)
 assert.equal(await page.evaluate(()=>localStorage['player:testament-cathedral-v2']),undefined)
 await context.close()
 await new Promise(r=>setTimeout(r,1200))
 await stop()
 await start()
 const next=await browser.newPage()
 await next.goto(url)
 await next.waitForFunction(()=>document.querySelector('#clock').textContent.includes('NAVE'))
 assert.ok(await time(next)>Math.max(...ticks))
})

test('only the paired operator can start, interrupt and resume through PM review', {timeout:30000}, async t=>{
 const dir=mkdtempSync(join(tmpdir(),'testament-controls-'))
 const calls=join(dir,'calls')
 const token=randomUUID()
 writeFileSync(join(dir,'operator.json'),JSON.stringify(token))
 writeFileSync(join(dir,'sulion'),`#!${process.execPath}
import fs from 'node:fs'
import assert from 'node:assert/strict'
const [cmd,target]=process.argv.slice(5)
assert.deepEqual(process.argv.slice(2,5),['project','--tenant','testament'])
const calls=import.meta.dirname+'/calls'
const history=fs.existsSync(calls)?fs.readFileSync(calls,'utf8').trim().split('\\n'):[]
if(cmd==='launch'){
 const request=JSON.parse(fs.readFileSync(0))
 assert.equal(request.role,'pm')
 fs.appendFileSync(calls,JSON.stringify(request)+'\\n')
 console.log(JSON.stringify({id:'pm-1'}))
}else if(cmd==='interrupt'){
 assert.equal(target,'pm-1')
 fs.appendFileSync(calls,'interrupt\\n')
 console.log('{}')
}else if(cmd==='list'){
 const sessions=history.length?[{id:'pm-1',role:'pm',state:history.at(-1)==='interrupt'?'dead':'live',started_at:new Date()}]:[]
 console.log(JSON.stringify({sessions,assignments:[]}))
}else if(cmd==='status')console.log('{"state":"live","operations":[]}')
else if(cmd==='messages')console.log('[]')
else process.exit(1)
`,{mode:0o700})
 const browser=await chromium.launch()
 let server
 const stop=async()=>{const end=once(server,'exit');server.kill();await end}
 t.after(async()=>{if(server.exitCode===null)await stop();await browser.close();rmSync(dir,{recursive:true,force:true})})
 async function start(){
   server=fork('studio/server.mjs',{env:{...process.env,TESTAMENT_STATE:dir,PORT:'0',PATH:dir},silent:true})
   const [line]=await once(server.stdout,'data')
   return 'http://127.0.0.1:'+Number(line.toString().trim().split(' ').at(-1))
 }
 const page=await browser.newPage({viewport:{width:360,height:720},hasTouch:true})
 await page.addInitScript(value=>localStorage.operator=value,token)
 const url=await start()
 await page.goto(url)
 const headers={authorization:'Bearer '+token}
 assert.equal((await page.request.post(url+'/agents',{headers,data:{action:'resume'}})).status(),409)
 assert.equal((await page.request.post(url+'/agents',{headers:{...headers,origin:'http://another.host'},data:{action:'start'}})).status(),403)
 await page.getByRole('button',{name:'Start agents'}).waitFor()
 assert.equal(existsSync(calls),false)
 await page.getByRole('button',{name:'Start agents'}).tap()
 await page.getByText('Running · 1 active').waitFor()
 assert.equal((await page.request.post(url+'/agents',{headers,data:{action:'start'}})).status(),409)
 await page.getByRole('button',{name:'Pause agents'}).click()
 await page.getByText('Paused',{exact:true}).waitFor()
 await page.reload()
 await page.getByRole('button',{name:'Resume agents'}).press('Enter')
 await page.getByText('PM review · 1 active').waitFor()
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),360)
 const records=readFileSync(calls,'utf8').trim().split('\n')
 assert.equal(records.length,3)
 assert.equal(records[1],'interrupt')
 assert.notEqual(JSON.parse(records[0]).assignment,JSON.parse(records[2]).assignment)
 await page.getByRole('button',{name:'Pause agents'}).click()
 await page.getByText('Paused',{exact:true}).waitFor()
 await stop()
 await page.goto(await start())
 await page.getByRole('button',{name:'Resume agents'}).waitFor()
 assert.equal(readFileSync(calls,'utf8').trim().split('\n').length,4)
})
