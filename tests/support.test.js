import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDatabase, mutateDatabase, visibleDatabase } from '../lib/campus/domain.js';
import { slaStatus, supportSettings } from '../lib/campus/support.js';
import { computeAnalytics } from '../lib/campus/analytics.js';
import { computeIncidentReports } from '../lib/campus/reporting.js';

const survey={punctuality:'yes',problemSolved:'yes',attitude:'respectful',exceededTime:'no',communication:'clear',care:'yes'};
function setup() {
  const db = emptyDatabase(true);
  const act = (uid, resource, id, input, now = '2026-10-02T15:00:00Z') => mutateDatabase(db, uid, resource, id, input, now);
  act('local-admin','users',null,{uid:'local-chief',email:'chief@example.com',name:'Jefe de taller',role:'chief',active:true,scope:'all'});
  const area = act('local-admin', 'areas', null, { name: 'Taller', building: 'A' });
  const report = (now = '2026-10-02T15:00:00Z') => act('local-requester', 'tickets', null, { title: 'No enciende', description: 'No responde al encendido', areaId: area.id, location: 'Mesa 1' }, now);
  const assign = (ticket, extra = {}, now) => act('local-admin', 'tickets', ticket.id, { action: 'assign', category: 'Hardware', priority: 'Alta', assigneeId: 'local-technician', scheduledAt: '2026-10-02T15:00:00Z', estimatedMinutes: 60, serviceId: 'power-supply', ...extra }, now);
  return { db, act, area, report, assign };
}

test('folios únicos por periodo, julio cubierto y zona local en cambios de año', () => {
  const { db, report, act } = setup();
  const first = report('2026-06-30T18:00:00Z'), second = report('2026-06-30T19:00:00Z'), july = report('2026-07-01T18:00:00Z'), august = report('2026-08-01T18:00:00Z');
  assert.equal(first.code, 'SOL-2026-S1-0001'); assert.equal(second.code, 'SOL-2026-S1-0002');
  assert.equal(july.code, 'SOL-2026-IP07-0001'); assert.equal(august.code, 'SOL-2026-S2-0001');
  assert.equal(report('2027-01-01T05:00:00Z').periodId, '2026-S2');
  assert.equal(report('2027-01-01T08:00:00Z').periodId, '2027-S1');
  const ids = db.tickets.map(t => t.id); assert.equal(new Set(ids).size, ids.length);
  act('local-admin', 'settings', 'support', { secondPeriodStart: 7 });
  assert.equal(report('2027-07-01T18:00:00Z').periodId, '2027-S2');
  assert.equal(db.tickets.find(t => t.id === july.id).code, july.code);
});

test('SLA distingue primera respuesta, tiempo de trabajo, pausas y reapertura sin reiniciar plazos', () => {
  const { db, act, report, assign } = setup();
  const settings = supportSettings(db), policies = structuredClone(settings.sla); policies.Alta.resolutionMinutes = 120;
  act('local-admin', 'settings', 'support', { sla: policies });
  const ticket = report();
  assign(ticket, {}, '2026-10-02T15:20:00Z');
  let current = act('local-technician', 'tickets', ticket.id, { action: 'start', presenceNote: 'Confirmado por teléfono' }, '2026-10-02T15:30:00Z');
  current = act('local-technician', 'tickets', ticket.id, { action: 'wait', reason: 'Falta repuesto' }, '2026-10-02T15:45:00Z');
  assert.equal(slaStatus(current, '2026-10-02T18:00:00Z').label, 'En pausa');
  current = act('local-technician', 'tickets', ticket.id, { action: 'start', presenceNote: 'Confirmado por teléfono' }, '2026-10-02T18:00:00Z');
  current = act('local-technician', 'tickets', ticket.id, { action: 'resolve', diagnosis: 'Fuente', resolution: 'Se sustituyó' }, '2026-10-02T18:30:00Z');
  assert.equal(current.actualMinutes, 45); assert.equal(current.slaPausedMinutes, 135);
  const sla = slaStatus(current, '2026-10-03T18:00:00Z');
  assert.equal(sla.response.elapsedMinutes, 20); assert.equal(sla.resolution.elapsedMinutes, 75); assert.equal(sla.label, 'Cumplido');
  act('local-admin', 'settings', 'support', { sla: { ...policies, Alta: { ...policies.Alta, responseMinutes: 10 } } });
  assert.equal(db.tickets.find(t => t.id === ticket.id).slaPolicy.responseMinutes, 30);
  current = act('local-requester', 'tickets', ticket.id, { action: 'reject', comment: 'Sigue fallando' }, '2026-10-02T19:30:00Z');
  assert.equal(current.resolvedAt, null); assert.equal(current.respondedAt, '2026-10-02T15:20:00Z');
  assert.equal(slaStatus(current, '2026-10-02T19:30:00Z').resolution.breached, true);
});

test('asignación comprueba especialidad, jornada, conflictos y menor carga disponible', () => {
  const { db, act, report, assign } = setup();
  const availability = { days: [5], start: '08:00', end: '17:00', timeZone: 'America/Mazatlan' };
  act('local-admin', 'users', 'local-technician', { specialties: ['Hardware'], technicalProfile: 'Reparación de equipos', availability });
  const ticket = report();
  assert.throws(() => assign(ticket, { category: 'Redes', serviceId: '' }), /especialidad/);
  assert.throws(() => assign(ticket, { scheduledAt: '2026-10-03T15:00:00Z' }), /horario/);
  assert.throws(() => assign(ticket, { scheduledAt: '2026-10-02T23:30:00Z' }), /horario/);
  assign(ticket);
  const another = report(); assert.throws(() => assign(another), /ya tiene un trabajo/);
  const candidate = act('local-admin', 'users', null, { uid: 'other-tech', email: 'other@example.com', name: 'Segundo técnico', role: 'technician', active: true, scope: 'all', specialties: ['Hardware'], availability });
  const automatic = assign(another, { assigneeId: 'auto' }); assert.equal(automatic.assigneeId, candidate.id);
  assert.throws(() => act('local-admin', 'users', candidate.id, { specialties: ['Software'] }), /Reasigna/);
  assert.throws(() => act('local-requester', 'users', candidate.id, { specialties: ['Redes'] }), e => e.status === 403);
});

test('hoja de trabajo, archivo del catálogo, liberación y calificación independiente con permisos', () => {
  const { db, act, report, assign } = setup();
  const ticket = report(); assign(ticket);
  act('local-technician', 'tickets', ticket.id, { action: 'start', presenceNote: 'Confirmado por teléfono' });
  const sheet = { action: 'worksheet', diagnosis: 'Fuente dañada', checks: [{ label: 'Encendido y estabilidad', done: false }], materials: 'Fuente de 500 W', evidence: 'Prueba de encendido durante 15 minutos' };
  assert.throws(() => act('local-requester', 'tickets', ticket.id, sheet), e => e.status === 403);
  act('local-technician', 'tickets', ticket.id, sheet);
  assert.throws(() => act('local-technician', 'tickets', ticket.id, { action: 'resolve', diagnosis: 'Fuente', resolution: 'Cambio' }), /comprobaciones/);
  act('local-technician', 'tickets', ticket.id, { ...sheet, checks: [{ label: sheet.checks[0].label, done: true }] });
  act('local-admin', 'services', 'power-supply', { name: 'Cambio de fuente actualizado', durationMinutes: 90, active: false });
  const resolved = act('local-technician', 'tickets', ticket.id, { action: 'resolve', diagnosis: 'Falla en la fuente de alimentación', resolution: 'Fuente sustituida', serviceId: 'power-supply' });
  assert.equal(resolved.worksheet.diagnosis, 'Fuente dañada');
  assert.equal(resolved.diagnosis, 'Falla en la fuente de alimentación');
  assert.equal(resolved.service.name, 'Cambio de fuente de poder'); assert.equal(resolved.service.durationMinutes, 60);
  assert.throws(() => act('local-requester', 'tickets', ticket.id, { action: 'evaluate', survey, comment: 'Bien' }), e => e.status === 409);
  assert.throws(() => act('local-admin', 'tickets', ticket.id, { action: 'release', comment: 'Funciona' }), e => e.status === 403);
  const released = act('local-requester', 'tickets', ticket.id, { action: 'release', comment: 'Confirmo que funciona' });
  assert.equal(released.status, 'Pendiente de evaluación'); assert.equal(released.evaluations.length, 0); assert.equal(released.releasedBy, 'local-requester');
  const answered=act('local-requester', 'tickets', ticket.id, { action: 'evaluate', survey, comment: 'Buena atención' });
  assert.equal(answered.status,'Pendiente de calificación');assert.equal(answered.evaluations[0].rating,null);
  const graded=act('local-chief','tickets',ticket.id,{action:'grade',evaluationId:answered.evaluations[0].id,rating:4,comment:'Respuestas y tiempos revisados'});
  assert.equal(graded.status,'Cerrado');assert.equal(graded.evaluations[0].gradedBy,'local-chief');
  assert.throws(() => act('local-requester', 'tickets', ticket.id, { action: 'evaluate', survey, comment: 'Otra' }), e => e.status === 409);
  const another = report(); assert.throws(() => assign(another), /archivado/);
  assert.equal(visibleDatabase(db, 'local-requester', 'local').services.length, 0);
  assert.ok(db.events.some(e => e.label === 'Hoja de trabajo actualizada'));
  assert.ok(db.events.some(e => e.label === 'Incidencia liberada'));
  assert.ok(db.events.some(e => e.label === 'Calificación del jefe de taller registrada'));
});

test('configuración y clasificación rechazan cambios ajenos o campos inválidos', () => {
  const { act, report } = setup();
  assert.throws(() => act('local-requester', 'settings', 'support', { secondPeriodStart: 7 }), e => e.status === 403);
  assert.throws(() => act('local-admin', 'settings', 'support', { timeZone: 'Invalid/Zone' }), /Zona horaria/);
  assert.throws(() => act('local-admin', 'settings', 'support', { sla: {} }), /todas las prioridades/);
  assert.throws(() => act('local-technician', 'services', 'power-supply', { durationMinutes: 30 }), e => e.status === 403);
  const ticket = report();
  assert.throws(() => act('local-requester', 'tickets', ticket.id, { action: 'classify', category: 'Hardware', priority: 'Alta' }), e => e.status === 403);
  assert.throws(() => act('local-admin', 'tickets', ticket.id, { action: 'classify', category: 'Incorrecta', priority: 'Alta' }), /Clasificación/);
  const classified = act('local-admin', 'tickets', ticket.id, { action: 'classify', category: 'Hardware', priority: 'Alta', priorityReason: 'Equipo esencial detenido' }, '2026-10-02T15:31:00Z');
  assert.equal(classified.status, 'Reportado'); assert.equal(classified.slaPolicy.responseMinutes, 30);
  assert.equal(slaStatus(classified).response.breached, true);
});

test('un reporte sin clasificar tiene un SLA provisional y puede alertar antes de la primera respuesta', () => {
  const { act, report } = setup();
  const ticket = report();
  assert.equal(ticket.priority, 'Sin definir'); assert.equal(ticket.category, 'Sin clasificar');
  assert.equal(ticket.slaPolicy.provisional, true); assert.equal(ticket.slaPolicy.responseMinutes, 240);
  const overdue = slaStatus(ticket, '2026-10-02T19:01:00Z');
  assert.equal(overdue.label, 'Vencido'); assert.equal(overdue.response.completed, false);
  act('local-admin', 'settings', 'support', { initialPriority: 'Alta' });
  assert.equal(report().slaPolicy.responseMinutes, 30);
});

test('incidencias anteriores conservan folio, historial y primera respuesta al reclasificar', () => {
  const { db, act, report, assign } = setup();
  const ticket = report(); assign(ticket, {}, '2026-10-02T15:10:00Z');
  const legacy = db.tickets.find(t => t.id === ticket.id);
  legacy.code = 'SOL-0099'; delete legacy.periodId; delete legacy.periodLabel; delete legacy.slaPolicy; delete legacy.respondedAt; delete legacy.category;
  const updated = act('local-admin', 'tickets', ticket.id, { action: 'classify', category: 'Hardware', priority: 'Alta' }, '2026-10-03T15:00:00Z');
  assert.equal(updated.code, 'SOL-0099'); assert.equal(updated.periodId, undefined);
  assert.equal(updated.respondedAt, '2026-10-02T15:10:00Z'); assert.equal(slaStatus(updated).response.elapsedMinutes, 10);
  assert.equal(updated.workLogs.length, 0);
});

test('solo el solicitante responde y solo el jefe de taller califica una encuesta completa', () => {
  const { db, act, report, assign } = setup();
  const ticket=report();assign(ticket);act('local-technician','tickets',ticket.id,{action:'start',presenceNote:'Confirmado por teléfono'});
  act('local-technician','tickets',ticket.id,{action:'resolve',diagnosis:'Fuente',resolution:'Cambio de fuente'});
  act('local-requester','tickets',ticket.id,{action:'release',comment:'Confirmo el funcionamiento'});
  const response={action:'evaluate',survey,comment:'El técnico explicó el trabajo'};
  assert.throws(()=>act('local-technician','tickets',ticket.id,response),e=>e.status===403);
  assert.throws(()=>act('local-chief','tickets',ticket.id,response),e=>e.status===403);
  assert.throws(()=>act('local-requester','tickets',ticket.id,{...response,rating:5}),/campos no permitidos/);
  assert.throws(()=>act('local-requester','tickets',ticket.id,{...response,survey:{...survey,attitude:5}}),/actitud/);
  const {care,...incomplete}=survey;
  assert.throws(()=>act('local-requester','tickets',ticket.id,{...response,survey:incomplete}),/Cuidó/);
  assert.throws(()=>act('local-chief','tickets',ticket.id,{action:'grade',evaluationId:'missing',rating:5,comment:'Bien'}),e=>e.status===409);
  assert.equal(db.tickets[0].status,'Pendiente de evaluación');
  const answered=act('local-requester','tickets',ticket.id,response);
  const grade={action:'grade',evaluationId:answered.evaluations[0].id,rating:4,comment:'Encuesta y tiempos revisados'};
  for(const uid of ['local-requester','local-technician','local-admin'])assert.throws(()=>act(uid,'tickets',ticket.id,grade),e=>e.status===403);
  // A permission string cannot make a technician act as the workshop chief.
  db.users.find(u=>u.id==='local-technician').permissions.push('tickets.grade');
  assert.throws(()=>act('local-technician','tickets',ticket.id,grade),e=>e.status===403);
  const graded=act('local-chief','tickets',ticket.id,grade);
  assert.equal(graded.status,'Cerrado');assert.equal(graded.evaluations[0].requesterId,'local-requester');assert.equal(graded.evaluations[0].gradedBy,'local-chief');
  assert.equal(graded.evaluations[0].comment,response.comment);assert.equal(graded.evaluations[0].gradeComment,grade.comment);
  assert.throws(()=>act('local-chief','tickets',ticket.id,grade),e=>e.status===409);
});

test('una encuesta negativa reabre el trabajo; su calificación conserva los tiempos de esa visita', () => {
  const { db, act, report, assign } = setup();
  const ticket=report();assign(ticket);
  act('local-technician','tickets',ticket.id,{action:'start',presenceNote:'Confirmado por teléfono'},'2026-10-02T15:00:00Z');
  act('local-technician','tickets',ticket.id,{action:'resolve',diagnosis:'Fuente',resolution:'Se cambió'},'2026-10-02T15:20:00Z');
  act('local-requester','tickets',ticket.id,{action:'release',comment:'Revisé el equipo'},'2026-10-02T15:21:00Z');
  const returned=act('local-requester','tickets',ticket.id,{action:'evaluate',survey:{...survey,problemSolved:'partially',exceededTime:'yes',attitude:'disrespectful'},comment:'Se apaga nuevamente'},'2026-10-02T15:22:00Z');
  assert.equal(returned.status,'Reabierto');assert.equal(returned.resolvedAt,null);
  assert.equal(returned.evaluations[0].actualMinutes,20);
  const firstGrade=act('local-chief','tickets',ticket.id,{action:'grade',evaluationId:returned.evaluations[0].id,rating:1,comment:'La solución fue incompleta'},'2026-10-02T15:23:00Z');
  assert.equal(firstGrade.status,'Reabierto');
  act('local-technician','tickets',ticket.id,{action:'start',presenceNote:'Confirmado por teléfono'},'2026-10-02T16:00:00Z');
  act('local-technician','tickets',ticket.id,{action:'resolve',diagnosis:'Conector suelto',resolution:'Se ajustó'},'2026-10-02T16:10:00Z');
  act('local-requester','tickets',ticket.id,{action:'release',comment:'Ahora funciona'},'2026-10-02T16:11:00Z');
  const answered=act('local-requester','tickets',ticket.id,{action:'evaluate',survey,comment:'Se completó la solución'},'2026-10-02T16:12:00Z');
  assert.equal(answered.evaluations[1].actualMinutes,10);assert.equal(answered.evaluations[0].actualMinutes,20);
  const final=act('local-chief','tickets',ticket.id,{action:'grade',evaluationId:answered.evaluations[1].id,rating:4,comment:'Segunda atención satisfactoria'},'2026-10-02T16:13:00Z');
  assert.equal(final.status,'Cerrado');assert.equal(final.actualMinutes,30);
  const analytics=computeAnalytics({...db,tickets:[final]},{days:'all',now:'2026-10-02T17:00:00Z'});
  assert.equal(analytics.ratings.length,2);assert.equal(analytics.satisfaction,2.5);
});

test('almacén registra componentes con folio y al reponer por RFC decide el jefe de taller; el trabajo termina sin calificar ni contar como completo pero queda registrado sin terminar', () => {
  const { db, act, area, report, assign } = setup();
  const warehouse = act('local-admin', 'users', null, { uid: 'local-warehouse', email: 'almacen@example.com', name: 'Encargado de almacén', role: 'warehouse', active: true, scope: 'all' });

  // Solo el encargado de almacén puede registrar componentes
  for (const uid of ['local-admin', 'local-chief', 'local-technician', 'local-requester']) {
    assert.throws(() => act(uid, 'components', null, { name: 'Fuente ATX 600W', category: 'Fuente de poder', areaId: area.id }), e => e.status === 403);
  }

  // Cada componente registrado en almacén recibe su propio folio único
  const comp1 = act(warehouse.id, 'components', null, { name: 'Fuente ATX 600W', category: 'Fuente de poder', brand: 'Corsair', model: 'CV600', serial: 'SN-F600-01', areaId: area.id, location: 'Estante A1' }, '2026-10-02T14:00:00Z');
  const comp2 = act(warehouse.id, 'components', null, { name: 'Módulo RAM DDR4 16GB', category: 'Memoria RAM', brand: 'Kingston', model: 'Fury', serial: 'SN-R16-02', areaId: area.id, location: 'Estante B2' }, '2026-10-02T14:05:00Z');
  assert.equal(comp1.code, 'CMP-2026-S2-0001');
  assert.equal(comp2.code, 'CMP-2026-S2-0002');
  assert.equal(comp1.status, 'Disponible');

  // El técnico inicia la atención del reporte y solicita reposición del componente mediante RFC
  const policies = structuredClone(supportSettings(db).sla); policies.Alta.resolutionMinutes = 120;
  act('local-admin', 'settings', 'support', { sla: policies });
  const ticket = report('2026-10-02T14:30:00Z');
  assign(ticket, {}, '2026-10-02T14:40:00Z');
  act('local-technician', 'tickets', ticket.id, { action: 'start', presenceNote: 'Confirmado en sitio' }, '2026-10-02T15:00:00Z');

  const withRfc = act('local-technician', 'tickets', ticket.id, {
    action: 'request-rfc',
    componentId: comp1.id,
    diagnosis: 'Fuente de poder quemada por variación de voltaje',
    reason: 'Se requiere reponer la fuente con el componente de almacén',
  }, '2026-10-02T15:25:00Z');

  assert.equal(withRfc.status, 'En espera');
  assert.equal(withRfc.actualMinutes, 25);
  assert.equal(withRfc.workLogs.length, 1);
  assert.equal(withRfc.rfc.code, 'RFC-2026-S2-0001');
  assert.equal(withRfc.rfc.componentCode, 'CMP-2026-S2-0001');
  assert.equal(withRfc.rfc.status, 'Pendiente de autorización');
  assert.equal(db.components.find(c => c.id === comp1.id).status, 'Reservado en RFC');

  // Mientras el RFC espera al jefe de taller: almacén no libera el componente a mano,
  // y nadie reanuda, reasigna ni cancela el trabajo (el componente quedaría apartado sin dueño).
  assert.throws(() => act(warehouse.id, 'components', comp1.id, { status: 'Disponible' }), e => e.status === 409);
  assert.throws(() => act(warehouse.id, 'components', comp2.id, { status: 'Reemplazado' }), e => e.status === 422);
  assert.throws(() => act('local-technician', 'tickets', ticket.id, { action: 'start' }), e => e.status === 409);
  assert.throws(() => assign(ticket, {}, '2026-10-02T15:30:00Z'), e => e.status === 409);
  assert.throws(() => act('local-admin', 'tickets', ticket.id, { action: 'cancel', reason: 'Duplicado' }), e => e.status === 409);

  // El de almacén NO decide el RFC (tampoco admin, técnico ni solicitante)
  for (const uid of [warehouse.id, 'local-admin', 'local-technician', 'local-requester']) {
    assert.throws(() => act(uid, 'tickets', ticket.id, { action: 'authorize-rfc', decisionNote: 'Intento no autorizado' }), e => e.status === 403);
  }
  // Ni siquiera inyectando permiso manual a almacén puede decidir el RFC
  db.users.find(u => u.id === warehouse.id).permissions.push('tickets.grade');
  assert.throws(() => act(warehouse.id, 'tickets', ticket.id, { action: 'authorize-rfc', decisionNote: 'Intento con permiso forzado' }), e => e.status === 403);

  // El Jefe de taller decide el RFC y el trabajo se termina
  const terminated = act('local-chief', 'tickets', ticket.id, {
    action: 'authorize-rfc',
    decisionNote: 'Autorizado el reemplazo de fuente con folio CMP-2026-S2-0001',
  }, '2026-10-02T15:40:00Z');

  assert.equal(terminated.status, 'Cerrado');
  assert.equal(terminated.closedByRfc, true);
  assert.equal(terminated.workCompleted, false);
  assert.equal(terminated.workStatus, 'Registrado sin terminar');
  assert.equal(terminated.resolvedAt, null);
  assert.equal(terminated.releasedAt, null);
  assert.equal(terminated.rfc.status, 'Autorizado');
  assert.equal(terminated.rfc.decidedBy, 'local-chief');
  assert.equal(db.components.find(c => c.id === comp1.id).status, 'Reemplazado');
  assert.equal(db.components.find(c => c.id === comp1.id).usedInRfcCode, 'RFC-2026-S2-0001');

  // Al técnico que lo iba a arreglar NO lo califican ni evalúan
  assert.throws(() => act('local-requester', 'tickets', ticket.id, { action: 'evaluate', survey, comment: 'Intento de evaluar' }), e => e.status === 409);
  assert.throws(() => act('local-chief', 'tickets', ticket.id, { action: 'grade', rating: 5, comment: 'Intento de calificar' }), e => e.status === 409);
  assert.equal(terminated.evaluations.length, 0);

  // El plazo se detiene al terminar por RFC: días después no aparece como vencido.
  const sla = slaStatus(terminated, '2026-10-09T15:00:00Z');
  assert.equal(sla.resolution.completed, true);
  assert.notEqual(sla.label, 'Vencido');

  // En analíticas y reportes: no cuenta como trabajo completo ni tiene calificación, pero sí queda registrado sin terminar
  const analytics = computeAnalytics(db, { days: 'all', now: '2026-10-02T17:00:00Z' });
  assert.equal(analytics.closedCount, 0);
  assert.equal(analytics.incompleteCount, 1);
  assert.equal(analytics.satisfaction, null);
  const techStats = analytics.technicians.find(t => t.id === 'local-technician');
  assert.equal(techStats.active, 0);
  assert.equal(techStats.closed, 0);
  assert.equal(techStats.incomplete, 1);
  assert.equal(techStats.minutes, 25);
  assert.equal(techStats.rating, null);

  const currentReport = computeIncidentReports(db, { days: 'all', mode: 'current', now: '2026-10-02T17:00:00Z' });
  const techCurrent = currentReport.technicians.find(t => t.id === 'local-technician').counts;
  assert.equal(techCurrent.assigned, 1);
  assert.equal(techCurrent.completed, 0);
  assert.equal(techCurrent.released, 0);
  assert.equal(techCurrent.graded, 0);
  assert.equal(techCurrent.unfinished, 1);

  const activityReport = computeIncidentReports(db, { days: 'all', mode: 'activity', now: '2026-10-02T17:00:00Z' });
  const techActivity = activityReport.technicians.find(t => t.id === 'local-technician').counts;
  assert.equal(techActivity.assigned, 1);
  assert.equal(techActivity.processing, 1);
  assert.equal(techActivity.completed, 0);
  assert.equal(techActivity.released, 0);
  assert.equal(techActivity.graded, 0);
  assert.equal(techActivity.unfinished, 1);
});

test('RFC rechaza componentes de otra área y protege la reserva antes de decidir', () => {
  const {db, act, area, report, assign} = setup();
  act('local-admin','users',null,{uid:'warehouse',email:'warehouse@example.com',name:'Almacén',role:'warehouse',active:true,scope:'all'});
  const otherArea=act('local-admin','areas',null,{name:'Otra área',building:'B'});
  const foreign=act('warehouse','components',null,{name:'Pieza ajena',areaId:otherArea.id});
  const component=act('warehouse','components',null,{name:'Pieza del taller',areaId:area.id});
  const ticket=report();assign(ticket);
  act('local-technician','tickets',ticket.id,{action:'start',presenceNote:'Confirmación presencial'});
  assert.throws(()=>act('local-technician','tickets',ticket.id,{action:'request-rfc',componentId:foreign.id,reason:'Reposición'}),e=>e.status===403);
  assert.equal(db.components.find(c=>c.id===foreign.id).status,'Disponible');
  act('local-technician','tickets',ticket.id,{action:'request-rfc',componentId:component.id,reason:'Reposición'});
  assert.throws(()=>act('warehouse','components',component.id,{areaId:otherArea.id}),e=>e.status===409);
  const reserved=db.components.find(c=>c.id===component.id);
  reserved.usedInRfcCode='RFC-ajeno';
  assert.throws(()=>act('local-chief','tickets',ticket.id,{action:'authorize-rfc',comment:'Autorizado'}),e=>e.status===409);
  assert.equal(db.tickets.find(t=>t.id===ticket.id).rfc.status,'Pendiente de autorización');
  reserved.usedInRfcCode=db.tickets.find(t=>t.id===ticket.id).rfc.code;
  reserved.areaId=otherArea.id;
  assert.throws(()=>act('local-chief','tickets',ticket.id,{action:'authorize-rfc',comment:'Autorizado'}),e=>e.status===403);
  reserved.areaId=area.id;
  const result=act('local-chief','tickets',ticket.id,{action:'reject-rfc',comment:'No corresponde la pieza'});
  assert.equal(result.rfc.status,'Rechazado');
  assert.equal(reserved.status,'Disponible');
});
