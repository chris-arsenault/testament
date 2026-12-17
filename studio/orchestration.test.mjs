import {strict as assert} from 'node:assert'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {looping,project,select,slot,startOrchestration,tick} from './orchestration.mjs'
import {workerLimit} from './checks.mjs'

const now=Date.UTC(2026,11,17)
const phase={phase_id:'a',plan:'Studio',role:'engine',status:'pending',title:'Check input',description:"Don't expand $(touch injected)"}
const live={id:'worker',role:'engine',phase_id:'a',state:'live',started_at:new Date(now-1000)}
const roles={engine:{weight:3,claude:0.2},review:{weight:1,claude:0.8,readOnly:true}}

function setup(t,config=roles){
  const dir=mkdtempSync(join(tmpdir(),'studio-cli-'))
  t.after(()=>rmSync(dir,{force:true,recursive:true}))
  writeFileSync(join(dir,'roles.json'),JSON.stringify(config))
  return dir
}

test('the real subprocess adapter sends JSON to the tenant CLI and recovers from a lost response',async t=>{
  const dir=setup(t)
  const path=process.env.PATH
  t.after(()=>{process.env.PATH=path})
  process.env.PATH=dir
  writeFileSync(join(dir,'sulion'),`#!${process.execPath}
import fs from 'node:fs'
import assert from 'node:assert/strict'
const args=process.argv.slice(2)
assert.equal(process.env.SULION_PTY_ID,undefined)
assert.deepEqual(args.slice(0,3),['project','--tenant','testament'])
const file=import.meta.dirname+'/task'
const state=fs.existsSync(file)?[${JSON.stringify(live)}]:[]
if(args[3]==='list'){
  assert.equal(args[4],'testament')
  console.log(JSON.stringify({sessions:state,assignments:[${JSON.stringify(phase)}]}))
}else if(args[3]==='launch'){
  assert.equal(args[4],'testament')
  fs.appendFileSync(file,fs.readFileSync(0))
  console.error('lost response')
  process.exit(1)
}else{
  assert.deepEqual(args.slice(3),['status','worker'])
  console.log(JSON.stringify({state:'live',operations:[]}))
}`,{mode:0o700})
  await assert.rejects(tick({mode:'running'},project,dir,now,()=>0.9),/lost response/)
  await tick({mode:'running'},project,dir,now)
  const task=JSON.parse(readFileSync(join(dir,'task')))
  assert.equal(task.phase_id,phase.phase_id)
  assert.equal(task.agent,'codex')
  assert.equal(task.role,'engine')
  assert.ok(task.assignment.includes(phase.description))
})

test('role weights are independent of backlog and provider is drawn on every launch',t=>{
  const dir=setup(t,{engine:roles.engine,content:{weight:1,claude:.8}})
  const state={sessions:[],assignments:[phase,{...phase,phase_id:'b'},{...phase,role:'content',phase_id:'c'}]}
  const draw=(a,b)=>{const draws=[a,b];return select(state,dir,now,()=>draws.shift())}
  assert.equal(draw(.74,.19).agent,'claude')
  assert.equal(draw(.74,.2).agent,'codex')
  assert.equal(draw(.75,.3).role,'content')
  assert.equal(draw(.75,.3).agent,'claude')
  assert.equal(draw(.9,.81).agent,'codex')
  assert.equal(draw(.1,.5).phase_id,'a')
})

test('priority orders tickets and the weighted round gives every ready writer a turn',t=>{
  const root=setup(t,{engine:roles.engine,content:roles.engine,compactor:roles.engine})
  const state={sessions:[],assignments:[
    {...phase,role:'compactor',title:'[P3] Consolidate'},
    phase,{...phase,phase_id:'first',title:'[P1] Integrate'},
    {...phase,role:'content',title:'[P2] Next'}
  ]}
  const turns=[]
  for(let i=0;i<6;i++){
    const task=select(state,root,now,()=>.99)
    if(task.role==='engine')assert.equal(task.phase_id,'first')
    turns.push(task.role)
    state.sessions.unshift({...task,state:'dead'})
  }
  assert.deepEqual(turns,['engine','content','compactor','engine','content','compactor'])
})

test('PM receives the velocity tool on scheduled visits',()=>{
  const task=select({sessions:[],assignments:[]})
  assert.equal(task.role,'pm')
  assert.match(task.instructions,/sulion project velocity testament/)
})

test('a live writer leaves room for a reader, with no implicit retry of unfinished phases',t=>{
  const dir=setup(t,{...roles,content:roles.engine})
  const assignments=[phase,{...phase,role:'content',phase_id:'b'}]
  assert.equal(select({sessions:[live],assignments},dir),undefined)
  assignments.push({...phase,role:'review',phase_id:'c'})
  assert.equal(select({sessions:[live],assignments},dir).role,'review')
  assert.equal(select({sessions:[live,{...live,role:'review'}],assignments},dir),undefined)
  for(const status of ['in_progress','blocked','completed']){
    assert.equal(select({sessions:[],assignments:[{...phase,status}]},dir),undefined)
  }
})

test('recurring roles reload their skill and respect cadence across restarts',t=>{
  const dir=setup(t,{pm:{weight:1,claude:.5,everyMinutes:30}})
  const idle={sessions:[],assignments:[]}
  assert.equal(select(idle,dir,now),undefined)
  mkdirSync(join(dir,'roles/pm'),{recursive:true})
  const path=join(dir,'roles/pm/SKILL.md')
  writeFileSync(path,'first skill')
  const task=select(idle,dir,now)
  assert.match(task.instructions,/first skill/)
  assert.equal(task.phase_id,undefined)
  const state={...idle,sessions:[{...live,role:'pm',state:'dead'}]}
  assert.equal(select(state,dir,now),undefined)
  writeFileSync(path,'updated skill')
  assert.match(select(state,dir,now+1800000).instructions,/updated skill/)
})

test('repeated checks and overlong workers are interrupted through Sulion',async t=>{
  const dir=setup(t)
  const check={name:'bash',command:'pnpm test'}
  const repeated=[check,check,check]
  assert.equal(looping([check,check]),false)
  assert.equal(looping([check,{name:'apply_patch'},...repeated]),false)
  assert.equal(looping(repeated),true)
  for(const expired of [false,true]){
    const commands=[]
    await tick({mode:'running'},async(cmd,target)=>{
      commands.push([cmd,target])
      if(cmd==='list')return {sessions:[live],assignments:[phase]}
      if(cmd==='status')return {state:'live',operations:repeated}
    },dir,now+(expired?workerLimit:0))
    assert.deepEqual(commands.at(-1),['interrupt',live.id])
    assert.equal(commands.length,expired?2:3)
  }
})

test('an unavailable status does not prevent interrupting another overdue session',async t=>{
  const dir=setup(t)
  const overdue={...live,id:'overdue',role:'review',started_at:new Date(now-workerLimit)}
  const interrupted=[]
  await assert.rejects(tick({mode:'running'},async(cmd,target)=>{
    if(cmd==='list')return {sessions:[live,overdue],assignments:[]}
    if(cmd==='status')throw Error('status unavailable')
    if(cmd==='interrupt')interrupted.push(target)
  },dir,now),/status unavailable/)
  assert.deepEqual(interrupted,['overdue'])
})

function recentVisits(){
  const roles=JSON.parse(readFileSync(join(import.meta.dirname,'roles.json'),'utf8'))
  return Object.keys(roles).filter(role=>roles[role].everyMinutes)
    .map(role=>({...live,role,phase_id:null,state:'dead'}))
}

test('recurring creators can all initiate work without PM tickets and respect occupied slots',()=>{
  const state={sessions:[],assignments:[]}
  const root=import.meta.dirname
  const visits=recentVisits()
  for(const _ of visits){
    const task=select(state,root,now,()=>0)
    assert.equal(task.phase_id,undefined)
    if(!state.sessions.length)assert.equal(task.role,'pm')
    state.sessions.unshift({...live,role:task.role,phase_id:null,state:'dead'})
  }
  const seen=new Set(state.sessions.map(s=>s.role))
  for(const role of ['designer','content','puzzle-design','language-design','art-direction'])assert.ok(seen.has(role))
  assert.equal(select(state,root,now),undefined)
})

test('one writer, one design specialist and one tester can work together',()=>{
  const root=import.meta.dirname
  const config=JSON.parse(readFileSync(join(root,'roles.json'),'utf8'))
  const state={sessions:[live,...recentVisits()],assignments:['content','puzzle-design','art-direction','play-tester','review']
    .map(role=>({...phase,role,phase_id:role}))}
  const choose=()=>select(state,root,now,()=>0)
  const occupied=['writer']
  for(let i=0;i<2;i++){
    const task=choose(),name=slot(config[task.role])
    occupied.push(name)
    if(name==='design')assert.match(task.instructions,/Leave the shared checkout and dist untouched/)
    state.sessions.unshift({...live,role:task.role,phase_id:task.phase_id})
  }
  assert.deepEqual(occupied.sort(),['design','tester','writer'])
  assert.equal(choose(),undefined)
  for(const name of occupied){
    const sessions=state.sessions.filter(s=>s.state==='live'&&slot(config[s.role])===name)
    const assignments=state.assignments.filter(a=>slot(config[a.role])===name)
    assert.equal(select({sessions:[...sessions,...recentVisits()],assignments},root,now),undefined)
  }
})

test('Play Tester alone gets an hour and Astra is favored on each independent draw',async()=>{
  const state={sessions:recentVisits(),assignments:[{...phase,role:'play-tester'}]}
  assert.equal(select(state,import.meta.dirname,now,()=>.19).agent,'claude')
  assert.equal(select(state,import.meta.dirname,now,()=>.20).agent,'codex')
  const tester={...live,role:'play-tester',started_at:new Date(now)}
  const reviewer={...live,role:'review',started_at:new Date(now)}
  const commands=[]
  const poll=(s,age)=>tick({mode:'running'},async cmd=>{
    commands.push(cmd)
    if(cmd==='list')return {sessions:[s,...recentVisits().map(r=>({...r,started_at:new Date(now+age)}))],assignments:[]}
    if(cmd==='status')return {state:'live',operations:[]}
  },import.meta.dirname,now+age)
  await poll(reviewer,workerLimit)
  assert.equal(commands.at(-1),'interrupt')
  await poll(tester,workerLimit*2-1)
  assert.equal(commands.at(-1),'status')
  await poll(tester,workerLimit*2)
  assert.equal(commands.at(-1),'interrupt')
})

test('the configured role names resolve to separate skills and share the founding brief',()=>{
  const root=import.meta.dirname
  const config=JSON.parse(readFileSync(join(root,'roles.json'),'utf8'))
  const brief=readFileSync(join(root,'BRIEF.md'),'utf8')
  const sessions=recentVisits()
  for(const [role,rule] of Object.entries(config)){
    assert.ok(rule.weight>0 && rule.claude>=0 && rule.claude<=1,role)
    const state={sessions,assignments:[{...phase,role,plan:'Spoiler',status_note:'Solution'}]}
    const task=select(state,root,now,()=>0)
    assert.equal(task.role,role)
    assert.equal(task.phase_id,phase.phase_id)
    assert.ok(task.instructions.includes(brief))
    assert.ok(task.instructions.includes(readFileSync(join(root,'roles',role,'SKILL.md'),'utf8').trim()))
    if(role==='play-tester'){
      assert.ok(task.assignment.includes(phase.description))
      assert.doesNotMatch(task.assignment,/Spoiler|Solution/)
    }
    if(role==='art-direction')assert.equal(task.agent,'codex')
  }
})

test('changing a weight can introduce a specialty but cannot route art direction to Claude',t=>{
  const root=setup(t,{'art-direction':{weight:1,claude:1},sound:{weight:1,claude:1}})
  const state={sessions:[],assignments:['art-direction','sound'].map(role=>({...phase,role}))}
  assert.equal(select(state,root,now,()=>0).agent,'codex')
  const sound=select(state,root,now,()=>.8)
  assert.equal(sound.role,'sound')
  assert.equal(sound.agent,'claude')
})

test('recurring visits and a delegated phase use the same project launch path',async t=>{
  const dir=setup(t)
  const path=process.env.PATH
  t.after(()=>{process.env.PATH=path})
  process.env.PATH=dir
  writeFileSync(join(dir,'sulion'),`#!${process.execPath}
import fs from 'node:fs'
import assert from 'node:assert/strict'
const file=import.meta.dirname+'/launches'
const launches=fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):[]
const cmd=process.argv[5]
assert.deepEqual(process.argv.slice(2),['project','--tenant','testament',cmd,'testament'])
if(cmd==='list'){
 const sessions=launches.map(({role},i)=>({role,id:String(i),state:'dead',started_at:new Date(${now})}))
 const assignments=launches.some(t=>t.role==='designer')&&!launches.some(t=>t.phase_id)?[${JSON.stringify(phase)}]:[]
 console.log(JSON.stringify({sessions,assignments}))
}else{
 assert.equal(cmd,'launch')
 launches.push(JSON.parse(fs.readFileSync(0)))
 fs.writeFileSync(file,JSON.stringify(launches))
 console.log(JSON.stringify({id:String(launches.length-1)}))
}`,{mode:0o700})
  for(let i=0;i<recentVisits().length+2;i++)await tick({mode:'running'},project,import.meta.dirname,now+i*15000,()=>.9)
  const tasks=JSON.parse(readFileSync(join(dir,'launches')))
  assert.equal(tasks[0].role,'pm')
  assert.equal(tasks.length,recentVisits().length+1)
  const work=tasks.find(t=>t.phase_id===phase.phase_id)
  assert.equal(work.role,'engine')
  assert.ok(work.assignment.includes(phase.description))
})

const settle=()=>new Promise(resolve=>setImmediate(resolve))

test('the viewer starts idle and Pause catches a launch already submitted to Sulion',async t=>{
  const commands=[]
  const launch=Promise.withResolvers()
  const app=startOrchestration(async(cmd,target)=>{
    commands.push([cmd,target])
    if(cmd==='messages')return []
    if(cmd==='list')return {sessions:[],assignments:[]}
    if(cmd==='launch')return launch.promise
  })
  t.after(app.stop)
  await settle()
  assert.equal(app.view.mode,'stopped')
  assert.deepEqual(commands.map(c=>c[0]),['messages','list'])
  assert.equal(app.control('resume'),false)
  assert.ok(app.control('start'))
  await settle()
  assert.equal(app.view.launching,'pm')
  assert.equal(app.control('start'),false)
  assert.ok(app.control('pause'))
  assert.equal(app.control('resume'),false)
  launch.resolve({id:'late'})
  await settle()
  assert.deepEqual(commands.at(-1),['interrupt','late'])
  assert.equal(app.view.mode,'pausing')
})

test('Pause interrupts all three slots immediately, even with a status read pending',async t=>{
  const stopped=[]
  const waiting=Promise.withResolvers()
  const app=startOrchestration(async(cmd,target)=>{
    if(cmd==='list')return {sessions:[],assignments:[]}
    if(cmd==='messages')return []
    if(cmd==='interrupt')stopped.push(target)
    if(cmd==='status')return waiting.promise
  })
  t.after(app.stop)
  await settle()
  const workers=[live,{...live,id:'reader',role:'review'},{...live,id:'design',role:'puzzle-design'}]
    .map(s=>({...s,started_at:new Date()}))
  const call=async(cmd,target)=>{
    if(cmd==='list')return {sessions:workers,assignments:[phase]}
    if(cmd==='status')return waiting.promise
    assert.fail('Unexpected '+cmd+' '+target)
  }
  app.view.mode='running'
  const poll=tick(app.view,call)
  await settle()
  assert.ok(app.control('pause'))
  assert.deepEqual(stopped,['worker','reader','design'])
  waiting.resolve({state:'live',operations:[]})
  await poll
  await settle()
  assert.equal(app.view.mode,'paused')
})

test('Resume runs a PM review before any ready phase and requires a clean PM exit',async()=>{
  const sessions=recentVisits()
  sessions.find(s=>s.role==='pm').exit_code=130
  const tasks=[]
  const state={sessions,assignments:[phase,{...phase,phase_id:'b',status:'in_progress'}]}
  const call=async(cmd,target,input)=>{
    if(cmd==='list')return structuredClone(state)
    if(cmd==='status')return {state:'live',operations:[]}
    if(cmd==='launch'){
      tasks.push(input)
      return {id:'review-'+tasks.length}
    }
    assert.fail('Unexpected '+cmd)
  }
  const view={mode:'stopped'}
  const poll=()=>tick(view,call,import.meta.dirname,now)
  await poll()
  assert.equal(view.mode,'paused')
  assert.deepEqual(tasks,[])
  view.mode='reviewing'
  await poll()
  assert.equal(tasks[0].role,'pm')
  assert.equal(tasks[0].phase_id,undefined)
  assert.match(tasks[0].instructions,/sulion project velocity testament/)
  const pm={...live,id:'review-1',role:'pm',phase_id:null}
  sessions.unshift(pm)
  await poll()
  assert.equal(tasks.length,1)
  Object.assign(pm,{state:'dead',exit_code:0})
  await poll()
  assert.equal(view.mode,'running')
  assert.equal(tasks[1].phase_id,phase.phase_id)
  Object.assign(view,{mode:'reviewing',reviewId:pm.id})
  pm.exit_code=1
  await poll()
  assert.equal(view.mode,'paused')
  assert.equal(tasks.length,2)
})
