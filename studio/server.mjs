import http from 'node:http'
import {fork} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {realpathSync,readFileSync,cpSync,mkdirSync,rmSync} from 'node:fs'
import {join,extname,sep} from 'node:path'
import {repo,home,port,file,store,read} from './paths.mjs'
import {physicalKeys} from '../dist/app/shared-world.js'

const streams=new Set()
let world,state,supervisor,stopping=false
const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.mp3':'audio/mpeg','.woff2':'font/woff2','.svg':'image/svg+xml'}
function supervise(name){
  const child=fork(new URL(name+'.mjs',import.meta.url),[home],{cwd:repo})
  if(name==='world'){
    world=child
    child.on('message',update=>{
      state=update.state
      for(const res of streams)res.write('data: '+JSON.stringify(update)+'\n\n')
    })
  }else supervisor=child
  child.on('exit',()=>{
    if(name==='world')state=null
    if(!stopping)setTimeout(()=>supervise(name),3000)
  })
}
function initialRelease(){
  if(read('release.json'))return
  mkdirSync(file('builds'),{recursive:true})
  const id=randomUUID()
  cpSync(join(repo,'dist'),file('builds/'+id),{recursive:true})
  store('release.json',{id,summary:'The wandering lamp · a shared cathedral',time:Date.now()})
}
function serve(res,root,name,game=false){
  const path=realpathSync(join(root,name))
  if(!path.startsWith(realpathSync(root)+sep)||!types[extname(path)])return res.writeHead(404).end()
  if(game){
    res.setHeader('Access-Control-Allow-Origin','*')
    res.setHeader('Content-Security-Policy',"sandbox allow-scripts allow-pointer-lock; default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; font-src 'self'; frame-ancestors 'self'")
  }
  res.setHeader('Content-Type',types[extname(path)]+'; charset=utf-8')
  res.end(readFileSync(path))
}
const server=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  const send=(code,data)=>res.writeHead(code,{'Content-Type':'application/json'}).end(JSON.stringify(data))
  try{
    const url=new URL(req.url,'http://localhost')
    const path=url.pathname
    if(path.startsWith('/game/')){
      const match=path.match(/^\/game\/([a-f0-9-]+)\/(.+)$/)
      if(!match)return send(404,{})
      return serve(res,file('builds/'+match[1]),decodeURIComponent(match[2]),true)
    }
    res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
    if(['/','/play','/watch','/test','/studio.js','/studio.css'].includes(path)){
      return serve(res,join(repo,'studio'),path.includes('.')?path.slice(1):'index.html')
    }
    if(path==='/world'&&req.method==='GET'){
      res.writeHead(200,{'Content-Type':'text/event-stream','Connection':'keep-alive'})
      streams.add(res)
      res.on('close',()=>streams.delete(res))
      res.write('data: '+JSON.stringify({state})+'\n\n')
      return
    }
    if(path==='/release')return send(200,read('release.json'))
    const origin='http://'+req.headers.host
    if(req.headers.origin && req.headers.origin!==origin)return send(403,{})
    if(req.method!=='POST'||req.headers['content-type']!=='application/json')return send(405,{})
    let raw=''
    req.setEncoding('utf8')
    for await(const part of req){raw+=part;if(raw.length>8192)return send(413,{})}
    const input=JSON.parse(raw)
    if(path==='/pair'){
      const pair=read('pair.json',{})
      if(!pair.code||input.code!==pair.code||Date.now()>pair.until)return send(403,{})
      rmSync(file('pair.json'))
      const token=randomUUID()
      store('operator.json',token)
      return send(200,{token})
    }
    const owner=read('operator.json')
    if(!owner||req.headers.authorization!=='Bearer '+owner)return send(401,{})
    if(path==='/physical'){
      if(!world.connected||!state)return send(503,{})
      if(!physicalKeys.every(k=>typeof input[k]==='boolean'))return send(400,{})
      world.send(Object.fromEntries(physicalKeys.map(k=>[k,input[k]])))
      return send(200,{})
    }
    if(path==='/status'){
      const status=read('status.json',{})
      return send(200,{...status,stale:!status.heartbeat||Date.now()-status.heartbeat>15000,world:!!state,release:read('release.json')})
    }
    if(path==='/control'&&['pause','resume','cancel','steer','assign'].includes(input.action)){
      if(!supervisor.connected)return send(503,{})
      supervisor.send({action:input.action,text:String(input.text||'').trim().slice(0,2000)})
      return send(202,{})
    }
    send(404,{})
  }catch(e){send(e.code==='ENOENT'?404:400,{})}
})
server.listen(port,'0.0.0.0',()=>{
  initialRelease()
  supervise('world')
  supervise('supervisor')
  console.log('Testament LAN port',server.address().port)
})
function stop(){
  stopping=true
  supervisor?.kill()
  world?.kill()
  server.close()
  server.closeAllConnections()
}
process.on('SIGINT',stop)
process.on('SIGTERM',stop)
