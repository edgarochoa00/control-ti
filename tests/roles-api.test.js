import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { emptyDatabase, mutateDatabase } from '../lib/campus/domain.js';
import { withDatabase } from '../lib/campus/repository.js';
const temporary=await mkdtemp(path.join(tmpdir(),'campus-role-api-'));
process.env.NODE_ENV='test';process.env.CAMPUS_TEST_IDENTITIES='true';process.env.CAMPUS_LOCAL_MODE='true';process.env.CAMPUS_DATA_DIR=temporary;delete process.env.FIREBASE_PROJECT_ID;
const collection=await import('../app/api/[resource]/route.js'), individual=await import('../app/api/[resource]/[id]/route.js');
after(()=>rm(temporary,{recursive:true,force:true}));
async function call(uid,method,resource,id,input) {
  const response=await (id?individual:collection)[method](new Request(`http://localhost:3000/api/${resource}${id?`/${id}`:''}`,{method,headers:{'Content-Type':'application/json','x-campus-local-user':uid},...(input?{body:JSON.stringify(input)}:{})}),{params:Promise.resolve({resource,id})});
  return {status:response.status,body:await response.json()};
}
async function setup() {
  return withDatabase(db=>{
    Object.assign(db,emptyDatabase(true));const act=(uid,r,id,input)=>mutateDatabase(db,uid,r,id,input,'2026-10-02T15:00:00Z');
    const a=act('local-admin','areas',null,{name:'A',building:'A'}),b=act('local-admin','areas',null,{name:'B',building:'B'});
    act('local-admin','users',null,{uid:'chief',name:'Jefe',email:'chief@example.com',role:'chief',active:true,scope:'all'});
    act('local-admin','users',null,{uid:'manager',name:'Encargado',email:'manager@example.com',role:'manager',active:true,scope:'areas',areaIds:[a.id]});
    const e=act('local-admin','equipment',null,{name:'Equipo',inventory:'API-A',type:'Laptop',areaId:a.id,location:'A',cost:9000});
    const t=act('local-requester','tickets',null,{title:'Falla',description:'Sin respuesta',areaId:a.id,equipmentId:e.id,location:'A'});
    act('local-admin','tickets',t.id,{action:'assign',assigneeId:'local-technician',category:'Hardware',priority:'Alta',scheduledAt:'2026-10-02T15:00:00Z',estimatedMinutes:30});
    act('local-technician','tickets',t.id,{action:'start',presenceNote:'Confirmado por teléfono'});act('local-technician','tickets',t.id,{action:'resolve',diagnosis:'Fuente',resolution:'Se cambió'});
    act('local-requester','tickets',t.id,{action:'release',comment:'Confirmado'});const answered=act('local-requester','tickets',t.id,{action:'evaluate',survey:{punctuality:'yes',problemSolved:'yes',attitude:'respectful',exceededTime:'no',communication:'clear',care:'yes'},comment:'Trabajo revisado'});
    return {a,b,e,t,evaluationId:answered.evaluations[0].id};
  },true);
}
test('HTTP01 consulta individual y búsqueda no recuperan equipo sin permiso',async()=>{
  const {e}=await setup();assert.equal((await call('local-admin','PATCH','users','local-technician',{permissions:['tickets.work']})).status,200);
  assert.equal((await call('local-technician','GET','equipment',e.id)).status,404);
  const list=await call('local-technician','GET','equipment');assert.equal(list.status,200);assert.equal(list.body.total,0);
  const snapshot=await call('local-technician','GET','snapshot');assert.equal(snapshot.body.equipment.length,0);assert.equal(snapshot.body.tickets[0].equipmentName,'Equipo');
});
test('HTTP02 dos peticiones concurrentes de calificación guardan una sola nota',async()=>{
  const {t,evaluationId}=await setup();const grade={action:'grade',evaluationId,rating:4,comment:'Revisión'};
  const responses=await Promise.all([call('chief','PATCH','tickets',t.id,grade),call('chief','PATCH','tickets',t.id,{...grade,rating:1})]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
  const stored=await call('chief','GET','tickets',t.id);assert.equal(stored.body.data.status,'Cerrado');assert.equal(stored.body.data.evaluations.length,1);
  const events=await call('chief','GET','events');assert.equal(events.body.data.filter(e=>e.label==='Calificación del jefe de taller registrada').length,1);
});
test('HTTP03 retirar permiso impide actuar con sesión anterior en la siguiente petición',async()=>{
  const {t,evaluationId}=await setup();const result=await call('local-admin','PATCH','users','chief',{permissions:['tickets.manage']});assert.equal(result.status,200);
  assert.equal((await call('chief','PATCH','tickets',t.id,{action:'grade',evaluationId,rating:5,comment:'Intento con sesión previa'})).status,403);
  assert.equal((await call('local-admin','GET','tickets',t.id)).body.data.evaluations[0].rating,null);
});
test('HTTP04 cambio de encargado a solicitante por PATCH no conserva gestión',async()=>{
  const {a}=await setup();assert.equal((await call('local-admin','PATCH','users','manager',{role:'requester'})).status,200);
  const created=await call('manager','POST','tickets',null,{title:'Propio',description:'Falla',areaId:a.id,location:'A'});
  assert.equal(created.status,201);assert.equal((await call('manager','PATCH','tickets',created.body.data.id,{action:'classify',category:'Hardware',priority:'Alta'})).status,403);
  assert.deepEqual((await call('manager','GET','snapshot')).body.me.permissions,['tickets.create']);
});
test('HTTP05 suspensión después de entrega bloquea lectura y acciones de la cuenta',async()=>{
  const {t}=await setup();assert.equal((await call('local-admin','PATCH','users','local-technician',{active:false})).status,200);
  assert.equal((await call('local-technician','GET','snapshot')).status,403);
  assert.equal((await call('local-technician','GET','tickets',t.id)).status,403);
  assert.equal((await call('local-technician','PATCH','tickets',t.id,{action:'start',presenceNote:'Confirmado por teléfono'})).status,403);
});
