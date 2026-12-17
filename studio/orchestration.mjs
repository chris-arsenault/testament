import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {workerLimit} from './checks.mjs'

const directory=fileURLToPath(new URL('.',import.meta.url))
const exec=promisify(execFile)
const repo='testament'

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

function pick(roles,random){
  let draw=random()*roles.reduce((n,[,r])=>n+r.weight,0)
  return roles.find(([,r])=>(draw-=r.weight)<0)
}

export function select({assignments,sessions},root=directory,now=Date.now(),random=Math.random){
  const roles=JSON.parse(readFileSync(join(root,'roles.json'),'utf8'))
  const live=sessions.filter(s=>s.state==='live')
  if(live.length>=2)return
  const writing=live.some(s=>!roles[s.role]?.readOnly)
  const ready=Object.entries(roles).filter(([name,r])=>
    !live.some(s=>s.role===name) && (!writing||r.readOnly))
  const pending=assignments.filter(a=>a.status==='pending'&&!live.some(s=>s.phase_id===a.phase_id))
  // A scheduled check-in needs a skill to supply its purpose. An explicit
  // phase can stand alone. Weight roles once regardless of their backlog.
  const due=ready.find(([name,r])=>r.everyMinutes>0 &&
    !sessions.some(s=>s.role===name && now-Date.parse(s.started_at)<r.everyMinutes*60000) &&
    skill(root,name))
  const selected=due??pick(ready.filter(([name,r])=>r.weight>0&&pending.some(a=>a.role===name)),random)
  if(!selected)return
  const [role,r]=selected
  const phase=pending.find(a=>a.role===role)
  const instructions=[
    skill(root,role),
    r.readOnly?'Observe only. Leave the shared checkout unchanged.':'',
    'Read your handoffs with sulion message inbox.',
    phase?'Use sulion plan current. Report the outcome with sulion plan phase set '+phase.phase_id+' completed or blocked and --note.':''
  ].filter(Boolean).join('\n')
  const assignment=phase
    ? [phase.plan,phase.title,phase.description,phase.status_note].filter(Boolean).join('\n')
    : 'Scheduled check-in. Use sulion plan list to review current work and sulion plan phase assign to delegate.'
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

async function supervise(call,session,now){
  const expired=now-Date.parse(session.started_at)>=workerLimit
  if(!expired){
    const status=await call('status',session.id)
    if(status.state!=='live'||!looping(status.operations))return false
  }
  await call('interrupt',session.id)
  console.warn('Requested interrupt',session.id,expired?'worker deadline':'repeating checks')
  return true
}

export async function tick(call=project,root=directory,now=Date.now(),random=Math.random){
  const state=await call('list',repo)
  const live=state.sessions.filter(s=>s.state==='live')
  const interrupted=await Promise.all(live.map(s=>supervise(call,s,now)))
  if(interrupted.some(Boolean))return
  const task=select(state,root,now,random)
  if(task){
    const {id}=await call('launch',repo,task)
    console.log('Dispatched',task.role,task.agent,task.phase_id??'scheduled',id)
  }
}

export function startOrchestration(){
  let timer,stopped=false
  async function run(){
    try{await tick()}
    catch(error){console.error('Studio scheduling failed',error.message)}
    if(!stopped)timer=setTimeout(run,15000)
  }
  void run()
  return ()=>{stopped=true;clearTimeout(timer)}
}
