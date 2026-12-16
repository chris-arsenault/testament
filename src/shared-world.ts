import {initial,initialStructure,type Physical} from './world.js';
import {advanceActor,newActor,type ActorMotion} from './actor-motion.js';

export const physicalKeys=Object.keys(initialStructure()) as (keyof Physical)[];
export type Shared={
 version:1; step:number; physical:Physical;
 lamp:ActorMotion; possessions:string[]; lastEvent:string;
};
export function physical(w:Physical):Physical {
 const {bridge,passage,ceiling,roots,throne}=w;
 return {bridge,passage,ceiling,roots,throne};
}
// These five transformations are irreversible. A stale client can never
// close a passage another player has opened.
export function applyPhysical(to:Physical,from:Physical) {
 for(const key of physicalKeys)if(from[key]===(key!=='throne'))to[key]=from[key];
}
export function createShared():Shared {
 const room=initial();
 return {version:1,step:0,physical:physical(room),lamp:newActor(room,-2,5,0),possessions:[],lastEvent:'The lamp is lit.'};
}
export function loadShared(raw:string):Shared {
 const s=JSON.parse(raw);
 if(s?.version!==1||!Number.isSafeInteger(s.step)||s.step<0||
    physicalKeys.some(k=>typeof s.physical?.[k]!=='boolean')||
    s.lamp?.place!=='nave'||!['x','y','z','yaw','vy'].every(k=>Number.isFinite(s.lamp[k]))||
    !Array.isArray(s.possessions)||!s.possessions.every((x:unknown)=>typeof x==='string'))
   throw Error('Incompatible cathedral checkpoint');
 return s;
}
export const stepMs=100;
const path=[[-2,-7],[2,-7],[2,6],[-2,6]];
// A votive follows the walkable floor. Never call the player tick here.
export function stepShared(s:Shared) {
 const leg=Math.floor(s.step/180)%path.length;
 const [x,z]=path[leg];
 const room=Object.assign(initial(),s.physical);
 for(let i=0;i<2;i++)advanceActor(room,s.lamp,{x,y:0,z},stepMs/2000,.9,.16,.6);
 s.step++;
 if(s.step%180===0){
   s.lastEvent=['The lamp turns east.','The lamp returns to the doors.','The lamp turns west.','The lamp faces the altar.'][leg];
   return s.lastEvent;
 }
}
