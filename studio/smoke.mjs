import {chromium} from 'playwright'
import {strict as assert} from 'node:assert'
import {port} from './paths.mjs'

const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']})
try{
 const page=await browser.newPage()
 page.on('pageerror',err=>console.error(err.message))
 page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,300))})
 await page.goto('http://127.0.0.1:'+port+'/test'+(process.argv[2]?'?build='+process.argv[2]:''))
 const frame=page.frameLocator('iframe')
 await frame.locator('#enter').click({timeout:15000})
 await frame.locator('#veil').waitFor({state:'hidden',timeout:10000})
 await page.keyboard.down('w')
 await page.waitForTimeout(1100)
 await page.keyboard.up('w')
 await page.keyboard.press('Escape')
 await frame.locator('#menu').waitFor({state:'visible',timeout:10000})
 const player=await page.evaluate(()=>JSON.parse(localStorage['trial:testament-cathedral-v2']))
 assert.ok(player.z<12,'walk input did not move player')
 assert.equal(await page.evaluate(()=>localStorage['player:testament-cathedral-v2']),undefined)
 console.log('Entered, walked, paused and saved a separate playtest.')
}finally{await browser.close()}
