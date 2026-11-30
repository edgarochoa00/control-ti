import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDatabase, mutateDatabase, visibleDatabase } from '../lib/campus/domain.js';
import { defaults, has } from '../lib/campus/catalog.js';
import { createInvitation, listInvitations, inspectInvitation, redeemInvitation } from '../lib/campus/invitations.js';

const survey = {punctuality:'yes',problemSolved:'yes',attitude:'respectful',exceededTime:'no',communication:'clear',care:'yes'};
function fixture() {
  const db = emptyDatabase(true);
  const act = (uid,resource,id,input,now='2026-10-02T15:00:00Z') => mutateDatabase(db,uid,resource,id,input,now);
  const a=act('local-admin','areas',null,{name:'Área A',building:'A'}), b=act('local-admin','areas',null,{name:'Área B',building:'B'});
  const add=(id,role,areaIds=[a.id],permissions=defaults[role])=>act('local-admin','users',null,{uid:id,name:id,email:`${id}@example.com`,role,active:true,scope:'areas',areaIds,permissions});
  add('requester-a','requester');add('requester-b','requester',[b.id]);add('tech-a','technician');add('tech-b','technician',[b.id]);add('manager-a','manager');add('chief-a','chief');add('chief-b','chief',[b.id]);add('observer','requester',[a.id],[]);
  const equip=act('local-admin','equipment',null,{name:'Equipo A',inventory:'AUD-A',type:'Computadora',areaId:a.id,location:'Mesa A',cost:25000,supplier:'Proveedor privado',specs:{ip:'10.0.0.1'}});
  const report=(uid='requester-a',area=a)=>act(uid,'tickets',null,{title:'Falla de prueba',description:'No enciende',areaId:area.id,location:'Mesa',...(area.id===a.id?{equipmentId:equip.id}:{})});
  const assign=(t,uid='tech-a')=>act('manager-a','tickets',t.id,{action:'assign',category:'Hardware',priority:'Alta',assigneeId:uid,scheduledAt:'2026-10-02T15:00:00Z',estimatedMinutes:30});
  const resolved=(t,uid='tech-a')=>{assign(t,uid);act(uid,'tickets',t.id,{action:'start',presenceNote:'Confirmado por teléfono'});return act(uid,'tickets',t.id,{action:'resolve',diagnosis:'Fuente',resolution:'Se sustituyó'},'2026-10-02T15:20:00Z');};
  const answered=(t,uid='tech-a',answers=survey)=>{resolved(t,uid);act(t.requesterId,'tickets',t.id,{action:'release',comment:'Revisado'});return act(t.requesterId,'tickets',t.id,{action:'evaluate',survey:answers,comment:'Atención revisada'});};
  return {db,act,a,b,add,equip,report,assign,resolved,answered};
}
const rejects=(fn,status)=>assert.throws(fn,e=>e.status===status);

test('RA01 cambio de rol sin permisos explícitos elimina facultades heredadas',()=>{
  const {db,act}=fixture();
  const user=act('local-admin','users','manager-a',{role:'requester'});
  assert.deepEqual(user.permissions,defaults.requester);
  assert.equal(has(user,'tickets.manage'),false);
  assert.equal(db.events.at(-1).label,'Permisos actualizados');
});
test('RA02 cada perfil solo recibe las acciones de su rol: el técnico no reporta y la nota queda reservada al jefe',()=>{
  const {db,act,a,report}=fixture();
  rejects(()=>act('local-admin','users','tech-a',{permissions:['tickets.work','tickets.grade']}),422);
  rejects(()=>act('local-admin','users','tech-a',{permissions:['tickets.work','tickets.create']}),422);
  rejects(()=>act('local-admin','users','observer',{permissions:['tickets.manage']}),422);
  rejects(()=>act('local-admin','users','manager-a',{permissions:['tickets.manage','tickets.work']}),422);
  // Older records that stored a permission outside the role keep behaving like the role.
  db.users.find(u=>u.id==='tech-a').permissions.push('tickets.create','tickets.manage');
  const legacy=db.users.find(u=>u.id==='tech-a');
  assert.equal(has(legacy,'tickets.create'),false);assert.equal(has(legacy,'tickets.manage'),false);
  rejects(()=>act('tech-a','tickets',null,{title:'Falla',description:'X',areaId:a.id,location:'A'}),403);
  rejects(()=>act('tech-a','tickets',report().id,{action:'classify',category:'Hardware',priority:'Alta'}),404);
  const granted=act('local-admin','users','manager-a',{permissions:[...defaults.manager,'inventory.write']});
  assert.equal(has(granted,'inventory.write'),true);
  assert.equal(has({...granted,role:'chief',active:false,permissions:['tickets.grade']},'tickets.grade'),false);
  assert.equal(has({active:true,role:'admin',permissions:[]},'tickets.grade'),false);
  assert.equal(has({active:true,role:'admin',permissions:[]},'tickets.work'),false);
});
test('RA03 técnico con área retirada pierde acceso al historial ajeno',()=>{
  const {act,db,report,answered,b}=fixture();const t=report(),done=answered(t);
  act('chief-a','tickets',t.id,{action:'grade',evaluationId:done.evaluations[0].id,rating:4,comment:'Revisado'});
  act('local-admin','users','tech-a',{areaIds:[b.id]});
  const snapshot=visibleDatabase(db,'tech-a','local');
  assert.equal(snapshot.tickets.length,0);assert.equal(snapshot.equipment.length,0);
  assert.equal(snapshot.events.some(e=>e.recordId===t.id),false);
});
test('RA04 responsable original conserva su evaluación al cambiar de área',()=>{
  const {act,db,report,resolved,b}=fixture();const t=report();resolved(t);
  act('local-admin','users','requester-a',{areaIds:[b.id],permissions:[]});
  assert.equal(visibleDatabase(db,'requester-a','local').tickets[0].id,t.id);
  act('requester-a','tickets',t.id,{action:'release',comment:'Funciona'});
  assert.equal(act('requester-a','tickets',t.id,{action:'evaluate',survey,comment:'Correcto'}).status,'Pendiente de calificación');
});
test('RA05 cuenta sin permiso de reportar no recibe selector de inventario',()=>{
  const {db}=fixture();const snapshot=visibleDatabase(db,'observer','local');
  assert.equal(snapshot.equipmentOptions.length,0);assert.equal(snapshot.equipment.length,0);assert.equal(snapshot.tickets.length,0);
});
test('RA06 atender sin consultar inventario no expone costos ni historial de compras',()=>{
  const {db,act,report,assign,equip}=fixture();act('local-admin','users','tech-a',{permissions:['tickets.work']});const t=report();assign(t);
  const snapshot=visibleDatabase(db,'tech-a','local');
  assert.equal(snapshot.equipment.length,0);assert.equal(snapshot.events.some(e=>e.resource==='equipment'),false);
  assert.equal(snapshot.tickets[0].equipmentName,equip.name);
  assert.ok(!JSON.stringify(snapshot).includes('Proveedor privado'));
});
test('RA07 suspensión de un técnico después de entregar permite evaluación y calificación',()=>{
  const {act,db,report,resolved}=fixture();const t=report();resolved(t);
  act('local-admin','users','tech-a',{active:false});
  rejects(()=>visibleDatabase(db,'tech-a','local'),403);
  act('requester-a','tickets',t.id,{action:'release',comment:'Funciona'});
  const done=act('requester-a','tickets',t.id,{action:'evaluate',survey,comment:'Buen trabajo'});
  const graded=act('chief-a','tickets',t.id,{action:'grade',evaluationId:done.evaluations[0].id,rating:4,comment:'Encuesta revisada'});
  assert.equal(graded.status,'Cerrado');assert.equal(graded.evaluations[0].technicianId,'tech-a');
});
test('RA08 retirar un acceso con trabajo operativo exige reasignar primero',()=>{
  const {act,report,assign,b}=fixture();const t=report();assign(t);
  rejects(()=>act('local-admin','users','tech-a',{active:false}),422);
  rejects(()=>act('local-admin','users','tech-a',{permissions:['inventory.read']}),422);
  rejects(()=>act('local-admin','users','tech-a',{areaIds:[b.id]}),422);
});
test('RA09 el jefe no atiende trabajos y una participación registrada antes le impide calificar esa visita',()=>{
  const {db,act,add,report,assign,answered}=fixture();add('chief-2','chief');
  rejects(()=>act('local-admin','users','chief-a',{permissions:[...defaults.chief,'tickets.work']}),422);
  rejects(()=>assign(report(),'chief-a'),422);
  // Records from before the role rules may list the chief among the participants.
  const t=report();const done=answered(t);db.tickets.find(item=>item.id===t.id).evaluations[0].contributorIds=['chief-a','tech-a'];
  const grade={action:'grade',evaluationId:done.evaluations[0].id,rating:4,comment:'Revisión independiente'};
  rejects(()=>act('chief-a','tickets',t.id,grade),403);
  assert.equal(act('chief-2','tickets',t.id,grade).status,'Cerrado');
  rejects(()=>assign(report(),'requester-a'),422);
});
test('RA10 jefe que reportó fuera de su alcance no puede usar su rol para calificar',()=>{
  const {db,act,report,answered,b}=fixture();const t=report('chief-a');const done=answered(t);
  act('local-admin','users','chief-a',{areaIds:[b.id]});
  assert.equal(visibleDatabase(db,'chief-a','local').tickets[0].id,t.id);
  rejects(()=>act('chief-a','tickets',t.id,{action:'grade',evaluationId:done.evaluations[0].id,rating:5,comment:'Bien'}),403);
});
test('RA11 solicitantes distintos no consultan ni validan reportes ajenos',()=>{
  const {db,act,report,resolved}=fixture();const t=report();resolved(t);
  assert.equal(visibleDatabase(db,'requester-b','local').tickets.length,0);
  rejects(()=>act('requester-b','tickets',t.id,{action:'release',comment:'Funciona'}),404);
});
test('RA12 encargado solo clasifica y asigna dentro de su área',()=>{
  const {db,act,report,b}=fixture();const t=report('requester-b',b);
  assert.equal(visibleDatabase(db,'manager-a','local').tickets.length,0);
  rejects(()=>act('manager-a','tickets',t.id,{action:'classify',category:'Hardware',priority:'Alta'}),404);
});
test('RA13 no basta tener tickets work para atender un reporte no asignado',()=>{
  const {act,add,report,assign}=fixture();add('tech-2','technician');const t=report();assign(t);
  rejects(()=>act('tech-2','tickets',t.id,{action:'start',presenceNote:'Confirmado por teléfono'}),404);
  rejects(()=>act('manager-a','tickets',t.id,{action:'start',presenceNote:'Confirmado por teléfono'}),403);
});
test('RA14 administrador no sustituye al reportante ni al jefe al concluir',()=>{
  const {act,report,resolved}=fixture();const t=report();resolved(t);
  rejects(()=>act('local-admin','tickets',t.id,{action:'release',comment:'Listo'}),403);
  rejects(()=>act('local-admin','tickets',t.id,{action:'evaluate',survey,comment:'Listo'}),403);
  act('requester-a','tickets',t.id,{action:'release',comment:'Funciona'});const done=act('requester-a','tickets',t.id,{action:'evaluate',survey,comment:'Todo bien'});
  rejects(()=>act('local-admin','tickets',t.id,{action:'grade',evaluationId:done.evaluations[0].id,rating:5,comment:'Listo'}),403);
});
test('RA15 jefe sin permiso de calificar y jefe de otra área no califican',()=>{
  const {act,report,answered}=fixture();const t=report(),done=answered(t);const grade={action:'grade',evaluationId:done.evaluations[0].id,rating:5,comment:'Listo'};
  act('local-admin','users','chief-a',{permissions:['tickets.manage']});rejects(()=>act('chief-a','tickets',t.id,grade),403);rejects(()=>act('chief-b','tickets',t.id,grade),404);
});
test('RA16 encuesta negativa mantiene reapertura al calificar una visita anterior',()=>{
  const {act,report,answered,assign}=fixture();const t=report(),done=answered(t,'tech-a',{...survey,problemSolved:'no'});
  assert.equal(done.status,'Reabierto');assign(t);
  const graded=act('chief-a','tickets',t.id,{action:'grade',evaluationId:done.evaluations[0].id,rating:2,comment:'Falla persistente'});
  assert.equal(graded.status,'Asignado');assert.equal(graded.closedAt,null);
});
test('RA17 encuesta y nota rechazan suplantación de autor y campos ajenos',()=>{
  const {act,report,resolved}=fixture();const t=report();resolved(t);act('requester-a','tickets',t.id,{action:'release',comment:'Listo'});
  rejects(()=>act('requester-a','tickets',t.id,{action:'evaluate',survey,comment:'Bien',rating:5}),422);
  const done=act('requester-a','tickets',t.id,{action:'evaluate',survey,comment:'Bien'});
  rejects(()=>act('chief-a','tickets',t.id,{action:'grade',evaluationId:done.evaluations[0].id,rating:4,comment:'Revisado',gradedBy:'local-admin'}),422);
  assert.equal(done.evaluations[0].rating,null);
});
test('RA18 repetición de calificación y encuesta no reescribe lo guardado',()=>{
  const {db,act,report,answered}=fixture();const t=report(),done=answered(t);const grade={action:'grade',evaluationId:done.evaluations[0].id,rating:4,comment:'Revisado'};
  act('chief-a','tickets',t.id,grade);const before=structuredClone(db);
  rejects(()=>act('chief-a','tickets',t.id,{...grade,rating:1}),409);
  rejects(()=>act('requester-a','tickets',t.id,{action:'evaluate',survey,comment:'Otro comentario'}),409);
  assert.deepEqual(db,before);
});
test('RA19 inventario exige permiso y alcance tanto en origen como destino',()=>{
  const {db,act,a,b,equip}=fixture();rejects(()=>act('local-admin','users','observer',{permissions:['inventory.write']}),422);
  act('local-admin','users','tech-a',{permissions:[...defaults.technician,'inventory.write']});
  rejects(()=>act('tech-a','equipment',equip.id,{areaId:b.id}),403);
  const other=act('local-admin','equipment',null,{name:'Equipo B',inventory:'AUD-B',type:'Laptop',areaId:b.id,location:'B'});
  rejects(()=>act('tech-a','equipment',other.id,{areaId:a.id}),403);
  assert.equal(visibleDatabase(db,'tech-a','local').equipment.length,1);
  // Without inventory editing, the technical record is shared but cost and supplier are not.
  act('local-admin','users','tech-a',{permissions:defaults.technician});
  const record=visibleDatabase(db,'tech-a','local').equipment[0];
  assert.equal(record.cost,undefined);assert.equal(record.supplier,undefined);assert.equal(record.specs.ip,'10.0.0.1');
});
test('RA20 solo administración administra áreas',()=>{
  const {act}=fixture();
  rejects(()=>act('local-admin','users','manager-a',{permissions:[...defaults.manager,'areas.write']}),422);
  rejects(()=>act('manager-a','areas',null,{name:'C',building:'C'}),403);
  assert.equal(act('local-admin','areas',null,{name:'C',building:'C'}).name,'C');
});
test('RA21 administración no puede modificar su propio acceso',()=>{
  const {act,db}=fixture();rejects(()=>act('local-admin','users','local-admin',{active:false}),403);assert.equal(db.users[0].active,true);
});
test('RA22 usuarios no administradores no gestionan accesos ni catálogo ni SLA',()=>{
  const {act}=fixture();for(const uid of ['requester-a','tech-a','manager-a','chief-a']){
    rejects(()=>act(uid,'users','observer',{role:'admin'}),403);
    rejects(()=>act(uid,'services','power-supply',{durationMinutes:10}),403);
    rejects(()=>act(uid,'settings','support',{secondPeriodStart:7}),403);
  }
});
test('RA23 notificaciones son privadas y el directorio del solicitante es mínimo',()=>{
  const {act,db,report,assign}=fixture();const t=report();assign(t);const snapshot=visibleDatabase(db,'requester-a','local');
  // The requester only learns who attends the report, without email or permissions.
  assert.deepEqual(snapshot.users.map(u=>u.id),['requester-a','tech-a']);assert.ok(snapshot.users.every(u=>u.email===undefined));
  assert.equal(snapshot.users.find(u=>u.id==='tech-a').permissions,undefined);
  assert.ok(snapshot.notifications.every(n=>n.userId==='requester-a'));
  const n=db.notifications.find(n=>n.userId==='tech-a');rejects(()=>act('requester-a','notifications',n.id,{read:true}),404);
});
test('RA24 invitación no concede rol elevado y deja de valer si su emisor pierde acceso',()=>{
  const {db,act}=fixture();rejects(()=>createInvitation(db,'chief-a',{}),403);rejects(()=>listInvitations(db,'requester-a'),403);
  const invitation=createInvitation(db,'local-admin',{email:'new@example.com'});
  redeemInvitation(db,invitation.token,{uid:'new',email:'new@example.com',emailVerified:true},'Nueva persona');
  assert.equal(db.users.at(-1).role,'requester');assert.deepEqual(db.users.at(-1).permissions,['tickets.create']);
  const next=createInvitation(db,'local-admin',{});db.users[0].active=false;rejects(()=>inspectInvitation(db,next.token),410);
});
test('RA25 asignación se valida contra disponibilidad global aunque el encargado solo vea su área',()=>{
  const {db,act,a,b,add,report}=fixture();add('shared','technician',[a.id,b.id]);const outside=report('requester-b',b);
  const input={action:'assign',category:'Hardware',priority:'Alta',assigneeId:'shared',scheduledAt:'2026-10-02T15:00:00Z',estimatedMinutes:60};
  act('local-admin','tickets',outside.id,input);assert.equal(visibleDatabase(db,'manager-a','local').tickets.length,0);
  rejects(()=>act('manager-a','tickets',report().id,input),422);
});

test('RA26 encuesta no reemplaza una calificación histórica ya aceptada',()=>{
  const {db,act,report,resolved}=fixture();const t=report();resolved(t);const row=db.tickets.find(r=>r.id===t.id);
  row.status='Cerrado';row.closedAt='2026-10-02T16:00:00Z';row.evaluations=[{id:'legacy',accepted:true,rating:4,resolutionVersion:row.resolutionVersion,createdAt:row.closedAt}];
  const before=structuredClone(db);
  rejects(()=>act('requester-a','tickets',t.id,{action:'evaluate',survey:{...survey,problemSolved:'no'},comment:'Nuevo intento'}),409);
  assert.deepEqual(db,before);
});
test('RA27 participación de una visita no impide calificar una visita posterior independiente',()=>{
  const {db,act,add,report,assign}=fixture();add('tech-2','technician');const t=report();assign(t);
  act('tech-a','tickets',t.id,{action:'start',presenceNote:'Confirmado por teléfono'});act('tech-a','tickets',t.id,{action:'resolve',diagnosis:'Fuente',resolution:'Revisión'},'2026-10-02T15:10:00Z');
  act('requester-a','tickets',t.id,{action:'release',comment:'Revisado'});const first=act('requester-a','tickets',t.id,{action:'evaluate',survey:{...survey,problemSolved:'no'},comment:'Continúa fallando'});
  // A record from before the role rules lists the chief as a participant of the first visit.
  db.tickets.find(item=>item.id===t.id).evaluations[0].contributorIds=['tech-a','chief-a'];
  assign(t,'tech-2');act('tech-2','tickets',t.id,{action:'start',presenceNote:'Confirmado por teléfono'},'2026-10-02T16:00:00Z');act('tech-2','tickets',t.id,{action:'resolve',diagnosis:'Conector',resolution:'Se ajustó'},'2026-10-02T16:10:00Z');
  act('requester-a','tickets',t.id,{action:'release',comment:'Listo'});const second=act('requester-a','tickets',t.id,{action:'evaluate',survey,comment:'Ahora funciona'});
  assert.deepEqual(second.evaluations[1].contributorIds,['tech-2']);
  assert.equal(act('chief-a','tickets',t.id,{action:'grade',evaluationId:second.evaluations[1].id,rating:4,comment:'Segunda visita independiente'}).status,'Cerrado');
  rejects(()=>act('chief-a','tickets',t.id,{action:'grade',evaluationId:first.evaluations[0].id,rating:1,comment:'Visita propia'}),403);
});
test('RA28 una encuesta anterior sin lista de participantes usa las bitácoras para bloquear autocalificación',()=>{
  const {db,act,report,answered}=fixture();const t=report(),done=answered(t);const row=db.tickets.find(r=>r.id===t.id);
  delete row.evaluations[0].contributorIds;row.workLogs.unshift({technicianId:'chief-a',startedAt:'2026-10-02T15:00:00Z',endedAt:row.evaluations[0].createdAt,minutes:1});
  rejects(()=>act('chief-a','tickets',t.id,{action:'grade',evaluationId:done.evaluations[0].id,rating:4,comment:'Revisado'}),403);
});
test('RA29 devolución tras suspensión conserva historia y permite asignar a otro técnico',()=>{
  const {db,act,report,resolved,add}=fixture();add('tech-2','technician');const t=report();resolved(t);act('local-admin','users','tech-a',{active:false});
  const returned=act('requester-a','tickets',t.id,{action:'reject',comment:'Sigue fallando'});assert.equal(returned.status,'Reabierto');
  const assigned=act('manager-a','tickets',t.id,{action:'assign',category:'Hardware',priority:'Alta',assigneeId:'tech-2',scheduledAt:'2026-10-02T16:00:00Z',estimatedMinutes:30});
  assert.equal(assigned.assigneeId,'tech-2');assert.equal(assigned.workLogs[0].technicianId,'tech-a');
  rejects(()=>visibleDatabase(db,'tech-a','local'),403);
});
test('RA30 jefe de taller tiene acceso de lectura a inventario y almacén como encargado de inventario, pero no puede agregar ni editar',()=>{
  const {db,act,a,add,equip}=fixture();
  add('warehouse-a','warehouse',[a.id]);
  const comp=act('warehouse-a','components',null,{name:'Disco SSD NVMe 1TB',category:'Hardware',areaId:a.id,location:'Estante C1',cost:1800,supplier:'Mayorista TI'});
  // El jefe de taller ve tanto equipos como componentes de almacén en su área (sin costos ni proveedor).
  const chiefView=visibleDatabase(db,'chief-a','local');
  assert.equal(chiefView.equipment.length,1);
  assert.equal(chiefView.equipment[0].id,equip.id);
  assert.equal(chiefView.equipment[0].cost,undefined);
  assert.equal(chiefView.components.length,1);
  assert.equal(chiefView.components[0].id,comp.id);
  assert.equal(chiefView.components[0].cost,undefined);
  assert.equal(chiefView.components[0].supplier,undefined);
  // El jefe de taller no puede agregar ni editar equipos ni componentes, ni recibir esos permisos.
  rejects(()=>act('local-admin','users','chief-a',{permissions:[...defaults.chief,'inventory.write']}),422);
  rejects(()=>act('local-admin','users','chief-a',{permissions:[...defaults.chief,'components.write']}),422);
  db.users.find(u=>u.id==='chief-a').permissions.push('inventory.write','components.write');
  assert.equal(has(db.users.find(u=>u.id==='chief-a'),'inventory.write'),false);
  assert.equal(has(db.users.find(u=>u.id==='chief-a'),'components.write'),false);
  rejects(()=>act('chief-a','equipment',null,{name:'Nuevo equipo',inventory:'CH-01',type:'Laptop',areaId:a.id,location:'Mesa 1'}),403);
  rejects(()=>act('chief-a','equipment',equip.id,{name:'Editado por jefe'}),403);
  rejects(()=>act('chief-a','components',null,{name:'Componente por jefe',category:'Hardware',areaId:a.id}),403);
  rejects(()=>act('chief-a','components',comp.id,{name:'Componente editado por jefe'}),403);
});
