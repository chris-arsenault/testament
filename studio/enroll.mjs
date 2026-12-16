import {request} from '../../sulion/scripts/tenant.mjs'
import {store,read} from './paths.mjs'
if(!read('operator-id.json')){
 const {identity}=await request(process.env.SULION_PTY_ID,'create',{tenant:'testament'})
 store('operator-id.json',identity)
}
console.log('Testament tenant registered')
