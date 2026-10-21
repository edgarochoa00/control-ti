import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDatabase, mutateDatabase, visibleDatabase } from '../lib/campus/domain.js';
import { equipmentLog } from '../lib/campus/configuration.js';
import { computeIncidentReports } from '../lib/campus/reporting.js';
import { defaults } from '../lib/campus/catalog.js';
import { isCoordinationCurrent } from '../lib/campus/coordination.js';

const now = '2026-10-06T15:00:00Z';
const survey = { punctuality:'yes', problemSolved:'yes', attitude:'respectful', exceededTime:'no', communication:'clear', care:'yes' };
function setup() {
  const db = emptyDatabase(true);
  const act = (uid, resource, id, input, time = now) => mutateDatabase(db, uid, resource, id, input, time);
  const a = act('local-admin', 'areas', null, { name:'Departamento A', building:'Edificio A' });
  const b = act('local-admin', 'areas', null, { name:'Departamento B', building:'Edificio B' });
  const location = act('local-admin', 'locations', null, { name:'Laboratorio 1', areaId:a.id, building:'A', floor:'1' });
  const equipment = act('local-admin', 'equipment', null, { name:'CI de prueba', inventory:'CI-1', type:'Computadora', areaId:a.id, locationId:location.id, responsibleId:'local-requester', specs:{cpu:'CPU de prueba',ram:'16 GB'} });
  const person = (id, role, extra = {}) => db.users.push({ id, name:id, email:`${id}@example.invalid`, active:true, scope:'areas', areaIds:[a.id], role, permissions:[...defaults[role]], ...extra });
  person('responsible','requester',{permissions:[]}); person('reporter','requester'); person('chief','chief'); person('manager','manager');
  person('outside','technician',{areaIds:[b.id]});
  return {db,act,a,b,location,equipment,person};
}

test('software del CI conserva versiones, configuración e historial al editar y valida su contenido', () => {
  const {db,act,equipment} = setup();
  // Older records have no software fields and must remain editable.
  delete equipment.software; delete equipment.softwareNotes;
  assert.equal(act('local-admin','equipment',equipment.id,{notes:'Ficha anterior'}).software,'');
  const software = 'Microsoft Office 2024\nAutoCAD 2026', softwareNotes = 'Plantillas del laboratorio\nComplemento de diseño instalado';
  act('local-admin','equipment',equipment.id,{software,softwareNotes});
  const saved = act('local-admin','equipment',equipment.id,{specs:{ram:'32 GB'}});
  assert.equal(saved.software,software); assert.equal(saved.softwareNotes,softwareNotes);
  const snapshot = visibleDatabase(db,'local-technician','local');
  assert.equal(snapshot.equipment.find(item=>item.id===equipment.id).software,software);
  assert.ok(equipmentLog(snapshot,equipment.id).some(event=>event.detail.includes('AutoCAD 2026')&&event.detail.includes('Plantillas del laboratorio')));
  for (const key of ['software','softwareNotes']) {
    assert.throws(()=>act('local-admin','equipment',equipment.id,{[key]:['Programa']}),/texto válido/);
    assert.throws(()=>act('local-admin','equipment',equipment.id,{[key]:'a'.repeat(4001)}),/máximo 4000/);
  }
  assert.throws(()=>act('local-technician','equipment',equipment.id,{software:'Cambio sin permiso'}),error=>error.status===403);
  assert.equal(act('local-admin','equipment',equipment.id,{type:'Otro'}).software,software);
  const cleared = act('local-admin','equipment',equipment.id,{software:'',softwareNotes:''});
  assert.equal(cleared.software,''); assert.equal(cleared.softwareNotes,'');
});

test('catálogo de ubicaciones valida permisos, área, duplicados y persiste vínculo de CI', () => {
  const {db,act,a,b,location,equipment} = setup();
  assert.equal(equipment.location, 'Laboratorio 1'); assert.equal(equipment.building,'A'); assert.equal(equipment.responsible,'Solicitante de prueba');
  for (const uid of ['local-requester','local-technician','manager','chief']) assert.throws(()=>act(uid,'locations',null,{name:'Nueva',areaId:a.id}), error=>error.status===403);
  assert.throws(()=>act('local-admin','locations',null,{name:' laboratorio 1 ',areaId:a.id,building:'a',floor:'1'}), /Ya existe/);
  assert.throws(()=>act('local-admin','locations',null,{name:'Nueva',areaId:'missing'}), /área existente/);
  const foreign=act('local-admin','locations',null,{name:'Sala B',areaId:b.id});
  assert.throws(()=>act('local-admin','equipment',equipment.id,{locationId:foreign.id}), /ubicación activa del área/);
  assert.throws(()=>act('local-admin','locations',location.id,{areaId:b.id}), /vinculada a equipos/);
  assert.equal(visibleDatabase(db,'outside','local').locations.length,1);
  assert.equal(visibleDatabase(db,'local-requester','local').locations.length,0);
});

test('actualizar o archivar ubicación conserva CI e historial y excluye nuevas vinculaciones', () => {
  const {db,act,location,equipment,a} = setup();
  act('local-admin','locations',location.id,{name:'Laboratorio renovado',floor:'2',active:false});
  const current=db.equipment.find(item=>item.id===equipment.id);
  assert.equal(current.location,'Laboratorio renovado'); assert.equal(current.floor,'2');
  assert.ok(db.events.some(event=>event.resource==='equipment'&&event.recordId===equipment.id&&event.label==='Ubicación del CI actualizada'));
  assert.throws(()=>act('local-admin','equipment',null,{name:'Nuevo CI',inventory:'NEW',type:'Laptop',areaId:a.id,locationId:location.id,responsibleId:'responsible'}), /ubicación activa/);
  assert.throws(()=>act('local-admin','equipment',null,{name:'Nuevo CI',inventory:'NEW',type:'Laptop',areaId:a.id,location:'Laboratorio renovado',building:'A',floor:'2',responsibleId:'responsible'}), /ubicación activa/);
  assert.equal(act('local-admin','equipment',equipment.id,{notes:'Se conserva el vínculo histórico'}).locationId,location.id);
});

test('responsables reutilizan cuentas, validan acceso al área y no conceden lectura por coincidencia de nombre', () => {
  const {db,act,equipment} = setup();
  assert.throws(()=>act('local-admin','equipment',equipment.id,{responsibleId:'outside'}), /acceso al área/);
  assert.throws(()=>act('local-admin','equipment',equipment.id,{responsibleId:'missing'}), /cuenta activa/);
  act('local-admin','users','responsible',{active:false});
  assert.throws(()=>act('local-admin','equipment',equipment.id,{responsibleId:'responsible'}), /cuenta activa/);
  const snapshot=visibleDatabase(db,'local-admin','local');
  assert.ok(snapshot.responsibles.some(person=>person.id==='local-requester'&&person.equipmentIds.includes(equipment.id)));
  assert.ok(!snapshot.responsibleOptions.some(person=>person.id==='responsible'));
  assert.ok(snapshot.technicians.some(person=>person.id==='local-technician'));
  assert.ok(!snapshot.technicians.some(person=>['responsible','local-admin','local-requester'].includes(person.id)));
  for (const person of visibleDatabase(db,'manager','local').responsibles) assert.equal('email' in person,false);
});

test('migración de ubicación antigua es estable, conserva texto de responsable y no duplica catálogos', () => {
  const {db,act,a} = setup();
  const old=act('local-admin','equipment',null,{name:'CI anterior',inventory:'OLD',type:'Router',areaId:a.id,location:'Sala anterior',building:'A',responsible:'responsible',specs:{ip:'192.0.2.1'}});
  delete db.locations; delete old.locationId;
  const first=visibleDatabase(db,'local-admin','local');
  const previous=first.equipment.find(item=>item.id===old.id), id=previous.locationId;
  assert.ok(id); assert.equal(previous.responsible,'responsible'); assert.equal(previous.responsibleId,'');
  const count=first.locations.length;
  assert.equal(visibleDatabase(db,'local-admin','local').locations.length,count);
  assert.equal(visibleDatabase(db,'local-admin','local').equipment.find(item=>item.id===old.id).locationId,id);
  assert.equal(previous.specs.ip,'192.0.2.1');
});

test('bitácora CI reúne atención, servicio, liberación y nota; no expone incidencias ajenas al técnico', () => {
  const {db,act,a,equipment} = setup();
  const ticket=act('reporter','tickets',null,{title:'No enciende',description:'Falla de alimentación',areaId:a.id,equipmentId:equipment.id});
  const other=act('local-requester','tickets',null,{title:'Incidencia ajena',description:'Privada',areaId:a.id,equipmentId:equipment.id});
  act('local-admin','tickets',ticket.id,{action:'assign',assigneeId:'local-technician',category:'Hardware',priority:'Alta',scheduledAt:'2026-10-06T16:00:00Z',estimatedMinutes:60,serviceId:'power-supply'});
  act('local-technician','tickets',ticket.id,{action:'start',presenceNote:'Confirmado por teléfono'},'2026-10-06T16:00:00Z');
  act('local-technician','tickets',ticket.id,{action:'resolve',diagnosis:'Fuente dañada',resolution:'Se cambió la fuente'},'2026-10-06T16:20:00Z');
  act('reporter','tickets',ticket.id,{action:'release',comment:'Funciona'},'2026-10-06T16:25:00Z');
  const evaluated=act('reporter','tickets',ticket.id,{action:'evaluate',survey,comment:'Buena atención'},'2026-10-06T16:30:00Z');
  act('chief','tickets',ticket.id,{action:'grade',evaluationId:evaluated.evaluations[0].id,rating:5,comment:'Encuesta y evidencia revisadas'},'2026-10-06T16:40:00Z');
  const log=equipmentLog(visibleDatabase(db,'local-technician','local'),equipment.id);
  for(const label of ['Fuente dañada','Cambio de fuente de poder','Intervención registrada','Incidencia liberada','Calificación del jefe']) assert.ok(log.some(entry=>`${entry.label} ${entry.detail}`.includes(label)),label);
  assert.ok(!log.some(entry=>entry.recordId===other.id||entry.detail==='Privada'));
  const adminLog=equipmentLog(visibleDatabase(db,'local-admin','local'),equipment.id);
  assert.ok(adminLog.some(entry=>entry.recordId===other.id));
  const report=computeIncidentReports(visibleDatabase(db,'chief','local'),{days:'all',mode:'activity',now:'2026-10-06T17:00:00Z'});
  for(const stage of ['assigned','processing','completed','released','graded']) assert.equal(report.technicians.find(person=>person.id==='local-technician').counts[stage],1);
});

test('responsable sin permisos ve solo incidencias de su CI y conversa sin poder confirmar, validar, calificar o asignar', () => {
  const {db,act,a,equipment} = setup();
  act('local-admin','equipment',equipment.id,{responsibleId:'responsible'});
  const ticket=act('reporter','tickets',null,{title:'Revisión CI',description:'No responde',areaId:a.id,equipmentId:equipment.id});
  const unrelated=act('reporter','tickets',null,{title:'Otro reporte',description:'Sin CI',areaId:a.id,location:'Otra mesa'});
  act('local-admin','tickets',ticket.id,{action:'assign',assigneeId:'local-technician',category:'Hardware',priority:'Media',scheduledAt:'2026-10-06T16:00:00Z',estimatedMinutes:60});
  const proposed=act('local-technician','tickets',ticket.id,{action:'propose-time',scheduledAt:'2026-10-06T17:00:00Z',message:'¿Puedes recibirnos a esta hora?'});
  act('local-technician','tickets',ticket.id,{action:'contact',message:'Llevaré una fuente de repuesto.'});
  const snapshot=visibleDatabase(db,'responsible','local');
  assert.deepEqual(snapshot.tickets.map(item=>item.id),[ticket.id]); assert.equal(snapshot.equipment.length,0);
  assert.ok(snapshot.equipmentOptions.some(item=>item.id===equipment.id&&item.responsibleId==='responsible'));
  assert.equal(isCoordinationCurrent(snapshot,snapshot.tickets[0]),true);
  assert.ok(snapshot.users.some(person=>person.id==='local-technician'));
  assert.ok(snapshot.users.some(person=>person.id==='reporter'));
  assert.ok(!snapshot.users.some(person=>person.id==='outside'));
  assert.ok(snapshot.notifications.some(item=>item.kind==='conversation')); assert.equal(snapshot.assignmentTurns.length,0);
  assert.ok(!snapshot.notifications.some(item=>/visita/i.test(item.title)));
  assert.equal(snapshot.users.some(person=>'email' in person),false);
  assert.throws(()=>act('responsible','tickets',unrelated.id,{action:'contact',message:'Acceso ajeno'}),error=>error.status===404);
  act('responsible','tickets',ticket.id,{action:'contact',message:'Dejo la oficina abierta.'});
  for(const action of ['release','evaluate','grade','assign','start']) assert.throws(()=>act('responsible','tickets',ticket.id,{action,...(action==='release'?{comment:'Funciona'}:{})}),error=>[403,422].includes(error.status));
  assert.throws(()=>act('responsible','tickets',ticket.id,{action:'respond-time',proposalId:proposed.coordination.proposalId,accepted:true}),error=>error.status===403);
  assert.equal(act('reporter','tickets',ticket.id,{action:'respond-time',proposalId:proposed.coordination.proposalId,accepted:true}).scheduledAt,'2026-10-06T17:00:00.000Z');
});

test('reasignación invalida propuestas anteriores y cambiar el responsable retira su acceso sin anular la visita acordada', () => {
  const {db,act,a,equipment} = setup();
  act('local-admin','equipment',equipment.id,{responsibleId:'responsible'});
  const ticket=act('reporter','tickets',null,{title:'CI',description:'Prueba',areaId:a.id,equipmentId:equipment.id});
  const assign={action:'assign',category:'Hardware',priority:'Media',assigneeId:'local-technician',scheduledAt:'2026-10-06T16:00:00Z',estimatedMinutes:60};
  act('local-admin','tickets',ticket.id,assign);
  const propose=()=>act('local-technician','tickets',ticket.id,{action:'propose-time',scheduledAt:'2026-10-06T17:00:00Z',message:'Propuesta'});
  const previous=propose().coordination.proposalId;
  act('local-admin','tickets',ticket.id,assign);
  assert.throws(()=>act('reporter','tickets',ticket.id,{action:'respond-time',proposalId:previous,accepted:true}),error=>error.status===409);
  propose();
  act('local-admin','equipment',equipment.id,{responsibleId:'local-requester'});
  assert.equal(visibleDatabase(db,'responsible','local').tickets.length,0);
  const record=db.tickets.find(item=>item.id===ticket.id);
  assert.equal(record.coordination.status,'Propuesta');assert.equal(isCoordinationCurrent(db,record),true);
  assert.ok(visibleDatabase(db,'local-requester','local').notifications.some(item=>item.title==='Eres responsable del equipo de esta solicitud'));
});

test('rotación automática alterna técnicos tras terminar trabajos y registra opciones manuales', () => {
  const {db,act,a,person} = setup();
  person('segunda','technician',{name:'Z Técnico'});
  const make=title=>act('reporter','tickets',null,{title,description:'Prueba de rotación',areaId:a.id,location:'A'});
  const assign=(ticket,at,assigneeId='auto')=>act('local-admin','tickets',ticket.id,{action:'assign',category:'Hardware',priority:'Media',assigneeId,scheduledAt:'2026-10-06T18:00:00Z',estimatedMinutes:60},at);
  const first=assign(make('Primera'),'2026-10-06T15:00:00Z');
  act('local-admin','tickets',first.id,{action:'cancel',reason:'Fin de prueba'},'2026-10-06T15:01:00Z');
  const second=assign(make('Segunda'),'2026-10-06T15:02:00Z');
  act('local-admin','tickets',second.id,{action:'cancel',reason:'Fin de prueba'},'2026-10-06T15:03:00Z');
  const third=assign(make('Tercera'),'2026-10-06T15:04:00Z');
  assert.equal(first.assigneeId,'local-technician'); assert.equal(second.assigneeId,'segunda'); assert.equal(third.assigneeId,'local-technician');
  assert.equal(second.assignmentHistory[0].automatic,true); assert.equal(second.assignmentHistory[0].candidateOrder[0].technicianId,'segunda');
  const fourth=assign(make('Manual'),'2026-10-06T15:05:00Z','segunda');
  assert.equal(fourth.assignmentHistory[0].automatic,false);
  assert.equal(fourth.assignmentHistory[0].assignedBy,'local-admin');
});
