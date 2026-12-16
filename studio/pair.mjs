import {randomBytes} from 'node:crypto'
import {store} from './paths.mjs'
const code=randomBytes(8).toString('hex')
store('pair.json',{code,until:Date.now()+600000})
console.log('One-time pairing code (10 minutes)',code)
