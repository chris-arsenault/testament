import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {createShared,loadShared,stepShared,stepMs,applyPhysical} from '../dist/app/shared-world.js'

const db=new DatabaseSync(join(process.argv[2],'world.sqlite'))
db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS checkpoint(id INTEGER PRIMARY KEY, json TEXT NOT NULL)')
const saved=db.prepare('SELECT json FROM checkpoint WHERE id=1').get()
const state=saved?loadShared(saved.json):createShared()
const write=db.prepare('INSERT OR REPLACE INTO checkpoint VALUES(1,?)')
function publish(event){
  write.run(JSON.stringify(state))
  process.send({state,event})
}
process.on('message',data=>{
  const old=JSON.stringify(state.physical)
  applyPhysical(state.physical,data)
  if(JSON.stringify(state.physical)!==old)publish('The cathedral has changed.')
})
process.on('disconnect',()=>process.exit())
publish()
let next=performance.now()+stepMs
setInterval(()=>{
  const now=performance.now()
  while(next<=now){
    next+=stepMs
    const event=stepShared(state)
    if(event||state.step%5===0)publish(event)
  }
},stepMs)
