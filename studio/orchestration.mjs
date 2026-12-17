import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {workerLimit} from './checks.mjs'

const directory=fileURLToPath(new URL('.',import.meta.url))
const exec=promisify(execFile)
const repo='testament'
export const slot=rule=>rule?.readOnly?'tester':rule?.slot==='design'?'design':'writer'
const priority=phase=>Number(/^\[P([123])\]/i.exec(phase?.title)?.[1]??2)

// Only the controller starts harnesses. Instructions and assignments travel on stdin.
export async function project(command,target,input){
  const env={...process.env}
  delete env.SULION_PTY_ID
  const result=exec('sulion',['project','--tenant','testament',command,target],
    {env,timeout:command==='launch'?75000:10000,maxBuffer:8*1024*1024})
  result.child.stdin.on('error',()=>{}) // execFile reports startup and early exit errors
  result.child.stdin.end(input===undefined?'':JSON.stringify(input))
  return JSON.parse((await result).stdout)
}

function skill(root,role){
  try{return readFileSync(join(root,'roles',role,'SKILL.md'),'utf8').trim()}
  catch(error){if(error.code==='ENOENT')return '';throw error}
}

function roster(root){
  const roles=JSON.parse(readFileSync(join(root,'roles.json'),'utf8'))
  if(roles['art-direction'])roles['art-direction'].claude=0
  return roles
}

function pick(roles,random){
  let draw=random()*roles.reduce((n,[,r])=>n+r.weight,0)
  return roles.find(([,r])=>(draw-=r.weight)<0)
}

// Reconstruct the current round from Sulion (newest first). A role with
// several ready tickets still gets one turn before the others go again.
function rotate(choices,sessions,random){
  const eligible=new Set(choices.map(([name])=>name))
  const served=new Set()
  for(const s of sessions.toReversed()){
    if(!eligible.has(s.role))continue
    served.add(s.role)
    if(served.size===eligible.size)served.clear()
  }
  const remaining=choices.filter(([name])=>!served.has(name))
  const best=Math.min(...remaining.map(([, ,phase])=>priority(phase)))
  return pick(remaining.filter(([, ,phase])=>priority(phase)===best),random)
}

export function select(state,root=directory,now=Date.now(),random=Math.random){
  const {assignments,sessions,roles=roster(root)}=state
  const live=sessions.filter(s=>s.state==='live')
  if(live.length>=3)return
  const occupied=new Set(live.map(s=>slot(roles[s.role])))
  const pending=assignments.filter(a=>a.status==='pending'&&!live.some(s=>s.phase_id===a.phase_id))
    .sort((a,b)=>priority(a)-priority(b))
  const ready=[]
  for(const [name,r] of Object.entries(roles)){
    if(occupied.has(slot(r))||!(r.weight>0))continue
    const phase=pending.find(a=>a.role===name)
    const due=r.everyMinutes>0&&
      !sessions.some(s=>s.role===name&&now-Date.parse(s.started_at)<r.everyMinutes*60000)&&skill(root,name)
    if(due&&name==='pm')return assignment(root,name,r,phase,random)
    if(phase||due)ready.push([name,r,phase])
  }
  if(!ready.length)return
  // Fill one free slot per poll. Give a slot with tickets precedence over
  // an independent visit, then choose among the roles sharing that slot.
  const next=slot((ready.find(([, ,phase])=>phase)??ready[0])[1])
  const [role,r,phase]=rotate(ready.filter(([,rule])=>slot(rule)===next),sessions,random)
  return assignment(root,role,r,phase,random)
}

function assignment(root,role,r,phase,random){
  const blind=role==='play-tester'
  const instructions=[
    readFileSync(new URL('./BRIEF.md',import.meta.url),'utf8'),
    skill(root,role),
    r.readOnly?'Observe only. Leave the shared checkout unchanged.':'',
    slot(r)==='design'?'Design slot. A writer can edit the game concurrently. Work in your own local directory under ~/.local/share/testament/design/'+role+'/ for prototypes, assets and experiments. Leave the shared checkout and dist untouched. Hand off adoption directly to a writer through a ready Sulion phase with the local path.':'',
    blind?'Read sulion message inbox and sulion plan current after first impressions.':
      'Read your handoffs with sulion message inbox.'+(phase?' Read sulion plan current.':''),
    phase?'Finish with sulion plan phase set '+phase.phase_id+' completed --note "result" or use blocked with a reason.':''
  ].filter(Boolean).join('\n')
  const assignment=phase
    ? [!blind&&phase.plan,phase.title,phase.description,!blind&&phase.status_note].filter(Boolean).join('\n')
    : 'Scheduled check-in. Follow your role skill and the founding brief.'
  return {role,agent:random()<r.claude?'claude':'codex',instructions,assignment,
    ...(phase?{phase_id:phase.phase_id}:{})}
}

// Sulion returns distinct operations newest first. Polling the same operation
// multiple times never counts as another attempt.
export function looping(operations){
  const counts=new Map()
  for(const op of operations){
    const cmd=op.command?.trim().replace(/\s+/g,' ')
    if(cmd && /(?:^|&& |; |\/)(?:node --test|(?:npm|pnpm) (?:run )?(?:test|build)|tsc)(?:\s|$)/.test(cmd)){
      const attempts=(counts.get(cmd)??0)+1
      if(attempts>=3)return true
      counts.set(cmd,attempts)
    }else if(op.operation_category==='create_content'||/^(edit|write|apply_patch)$/i.test(op.name))break
  }
  return false
}

async function supervise(call,session,now,observeOnly=false){
  const limit=session.role==='play-tester'?2*workerLimit:workerLimit
  const expired=now-Date.parse(session.started_at)>=limit
  if(observeOnly||!expired){
    const status=await call('status',session.id)
    session.activity=status.activity?.summary||status.activity?.state
    session.operation=status.operations?.[0]?.name
    if(observeOnly||status.state!=='live'||!looping(status.operations))return false
  }
  await call('interrupt',session.id)
  session.interrupt=expired?'worker deadline':'repeating checks'
  console.warn('Requested interrupt',session.id,session.interrupt)
  return true
}

function live(view){
  return view.sessions.filter(s=>s.state==='live')
}

async function interrupt(call,session){
  session.interrupt='operator pause'
  session.pauseSentAt=Date.now()
  try{await call('interrupt',session.id)}
  catch(error){
    delete session.interrupt
    delete session.pauseSentAt
    console.error('Could not interrupt',session.id,error.message)
  }
}

function nextTask(view,root,now,random){
  if(view.mode==='reviewing'){
    if(live(view).length)return
    if(!view.reviewId){
      const task=assignment(root,'pm',view.roles.pm,null,random)
      task.assignment='Resuming after an operator pause. Before dispatch restarts, use sulion project list testament, sulion plan list and role messages to inspect interrupted sessions, unfinished phases and partial checkout edits. Reassign ready work, block anything unsafe to retry with a reason, and report your decisions to the affected roles.'
      return task
    }
    const pm=view.sessions.find(s=>s.id===view.reviewId)
    if(pm?.exit_code!==0){
      view.mode='paused'
      view.problem='PM review did not finish. Resume to retry.'
      return
    }
    view.mode='running'
  }
  if(view.mode==='running')return select(view,root,now,random)
}

export async function tick(view,call=project,root=directory,now=Date.now(),random=Math.random){
  const {sessions,assignments}=await call('list',repo)
  const previous=view.sessions||[]
  Object.assign(view,{sessions,assignments,updated:Date.now(),problem:null})
  const active=live(view)
  if(view.mode==='paused'&&active.length)view.mode='pausing'
  if(view.mode==='pausing'){
    // Catch workers that appeared after Pause, including a lost launch response.
    if(!active.length)view.mode='paused'
    await Promise.all(active.map(s=>{
      const prior=previous.find(p=>p.id===s.id)
      if(!prior?.pauseSentAt||Date.now()-prior.pauseSentAt>10000)return interrupt(call,s)
      s.interrupt=prior.interrupt
      s.pauseSentAt=prior.pauseSentAt
    }))
    if(active.some(s=>!s.interrupt))view.problem='Interrupt failed. Retrying…'
    return
  }
  view.roles=roster(root)
  if(view.mode==='stopped'&&!active.length&&(sessions.length||assignments.length))view.mode='paused'
  if(view.mode==='paused')return
  const interrupted=await Promise.all(active.map(s=>supervise(call,s,now,view.mode==='stopped')))
  // Check mode after the asynchronous reads in case Pause arrived during a poll.
  if(interrupted.some(Boolean))return
  const task=nextTask(view,root,now,random)
  if(!task)return
  view.launching=task.role
  try{
    const {id}=await call('launch',repo,task)
    const session={id,role:task.role,agent:task.agent,phase_id:task.phase_id,state:'live',started_at:new Date().toISOString()}
    view.sessions=[session,...sessions]
    if(view.mode==='reviewing')view.reviewId=id
    if(view.mode==='pausing')await interrupt(call,session)
    console.log('Dispatched',task.role,task.agent,task.phase_id??'scheduled',id)
  }catch(error){
    if(view.mode==='reviewing')view.mode='pausing'
    throw error
  }finally{delete view.launching}
}

export function startOrchestration(call=project){
  const view={mode:'stopped',sessions:[],assignments:[],messages:[]}
  let timer,busy=false,stopped=false
  async function run(){
    if(stopped||busy)return
    clearTimeout(timer)
    busy=true
    call('messages',repo).then(messages=>{
      view.messages=messages
      view.messagesUnavailable=false
    }).catch(()=>{view.messagesUnavailable=true})
    try{
      await tick(view,call)
    }catch(error){
      view.problem='Scheduling failed'
      console.error('Studio scheduling failed',error.message)
    }
    busy=false
    if(!stopped)timer=setTimeout(run,view.mode==='pausing'?1500:15000)
  }
  function control(action){
    if(stopped)return false
    if(action==='pause'&&(['running','reviewing'].includes(view.mode)||(view.mode==='stopped'&&live(view).length))){
      view.mode='pausing'
      for(const session of live(view))void interrupt(call,session)
    }else if(action==='start'&&view.mode==='stopped'&&view.updated&&!live(view).length)view.mode='running'
    else if(action==='resume'&&view.mode==='paused'){
      delete view.reviewId
      view.mode='reviewing'
    }else return false
    void run()
    return true
  }
  void run()
  return {view,control,stop(){stopped=true;view.mode='stopped';clearTimeout(timer)}}
}
