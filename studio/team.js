const $=id=>document.getElementById(id)
const role=name=>name==='pm'?'PM':name.replaceAll('-',' ').replace(/\b\w/g,c=>c.toUpperCase())
const time=value=>new Date(value).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
const provider=agent=>({claude:'Claude Sonnet',codex:'Codex Astra'}[agent]||agent||'Connecting')
const minute=60000
function duration(session){
 const elapsed=(session.ended_at?Date.parse(session.ended_at):Date.now())-Date.parse(session.started_at)
 return elapsed<minute?'<1 min':Math.floor(elapsed/minute)+' min'
}
function el(tag,text,cls){
 const node=document.createElement(tag)
 if(text!=null)node.textContent=text
 if(cls)node.className=cls
 return node
}
function row(...items){
 const line=el('div',null,'meta')
 line.append(...items.filter(Boolean))
 return line
}
function note(text){return el('p',text,'note')}
function badge(text,cls=''){return el('span',text,'badge '+cls)}
function heading(text){return el('h3',text)}
function runLine(s){
 const state=s.state==='live'?'Live':s.exit_code==null?'Ended':'Exit '+s.exit_code
 return row(badge(state,s.state==='live'?'live':s.exit_code?'blocked':''),
  el('strong',role(s.role)),el('span',provider(s.agent)),el('time',duration(s)))
}
function activity(s){
 const text=s.interrupt?'Interrupt requested · '+s.interrupt:[s.activity,s.operation].filter(Boolean).join(' · ')
 return text?note(text):''
}
function work(team){
 const live=team.sessions.filter(s=>s.state==='live')
 const list=[]
 const goals=new Map()
 for(const task of team.assignments){
   if(!goals.has(task.plan_id))goals.set(task.plan_id,[])
   goals.get(task.plan_id).push(task)
 }
 for(const s of live){
   if(team.assignments.some(a=>a.phase_id===s.phase_id))continue
   const item=el('article')
   item.append(runLine(s),note(s.id===team.reviewId?'Reviewing unfinished work':s.phase_id?'Finishing session':'Scheduled check-in'),activity(s))
   list.push(item)
 }
 if(team.launching)list.push(note('Launching '+role(team.launching)+'…'))
 else if(!live.length&&team.mode==='running')list.push(note('Waiting for eligible work.'))
 for(const phases of goals.values()){
   list.push(heading(phases[0].plan))
   for(const a of phases){
     const active=live.find(s=>s.phase_id===a.phase_id)
     const pending=a.status==='pending'
     const waiting=pending&&!team.roles?.[a.role]?.weight
     const status=waiting?'Unstaffed':pending?'Pending':'Unfinished'
     const item=el('details')
     item.dataset.key=a.phase_id
     const summary=el('summary')
     if(active){
       const title=el('div',null,'current')
       title.append(runLine(active),el('h4',a.title),activity(active))
       summary.append(title)
     }else{
       summary.append(badge(status,waiting||!pending?'blocked':''),el('strong',a.title),el('span',role(a.role),'assignee'))
     }
     item.append(summary,note(a.description||'No phase description.'))
     if(a.status_note)item.append(note(a.status_note))
     item.append(el('time','Updated '+time(a.updated_at)))
     list.push(item)
   }
 }
 if(!goals.size)list.push(note('No open assignments.'))
 list.push(heading('Recent messages'),...messages(team.messages.slice(-3)))
 return list
}
function parse(message){
 const match=message.body.match(/^\[(decision|dissent|question|research|outcome|blocked)\]\s*/i)
 return {kind:match?.[1].toLowerCase(),body:message.body.slice(match?.[0].length||0)}
}
function messages(items){
 if(!items.length)return [note('No messages to show.')]
 return items.slice().reverse().map(m=>{
   const {kind,body}=parse(m)
   const article=el('article')
   article.append(row(el('strong',role(m.sender_role||'unknown')),el('span','→ '+role(m.recipient)),
     kind&&badge(kind,kind),el('time',time(m.created_at))),el('p',body))
   return article
 })
}
function people(team){
 const list=[note('One role per slot. Priority sets the order within each round. Weights break ties.')]
 for(const [name,r] of Object.entries(team.roles||{})){
   const article=el('article')
   const current=team.sessions.find(s=>s.role===name&&s.state==='live')
   const chance=Math.round(r.claude*100)
   article.append(row(el('strong',role(name)),current&&badge('Live','live'),
     badge(r.readOnly?'Tester · read only':r.slot==='design'?'Design':'Writer'),el('span','Weight '+r.weight,'assignee')),
     note([r.everyMinutes?'Every '+r.everyMinutes+' min':'By assignment',
       chance===0?'Codex only':chance===100?'Claude only':chance+'% Claude · '+(100-chance)+'% Codex'].join('  /  ')))
   list.push(article)
 }
 return list
}
function sessions(team){
 if(!team.sessions.length)return [note('No agent sessions yet.')]
 return team.sessions.map(s=>{
   const article=el('article')
   const task=team.assignments.find(a=>a.phase_id===s.phase_id)
   article.append(runLine(s),note(time(s.started_at)+' · '+(task?.title||(s.phase_id?'Assigned work':'Check-in'))))
   const sent=team.messages.filter(m=>m.sender_id===s.id)
   if(sent.length){
     const thread=el('details')
     thread.dataset.key=s.id
     const summary=el('summary','Sent messages ('+sent.length+')')
     thread.append(summary,...messages(sent))
     article.append(thread)
   }
   return article
 })
}

let team,previous
const topics=$('topics'),who=$('who'),feed=$('history')
const buttons=[...document.querySelectorAll('#sections button')]
let tab=buttons.find(b=>b.dataset.tab===sessionStorage.teamTab)?.dataset.tab||'Work'
function render(){
 for(const b of buttons)b.setAttribute('aria-pressed',b.dataset.tab===tab)
 $('filters').hidden=tab!=='Messages'
 const open=new Set([...feed.querySelectorAll('details[open]')].map(d=>d.dataset.key))
 const focused=document.activeElement.closest('details')?.dataset.key
 const selected=team.messages.filter(m=>
   (!who.value||who.value===m.sender_role||who.value===m.recipient)&&
   (!topics.value||parse(m).kind===topics.value))
 const rows=tab==='Messages'?messages(selected):tab==='Team'?people(team):tab==='Sessions'?sessions(team):work(team)
 feed.replaceChildren(...rows)
 for(const d of feed.querySelectorAll('details')){
   if(open.has(d.dataset.key))d.open=true
   if(focused===d.dataset.key)d.querySelector('summary').focus({preventScroll:true})
 }
}
for(const button of buttons)button.onclick=()=>{
 tab=sessionStorage.teamTab=button.dataset.tab
 render()
 feed.scrollTop=0
}
for(const control of [who,topics])control.onchange=()=>{
 sessionStorage[control.id]=control.value
 render()
 feed.scrollTop=0
}
topics.value=sessionStorage.topics||''
export function show(data){
 team=data
 const count=team.sessions.filter(s=>s.state==='live').length
 const [state,action,label,description]={
   stopped:count?['Dispatch off','pause','Pause agents','Interrupt the sessions still running.']:
      ['Stopped','start','Start agents','The PM will convene the team.'],
   running:['Running','pause','Pause agents','Pause interrupts active sessions immediately.'],
   reviewing:['PM review','pause','Pause agents','The PM is revisiting unfinished work before dispatch resumes.'],
   pausing:['Pausing','pause','Pausing…','Waiting for Sulion to confirm that all agents have stopped.'],
   paused:['Paused','resume','Resume agents','The PM will review unfinished work first.']
 }[team.mode]
 $('health').textContent=state+(count?' · '+count+' active':'')
 $('health').className=['running','reviewing'].includes(team.mode)?'active':''
 $('dispatch').hidden=false
 $('dispatch-note').textContent=description
 $('agents').textContent=label
 $('agents').dataset.action=action
 $('agents').disabled=team.mode==='pausing'||(!team.updated&&action==='start')
 $('updated').textContent=team.updated?'Last update '+time(team.updated):''
 const delayed=team.updated&&Date.now()-team.updated>45000
 $('warning').textContent=team.problem||(delayed?'Updates delayed.':team.messagesUnavailable?'Messages unavailable. Showing the last successful read.':'')
 const signature=JSON.stringify([team.mode,team.launching,team.sessions,team.assignments,team.roles,team.messages,Math.floor(Date.now()/minute)])
 if(previous===signature)return
 previous=signature
 const names=new Set([...Object.keys(team.roles||{}),...team.messages.flatMap(m=>[m.sender_role,m.recipient])].filter(Boolean))
 const lookup=[...names].sort()
 if(who.dataset.names!==JSON.stringify(lookup)){
   who.dataset.names=JSON.stringify(lookup)
   who.replaceChildren(new Option('All roles',''),...lookup.map(name=>new Option(role(name),name)))
   who.value=names.has(sessionStorage.who)?sessionStorage.who:''
 }
 render()
}
