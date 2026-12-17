import test from 'node:test'
import {strict as assert} from 'node:assert'
import {chromium} from 'playwright'
import {fork} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'

test('pairing, two observers, opaque game sandbox and shared restart', {timeout:60000}, async t=>{
 const dir=mkdtempSync(join(tmpdir(),'testament-ui-'))
 writeFileSync(join(dir,'sulion'),`#!/bin/sh
echo '{"sessions":[],"assignments":[]}'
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
 const context=await browser.newContext({viewport:{width:600,height:420}})
 const page=await context.newPage()
 await page.goto(url)
 await page.waitForSelector('#access')
 assert.equal((await context.request.post(url+'/status',{data:{}})).status(),401)
 const code=randomUUID()
 writeFileSync(join(dir,'pair.json'),JSON.stringify({code,until:Date.now()+60000}))
 await page.fill('#pair input',code)
 await page.click('#pair button')
 await page.waitForSelector('#studio')
 assert.equal((await context.request.post(url+'/pair',{data:{code}})).status(),403)
 assert.equal(await page.textContent('#health'),'VIEW ONLY')
 assert.equal(await page.locator('#pause, #steer, #cancel').count(),0)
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
     try{post=(await fetch('/control',{method:'POST',body:'{}'})).ok}catch{}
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
