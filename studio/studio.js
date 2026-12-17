const $=id=>document.getElementById(id)
const mode=location.pathname.slice(1)
const frame=document.querySelector('iframe')
const keys=['testament-cathedral-v2','testament-tables-v1','testament-volume']
const prefix=mode==='test'?'trial:':'player:'
function saved(){return Object.fromEntries(keys.flatMap(k=>localStorage[prefix+k]?[[k,localStorage[prefix+k]]]:[]))}
async function post(url,data={}){
 const response=await fetch('/'+url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+localStorage.operator},body:JSON.stringify(data)})
 if(!response.ok)throw Object.assign(Error(response.status===401?'Pair this browser again.':'Request failed ('+response.status+')'),{status:response.status})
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
 let timer,request=0
 $('agents').onclick=()=>refresh($('agents').dataset.action)
 async function refresh(action){
  clearTimeout(timer)
  const current=++request
  if(action){
    $('agents').disabled=true
    $('control-error').textContent=''
  }
  try{
   const s=action?await post('agents',{action}):await post('status')
   if(current!==request)return
   $('access').hidden=true
   $('studio').hidden=false
   if(s.team){
     const {show}=await import('/team.js')
     if(current!==request)return
     $('sections').hidden=false
     $('control-error').textContent=''
     show(s.team)
   }else{
     $('health').textContent='Saved activity'
     $('sections').hidden=true
     $('history').textContent=[s.goal,...(s.log||[]).map(m=>m.text)].join('\n')||'No recorded activity.'
   }
  }catch(e){
   if(current!==request)return
   if(e.status===401){
     $('access').hidden=false
     $('studio').hidden=true
     $('history').replaceChildren()
   }else if(action){
     $('control-error').textContent=e.status===409?'Team state changed. Refreshing…':'Could not confirm the change. Checking team status…'
   }else{
     $('studio').hidden=false
     $('health').textContent='Disconnected'
     $('health').className='warning'
   }
  }
  timer=setTimeout(refresh,action?500:5000)
 }
 refresh()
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
