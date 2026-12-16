import {randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {cpSync,symlinkSync} from 'node:fs'
import {compatible,promote} from './release.mjs'
import {launch,request,stopGroup} from '../../sulion/scripts/tenant.mjs'
import {chooseModel,check,monitor,fingerprint,failed} from './checks.mjs'
import {read,store,file,repo,port} from './paths.mjs'

const goal='Give the wandering light a reflection that disappears when approached. Preserve controls and personal saves.'
const assignment=text=>({text,id:randomUUID(),attempt:0,checks:[]})
const s=read('queue.json',{goal,queue:[assignment(goal)],parked:[],log:[],paused:false})
const git=(cwd,...args)=>execFileSync('git',args,{cwd,encoding:'utf8',timeout:30000}).trim()
let owner,busy=false,active=false
function persist(){
 store('queue.json',s)
 const {log,goal,paused,current,health,next,cost}=s
 store('status.json',{log,goal,paused,current:current&&{text:current.text,model:current.model,role:current.role,started:current.started},health,next,cost,heartbeat:Date.now()})
}
function log(text){
 s.log.push({time:Date.now(),text:text.slice(-3000)})
 s.log=s.log.slice(-100)
 persist()
}
function cancel(reason){
 const j=s.current
 if(!j)return
 j.stop=reason
 if(j.task)stopGroup(j.task)
 log(reason)
}
process.on('message',({action,text})=>{
 if(action==='pause')s.paused=true
 if(action==='resume')s.paused=false
 if(action==='cancel')cancel('Cancelled by operator')
 if(action==='assign'&&text)s.queue.push(assignment(text))
 if(action==='steer'&&text){
   s.direction=text
   if(owner)request(owner,'send',{to:s.current?.role||'engine',body:text}).catch(e=>log(e.message))
 }
 log('Operator · '+action+' '+text)
})
function stop(){cancel('Supervisor interrupted');process.exit()}
process.on('SIGTERM',stop)
process.on('disconnect',stop)
setInterval(persist,2500)
function guard(j){if(j.stop)throw Error(j.stop)}
async function invoke(j,role,prompt){
 guard(j)
 j.role=role
 j.model=chooseModel(role)
 j.started=Date.now()
 const account=await request(owner,'add',{member:role})
 await request(owner,'send',{to:role,body:prompt})
 const messages=await request(account.identity,'messages',{unread:true})
 guard(j)
 const seen=new Map()
 log(role+' · '+j.model)
 const timer=setInterval(()=>{
   if(!j.task)return
   try{
     const reason=monitor(j,j.task,seen)
     if(reason)cancel(reason)
   }catch(e){cancel(e.message)}
 },350)
 let result=''
 try{
   const output=await launch(owner,{member:role,model:j.model,cwd:j.cwd,
     prompt:prompt+'\nInbox:\n'+messages.map(m=>m.sender+': '+m.body).join('\n').slice(-8000),
     onStart(task){j.task=task;persist();if(j.stop)stopGroup(task)},
     onLine(line){
       let e
       try{e=JSON.parse(line)}catch{return log(line)}
       if(e.usage)s.cost=JSON.stringify(e.usage).slice(0,240)
       const text=e.item?.text||e.message?.content?.find?.(x=>x.type==='text')?.text||e.result
       if(text){result=text;log(role+' · '+text)}
     }})
   const run=await request(owner,'observe',{id:j.task.id})
   if(run.status!=='completed')throw Error('Run incomplete')
   for(const m of messages)await request(account.identity,'read',{id:m.id})
   result=(result||output).slice(-8000)
   await request(account.identity,'send',{to:role==='engine'?'tester':'engine',body:result})
   guard(j)
   return result
 }finally{clearInterval(timer);delete j.task;persist()}
}
async function verify(j,name,args){
 guard(j)
 s.next='Checking '+name
 const r=await check(j,name,args,persist)
 log(name+' · '+r.result+' · '+r.duration+' ms')
 guard(j)
 if(r.result!=='passed')throw Error(name+' '+r.result+' '+r.tail)
}
async function attempt(j){
 const release=read('release.json')
 const source=release.checkout||repo
 const base=release.commit||git(source,'rev-parse','HEAD')
 if(!j.cwd){
   j.cwd=file('work/'+j.id)
   git(repo,'clone','--local','--single-branch',source,j.cwd)
   git(j.cwd,'remote','remove','origin')
   symlinkSync(join(repo,'node_modules'),join(j.cwd,'node_modules'),'dir')
   j.base=base
 }
 if(j.base!==base)throw Error('Accepted revision changed. Reconcile before retry.')
 if(!j.plan){
   const plan=await request(owner,'createPlan',{plan:{repo_name:'testament',title:j.text.slice(0,110),summary:j.text,phases:[{title:'Implement and playtest'}]}})
   j.plan={id:plan.id,phase:plan.phases[0].id}
 }
 j.attempt++
 s.next='Engine implementing · attempt '+j.attempt+' of 3'
 if(/^dream\b/i.test(j.text)){
   await invoke(j,'engine','Explore this question without modifying files. Return one observation. '+j.text)
   return
 }
 const summary=await invoke(j,'engine',j.text+'\n'+(s.direction||'')+'\n'+(j.failure||'')+
   '\nEdit the game here. The supervisor runs build, tests and browser checks. Do not push or launch other agents. Describe the observable change.')
 if(!git(j.cwd,'status','--porcelain','--','src','public')&&git(j.cwd,'rev-parse','HEAD')===base)throw Error('No game change')
 await verify(j,'build',['pnpm','build'])
 await verify(j,'tests',['pnpm','test'])
 const id=randomUUID(),directory=file('builds/'+id)
 cpSync(join(j.cwd,'dist'),directory,{recursive:true})
 await compatible(directory)
 await verify(j,'browser',[process.execPath,join(repo,'studio/smoke.mjs'),id])
 s.next='Independent Play Tester'
 const version=fingerprint(j.cwd)
 const report=await invoke(j,'tester','Playtest '+j.text+' at http://127.0.0.1:'+port+'/test?build='+id+
   ' using Playwright with ordinary keyboard and pointer inputs. Do not edit files. Describe observed behavior. End with PASS or FAIL.')
 if(!/\bPASS\s*$/.test(report)||version!==fingerprint(j.cwd))throw Error('Playtest rejected. '+report)
 guard(j)
 if(read('release.json').id!==release.id||(!release.checkout&&git(repo,'rev-parse','HEAD')!==base))throw Error('Accepted revision changed')
 git(j.cwd,'add','src','dist','public','tests')
 if(git(j.cwd,'diff','--cached','--name-only'))git(j.cwd,'commit','-m',j.text.slice(0,110))
 guard(j)
 const commit=git(j.cwd,'rev-parse','HEAD')
 await promote({id,commit,checkout:j.cwd,summary:summary.slice(0,220)},release.id)
 log('Accepted '+commit+' · /play')
}
async function schedule(){
 if(busy)return
 busy=true
 try{
   owner=read('operator-id.json')
   if(!owner){
     s.health='AWAITING SULION'
     s.next='Queued until Sulion tenant visibility is installed and verified. No agent has started.'
     return
   }
   if(!active){
     if(s.current?.task)stopGroup(s.current.task)
     const member=await request(owner,'who')
     if(!member.controller||member.tenant!=='testament')throw Error('Wrong Sulion tenant')
     for(const run of await request(owner,'running')){
       if(!run.cwd.startsWith(file('work/')))continue
       await request(owner,'finish',{id:run.id,status:'interrupted',output:'Supervisor restarted'})
     }
     if(s.current){
       s.parked.push(s.current)
       delete s.current
       log('Interrupted assignment parked for review')
     }
     await request(owner,'add',{member:'tester'})
     active=true
   }
   s.health='READY'
   if(s.paused||!s.queue.length){s.next=s.paused?'Dispatch paused':'Awaiting assignment';return}
   const j=s.current=s.queue.shift()
   s.health='RUNNING'
   persist()
   let status='completed'
   try{await attempt(j)}
   catch(e){
     j.failure=e.message.slice(-2800)
     log(j.failure)
     status=failed(s,j)
     if(status==='blocked')log('Parked · '+j.text)
   }
   delete s.current
   persist()
   if(j.plan)await request(owner,'phase',{...j.plan,changes:{status,status_note:status==='completed'?(/^dream\b/i.test(j.text)?'Exploration complete':'Accepted · /play'):j.failure}})
 }catch(e){s.health='BLOCKED';s.next=e.message;active=false}
 finally{persist();busy=false}
}
schedule()
setInterval(schedule,3000)
