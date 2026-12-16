const $=id=>document.getElementById(id)
const mode=location.pathname.slice(1)
const frame=document.querySelector('iframe')
const keys=['testament-cathedral-v2','testament-tables-v1','testament-volume']
const prefix=mode==='test'?'trial:':'player:'
function saved(){return Object.fromEntries(keys.flatMap(k=>localStorage[prefix+k]?[[k,localStorage[prefix+k]]]:[]))}
async function post(url,data={}){
 const response=await fetch('/'+url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+localStorage.operator},body:JSON.stringify(data)})
 if(!response.ok)throw Error(response.status===401?'Pair this browser again.':'Request failed ('+response.status+')')
 return response.json()
}
const release=await fetch('/release').then(r=>r.json())
if(mode==='test'){const id=new URLSearchParams(location.search).get('build');if(/^[a-f0-9-]{36}$/.test(id))release.id=id}
let state,channel
if(mode){
 document.body.classList.add('game')
 $('progress').hidden=mode==='watch'
 window.addEventListener('message',e=>{
   if(e.source!==frame.contentWindow||e.origin!=='null'||e.data!=='cathedral-ready')return
   const pipe=new MessageChannel()
   channel?.close()
   channel=pipe.port1
   channel.onmessage=({data})=>{
     if(mode==='watch')return
     if(keys.includes(data.key)&&typeof data.value==='string'&&data.value.length<1000000)localStorage[prefix+data.key]=data.value
     if(data.physical&&mode==='play'&&localStorage.operator)post('physical',data.physical).catch(e=>$('result').textContent=e.message)
   }
   frame.contentWindow.postMessage({kind:'cathedral',state,publish:mode==='play'&&!!localStorage.operator,save:mode==='watch'?{}:saved()},'*',[pipe.port2])
 })
 $('export').onclick=()=>{
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([JSON.stringify(saved())],{type:'application/json'}))
    link.download='testament.json'
    link.click()
    URL.revokeObjectURL(link.href)
 }
 $('import').onchange=async()=>{
   try {
     const file=$('import').files[0]
     if(file.size>1000000)throw Error()
     let data=JSON.parse(await file.text())
     if(data.version===2)data={[keys[0]]:JSON.stringify(data)}
     const player=JSON.parse(data[keys[0]])
     if(player.version!==2||!["nave","stair","garden","water","crypt","scriptorium","choir"].includes(player.place)||!Number.isFinite(player.x)||!Number.isFinite(player.z))throw Error()
     for(const k of keys)if(k in data)JSON.parse(data[k])
     if(!confirm('Replace progress in this browser?'))return
     channel?.close()
     for(const k of keys)if(k in data)localStorage[prefix+k]=data[k]
     frame.remove()
     location.reload()
   }catch{$('result').textContent='This save is incompatible.'}
 }
}else {
 $('build').textContent=release.summary
 $('pair').onsubmit=async e=>{
   e.preventDefault()
   try{localStorage.operator=(await post('pair',{code:e.target[0].value.trim()})).token;location.reload()}
   catch{$('access').querySelector('[role=alert]').textContent='Code invalid or expired.'}
 }
 const act=async(action,text)=>{
   try{await post('control',{action,text});$('notice').textContent='Sent to the studio.'}
   catch(e){$('notice').textContent=e.message}
 }
 $('steer').onsubmit=e=>{e.preventDefault();act(e.submitter.value||'steer',e.target[0].value);e.target.reset()}
 $('cancel').onclick=()=>act('cancel')
 async function refresh(){
  try{
   const s=await post('status')
   $('access').hidden=true
   $('studio').hidden=false
   $('health').textContent=s.stale?'SUPERVISOR STALE':s.paused?'PAUSED':s.health
   $('goal').textContent=s.current?.text||s.goal
   $('next').textContent=s.next
   $('role').textContent=s.current?.model?s.current.role+' · '+s.current.model:'Idle'
   $('elapsed').textContent=(s.current?.started?Math.floor((Date.now()-s.current.started)/1000)+'s':'—')+' / 30 min · checks 10 min'
   $('cost').textContent=s.cost||'Subscription · usage not reported'
   $('change').textContent=s.release.summary+' · '+new Date(s.release.time).toLocaleString()
   $('pause').textContent=s.paused?'Resume':'Pause'
   $('pause').onclick=()=>act(s.paused?'resume':'pause')
   $('history').replaceChildren(...[...(s.log||[])].reverse().map(entry=>{
     const p=document.createElement('p')
     p.textContent=new Date(entry.time).toLocaleTimeString()+'   '+entry.text
     return p
   }))
  }catch(e){$('health').textContent='OFFLINE';$('access').hidden=false;$('studio').hidden=true}
 }
 refresh()
 setInterval(refresh,2500)
}
const stream=new EventSource('/world')
stream.onerror=()=>$('clock').textContent='World disconnected'
stream.onmessage=e=>{
 const update=JSON.parse(e.data)
 if(!update.state)return
 state=update.state
 $('lamp').setAttribute('transform','translate('+state.lamp.x+' '+state.lamp.z+')')
 $('clock').textContent='NAVE  ·  '+(state.step/10).toFixed(1)+' s'
 $('event').textContent=update.event||state.lastEvent
 if(mode&&!frame.hasAttribute('src')){
   frame.src='/game/'+release.id+'/index.html?'+mode
   frame.hidden=false
   $('cover').hidden=true
 }
 if(mode!=='test')channel?.postMessage(state)
}
