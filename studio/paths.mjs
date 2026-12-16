import {homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {mkdirSync,readFileSync,writeFileSync,renameSync} from 'node:fs'
export const repo=fileURLToPath(new URL('../',import.meta.url))
export const home=resolve(process.env.TESTAMENT_STATE||join(homedir(),'.local/state/testament'))
export const port=Number(process.env.PORT||26007)
export const file=name=>join(home,name)
mkdirSync(home,{recursive:true,mode:0o700})
export function read(name,fallback){
  try{return JSON.parse(readFileSync(file(name),'utf8'))}
  catch(e){if(e.code==='ENOENT')return fallback;throw e}
}
export function store(name,data){
  const temp=file(name+'.'+process.pid+'.tmp')
  writeFileSync(temp,JSON.stringify(data),{mode:0o600})
  renameSync(temp,file(name))
}
