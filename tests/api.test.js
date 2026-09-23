import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { emptyDatabase, mutateDatabase, visibleDatabase } from '../lib/campus/domain.js';
import { storageMode } from '../lib/campus/repository.js';
const temporary=await mkdtemp(path.join(tmpdir(),'campus-v2-api-'));
process.env.NODE_ENV='test';process.env.CAMPUS_TEST_IDENTITIES='true';process.env.CAMPUS_DATA_DIR=temporary;process.env.CAMPUS_LOCAL_MODE='true';delete process.env.FIREBASE_PROJECT_ID;
const collection=await import('../app/api/[resource]/route.js');
const individual=await import('../app/api/[resource]/[id]/route.js');
after(()=>rm(temporary,{recursive:true,force:true}));
async function api(method,resource,body,id,user='local-admin',extra={}) {
  const request=new Request(`http://localhost:3000/api/${resource}${id?`/${id}`:''}`,{method,headers:{'Content-Type':'application/json',...(user?{'x-campus-local-user':user}:{}),...extra},...(body!==undefined?{body:typeof body==='string'?body:JSON.stringify(body)}:{})});
  const response=await(id?individual:collection)[method](request,{params:Promise.resolve({resource,id})});return{status:response.status,body:await response.json()};
}
const areaInput={name:'Área de prueba',building:'Edificio de prueba'};
test('API: datos vacíos, identidad, permisos y flujo completo',async t=>{
  let area,equipment,ticket;
  await t.test('no importa datos y exige una identidad incluso en desarrollo',async()=>{
    assert.equal((await api('GET','snapshot',undefined,undefined,null)).status,401);
    const result=await api('GET','snapshot');assert.equal(result.status,200);assert.equal(result.body.equipment.length,0);assert.equal(result.body.areas.length,0);assert.equal(result.body.tickets.length,0);
    assert.equal((await api('GET','constructor')).status,404);
  });
  await t.test('registra áreas y equipos con validaciones y persistencia aislada',async()=>{
    area=(await api('POST','areas',areaInput)).body.data;
    const input={name:'Equipo de prueba',inventory:'TEST-001',type:'Computadora',areaId:area.id,location:'Puesto 1',specs:{cpu:'Procesador de prueba',ram:'16 GB'}};
    assert.equal((await api('POST','equipment',input,undefined,'local-requester')).status,403);
    const created=await api('POST','equipment',input);assert.equal(created.status,201);equipment=created.body.data;
    assert.equal((await api('POST','equipment',input)).status,422);
    assert.equal((await api('PATCH','equipment',{purchaseDate:'2026-02-31'},equipment.id)).status,422);
    const persisted=JSON.parse(await readFile(path.join(temporary,'campus-v2.json'),'utf8'));assert.equal(persisted.equipment[0].inventory,'TEST-001');
  });
  await t.test('reporta sin poder manipular prioridad, solicitante o estado',async()=>{
    const input={title:'No enciende',description:'La pantalla no responde',areaId:area.id,equipmentId:equipment.id,location:'Puesto 1'};
    assert.equal((await api('POST','tickets',{...input,priority:'Urgente'},undefined,'local-requester')).status,422);
    ticket=(await api('POST','tickets',input,undefined,'local-requester')).body.data;
    assert.equal(ticket.requesterId,'local-requester');assert.equal(ticket.status,'Reportado');
    assert.equal((await api('PATCH','tickets',{status:'Cerrado'},ticket.id,'local-requester')).status,422);
    assert.equal((await api('GET','tickets',undefined,ticket.id,'local-technician')).status,404);
    assert.ok((await api('GET','snapshot')).body.notifications.some(n=>n.ticketId===ticket.id));
  });
  await t.test('solo administración asigna y solo el técnico asignado atiende',async()=>{
    const assignment={action:'assign',priority:'Alta',assigneeId:'local-technician',scheduledAt:'2026-09-24T16:00:00Z',estimatedMinutes:60};
    assert.equal((await api('PATCH','tickets',assignment,ticket.id,'local-requester')).status,403);
    assert.equal((await api('PATCH','tickets',{...assignment,estimatedMinutes:0},ticket.id)).status,422);
    assert.equal((await api('PATCH','tickets',assignment,ticket.id)).status,200);
    assert.equal((await api('PATCH','tickets',{action:'start'},ticket.id,'local-requester')).status,403);
    assert.equal((await api('PATCH','tickets',{action:'start'},ticket.id,'local-technician')).status,200);
    assert.equal((await api('PATCH','tickets',assignment,ticket.id)).status,409);
    assert.equal((await api('PATCH','tickets',{action:'resolve',diagnosis:'Cable'},ticket.id,'local-technician')).status,422);
    assert.equal((await api('PATCH','tickets',{action:'wait',reason:'Falta repuesto'},ticket.id,'local-technician')).status,200);
    assert.equal((await api('PATCH','tickets',{action:'start'},ticket.id,'local-technician')).status,200);
    assert.equal((await api('PATCH','tickets',{action:'resolve',diagnosis:'Cable dañado',resolution:'Se sustituyó el cable'},ticket.id,'local-technician')).status,200);
  });
  await t.test('el solicitante devuelve y evalúa; ni el admin puede suplantarlo',async()=>{
    assert.equal((await api('PATCH','tickets',{action:'accept',rating:5,comment:'Listo'},ticket.id)).status,403);
    assert.equal((await api('PATCH','tickets',{action:'reject',comment:'Aún se apaga'},ticket.id,'local-requester')).status,200);
    await api('PATCH','tickets',{action:'start'},ticket.id,'local-technician');
    await api('PATCH','tickets',{action:'resolve',diagnosis:'Fuente inestable',resolution:'Se reemplazó la fuente'},ticket.id,'local-technician');
    assert.equal((await api('PATCH','tickets',{action:'accept',rating:6,comment:'Listo'},ticket.id,'local-requester')).status,422);
    const closed=await api('PATCH','tickets',{action:'accept',rating:5,comment:'Funciona correctamente'},ticket.id,'local-requester');
    assert.equal(closed.body.data.status,'Cerrado');assert.equal(closed.body.data.evaluations.length,2);assert.ok(closed.body.data.closedAt);
    assert.equal((await api('PATCH','tickets',{action:'start'},ticket.id,'local-technician')).status,409);
    const snapshot=(await api('GET','snapshot')).body;assert.ok(snapshot.events.some(e=>e.label==='Reparación aceptada'));assert.ok(snapshot.notifications.some(n=>n.title==='Reparación aceptada'));
  });
  await t.test('protege origen, identidad, bitácora y borrado',async()=>{
    assert.equal((await api('POST','areas',areaInput,undefined,'local-admin',{origin:'https://externo.example'})).status,403);
    assert.equal((await api('POST','areas','{broken')).status,400);
    assert.equal((await api('DELETE','equipment',undefined,equipment.id)).status,405);
    assert.equal((await api('POST','events',{label:'Falso'})).status,404);
    assert.equal((await api('GET','snapshot',undefined,undefined,'missing')).status,403);
  });
});

test('aislamiento por área, concesiones por persona y tiempo real excluyendo esperas',()=>{
  const db=emptyDatabase(true);const act=(uid,resource,id,input,time)=>mutateDatabase(db,uid,resource,id,input,time);
  const a=act('local-admin','areas',null,{name:'A',building:'A'}),b=act('local-admin','areas',null,{name:'B',building:'B'});
  const user={id:'restricted',name:'Restringido',email:'test@example.invalid',role:'technician',active:true,scope:'areas',areaIds:[a.id],permissions:['inventory.read','tickets.work','tickets.create']};db.users.push(user);
  const e=act('local-admin','equipment',null,{name:'Privado',inventory:'PRIV',type:'Switch',areaId:b.id,location:'B'});
  assert.equal(visibleDatabase(db,user.id,'local').equipment.length,0);assert.equal(visibleDatabase(db,user.id,'local').equipmentOptions.length,0);
  assert.throws(()=>act(user.id,'equipment',e.id,{name:'Cambio'}),e=>e.status===403);
  assert.throws(()=>act(user.id,'tickets',null,{title:'Falla',description:'X',areaId:b.id,location:'B'}),e=>e.status===403);
  const ticket=act('local-requester','tickets',null,{title:'Falla',description:'X',areaId:a.id,location:'A'},'2026-09-22T10:00:00Z');
  act('local-admin','tickets',ticket.id,{action:'assign',assigneeId:user.id,priority:'Media',scheduledAt:'2026-09-22T10:10:00Z',estimatedMinutes:60});
  assert.throws(()=>act('local-admin','users',user.id,{active:false}),e=>e.status===422);
  act(user.id,'tickets',ticket.id,{action:'start'},'2026-09-22T10:10:00Z');
  act(user.id,'tickets',ticket.id,{action:'wait',reason:'Pieza'},'2026-09-22T10:20:00Z');
  act(user.id,'tickets',ticket.id,{action:'start'},'2026-09-22T11:00:00Z');
  const resolved=act(user.id,'tickets',ticket.id,{action:'resolve',diagnosis:'Cable',resolution:'Reemplazo'},'2026-09-22T11:20:00Z');
  assert.equal(resolved.actualMinutes,30);assert.equal(resolved.workLogs.length,2);
  assert.throws(()=>act(user.id,'users','local-admin',{role:'requester'}),e=>e.status===403);
});
test('el modo local no se habilita en producción',()=>{const original=process.env.NODE_ENV;process.env.NODE_ENV='production';assert.equal(storageMode(),'unconfigured');if(original===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=original;});

test('la vista local fija identidad en servidor y rechaza suplantación por cabecera',async()=>{
  const original=process.env.CAMPUS_TEST_IDENTITIES;
  delete process.env.CAMPUS_TEST_IDENTITIES;
  try {
    const fixed=await api('GET','snapshot',undefined,undefined,null);
    assert.equal(fixed.status,200);assert.equal(fixed.body.me.id,'local-admin');
    assert.equal((await api('GET','snapshot',undefined,undefined,'local-technician')).status,403);
  } finally {process.env.CAMPUS_TEST_IDENTITIES=original;}
});

test('API: invitaciones restringidas a administración y consulta pública sin datos privados', async()=>{
  const registration=await import('../app/api/registration/route.js');
  assert.equal((await api('POST','invitations',{},undefined,'local-requester')).status,403);
  assert.equal((await api('GET','invitations',undefined,undefined,'local-requester')).status,403);
  const created=await api('POST','invitations',{email:'invitado@example.com'});
  assert.equal(created.status,201);
  const token=created.body.data.token;
  const inspect=async body=>registration.POST(new Request('http://localhost:3000/api/registration',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}));
  const response=await inspect({action:'inspect',token});assert.equal(response.status,200);
  const data=await response.json();assert.equal(data.emailRestricted,true);assert.equal(data.email,undefined);
  assert.equal((await inspect({action:'redeem',token,name:'Persona',role:'admin'})).status,422);
  assert.equal((await inspect({action:'inspect',token:'invalid'})).status,404);
  const list=await api('GET','invitations');assert.ok(!JSON.stringify(list.body).includes(token));
  const id=list.body.data.find(i=>i.email==='invitado@example.com').id;
  assert.equal((await api('PATCH','invitations',{action:'cancel'},id,'local-requester')).status,403);
  assert.equal((await api('PATCH','invitations',{action:'cancel'},id)).status,200);
  assert.equal((await inspect({action:'inspect',token})).status,410);
});
