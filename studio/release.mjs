import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {pathToFileURL} from 'node:url'
import {initial as accepted,places as knownPlaces} from '../dist/app/world.js'
import {file,read,store} from './paths.mjs'

export async function compatible(directory){
 const load=path=>import(pathToFileURL(join(directory,'app',path+'.js')))
 const {loadShared}=await load('shared-world')
 const {restore}=await load('world')
 const db=new DatabaseSync(file('world.sqlite'),{readOnly:true})
 try{
   const {json}=db.prepare('SELECT json FROM checkpoint WHERE id=1').get()
   loadShared(json)
   for(const place of knownPlaces){
     const p=restore(JSON.stringify({...accepted(),version:2,place,memory:17}))
     if(p.version!==2||p.memory!==17||p.place!==place)throw Error('Incompatible player save')
   }
   return JSON.parse(json)
 }finally{db.close()}
}

export async function promote(release,expected){
 const checkpoint=await compatible(file('builds/'+release.id))
 if(read('release.json').id!==expected)throw Error('Accepted revision changed')
 store('before-switch.json',checkpoint)
 store('release.json',{...release,previous:expected,time:Date.now()})
}
