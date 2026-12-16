import {spawn,execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync,readdirSync,existsSync} from 'node:fs'
import {join} from 'node:path'

// A process group makes cancellation cover shell and test descendants. The
// start tick protects restart recovery against a recycled leader PID.
export function processStamp(pid) {
  try {return readFileSync('/proc/'+pid+'/stat','utf8').split(') ').at(-1).split(' ')[19]}
  catch {return null}
}
export function stopGroup({pid,stamp}) {
  if(!Number.isInteger(pid)||pid<2||!stamp) return
  const current=processStamp(pid)
  if(current && current!==stamp)return
  try {process.kill(-pid,'SIGKILL')} catch(e){if(e.code!=='ESRCH')throw e}
}

export const checkLimit=600000, workerLimit=1800000
export const chooseModel=(role,random=Math.random)=>random()<(role==='engine'?.2:.8)?'sonnet':'gpt-6-astra'
export function fingerprint(cwd){
 const names=execFileSync('git',['ls-files','-z','--cached','--others','--exclude-standard'],{cwd,encoding:'utf8'}).split('\0').filter(Boolean)
 const hash=createHash('sha256')
 for(const name of names.sort()){
   const path=join(cwd,name)
   hash.update(name+'\0')
   if(existsSync(path))hash.update(readFileSync(path))
 }
 return hash.digest('hex')
}
export function repeat(job,key){
 job.counts??={}
 job.counts[key]=(job.counts[key]||0)+1
 return job.counts[key]>=3
}
// Track new test processes even when there is no provider activity stream.
export function monitor(job,group,seen,now=Date.now()){
 if(now-job.started>=workerLimit)return 'Worker deadline'
 for(const id of readdirSync('/proc')){
   if(!/^\d+$/.test(id))continue
   try{
     const stat=readFileSync('/proc/'+id+'/stat','utf8').split(') ').at(-1).split(' ')
     if(+stat[2]!==group.pid)continue
     const key=id+'-'+stat[19]
     if(seen.has(key)){
       if(now-seen.get(key)>=checkLimit)return 'Check deadline'
       continue
     }
     const command=readFileSync('/proc/'+id+'/cmdline','utf8').replaceAll('\0',' ').trim()
     if(!/(?:^|\/)(?:node\s+--test|pnpm\s+(?:run\s+)?(?:build|test)|npm\s+test|tsc)(?:\s|$)/.test(command))continue
     seen.set(key,now)
     if(repeat(job,command+fingerprint(job.cwd)))return 'Repeated unchanged command'
   }catch(e){if(e.code!=='ENOENT'&&e.code!=='ESRCH')throw e}
 }
}
export async function check(job,target,args,notify,limit=checkLimit){
 const version=fingerprint(job.cwd)
 const key=target+':'+version
 const prior=job.checks.findLast(r=>r.key===key&&r.result!=='running')
 if(prior){
   if(repeat(job,key))throw Error('Repeated unchanged check')
   return prior
 }
 repeat(job,key)
 const entry={target,key,version,start:Date.now(),result:'running'}
 job.checks.push(entry)
 notify()
 const [program,...rest]=args
 const child=spawn(program,rest,{cwd:job.cwd,detached:true,stdio:['ignore','pipe','pipe']})
 job.task={pid:child.pid,stamp:processStamp(child.pid)}
 notify()
 let tail=''
 for(const stream of [child.stdout,child.stderr])stream.on('data',part=>tail=(tail+part).slice(-2500))
 const timer=setTimeout(()=>{entry.result='timeout';stopGroup(job.task)},limit)
 try{
   const code=await new Promise((resolve,reject)=>child.on('error',reject).on('close',resolve))
   if(entry.result==='running')entry.result=code===0?'passed':'failed'
 }catch(e){entry.result='failed';tail=e.message}
 finally{
   clearTimeout(timer)
   stopGroup(job.task)
   delete job.task
   Object.assign(entry,{duration:Date.now()-entry.start,tail})
   notify()
 }
 return entry
}

export function failed(queue,job){
 if(!job.stop&&job.attempt>0&&job.attempt<3){
   queue.queue.unshift(job)
   return 'in_progress'
 }
 queue.parked.push(job)
 return 'blocked'
}
