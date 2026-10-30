import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeAnalytics, analyticsCsv } from '../lib/campus/analytics.js';
import { computeIncidentReports, currentIncidentStage, incidentReportRows, incidentReportCsv } from '../lib/campus/reporting.js';

test('analíticas: fechas independientes, límites del periodo, área y tiempo activo',()=>{
  const now='2026-09-22T12:00:00Z';
  const ticket=(id,createdAt,extra={})=>({id,createdAt,areaId:'a',status:'Reportado',evaluations:[],workLogs:[],...extra});
  const db={areas:[{id:'a',name:'Área A'},{id:'b',name:'Área B'}],equipment:[{areaId:'a',status:'En uso'}],users:[{id:'tech',name:'=Nombre',role:'technician'}],tickets:[
    ticket('old','2026-08-01T12:00:00Z',{status:'Cerrado',closedAt:now,assigneeId:'tech',evaluations:[{accepted:true,rating:4,createdAt:now,gradedAt:now,gradedBy:'chief',technicianId:'tech'}],workLogs:[{technicianId:'tech',minutes:30,endedAt:now}]}),
    ticket('boundary','2026-09-15T12:00:00Z'),
    ticket('outside','2026-09-15T11:59:59Z'),
    ticket('other',now,{areaId:'b'}),
  ]};
  const a=computeAnalytics(db,{days:7,areaId:'a',now});
  assert.equal(a.reportCount,1);assert.equal(a.closedCount,1);assert.equal(a.workMinutes,30);assert.equal(a.satisfaction,4);assert.equal(a.pending.length,2);
  assert.equal(a.trend.reduce((n,p)=>n+p.reports,0),a.reportCount);assert.equal(a.trend.reduce((n,p)=>n+p.closed,0),a.closedCount);
  assert.equal(a.technicians[0].minutes,30);assert.ok(analyticsCsv(a).includes('"\'=Nombre"'));
  const empty=computeAnalytics({...db,tickets:[],equipment:[]},{now});assert.equal(empty.avgClosureHours,null);assert.equal(empty.satisfaction,null);assert.equal(empty.reportCount,0);
});

test('las encuestas y las calificaciones del jefe usan fechas independientes e incluyen una atención fallida',()=>{
  const now='2026-10-02T18:00:00Z';
  const db={areas:[],equipment:[],users:[{id:'tech',name:'Técnico',role:'technician'}],tickets:[{id:'a',areaId:'a',createdAt:'2026-08-01T12:00:00Z',status:'Reabierto',assigneeId:'tech',workLogs:[],evaluations:[{accepted:false,rating:2,createdAt:'2026-09-01T12:00:00Z',gradedAt:now,gradedBy:'chief',technicianId:'tech'}]}]};
  const data=computeAnalytics(db,{days:7,now});
  assert.equal(data.reviews.length,0);assert.equal(data.ratings.length,1);assert.equal(data.satisfaction,2);assert.equal(data.technicians[0].rating,2);
});

test('las métricas no presentan como nota del jefe una puntuación antigua sin autoría de calificación', () => {
  const now = '2026-10-06T18:00:00Z';
  const db = { areas: [], equipment: [], users: [{ id: 'tech', name: 'Técnico', role: 'technician' }], tickets: [{ id: 'legacy', createdAt: now, status: 'Cerrado', closedAt: now, assigneeId: 'tech', workLogs: [], evaluations: [{ technicianId: 'tech', rating: 5, accepted: true, createdAt: now }] }] };
  const data = computeAnalytics(db, { now });
  assert.equal(data.ratings.length, 0);
  assert.equal(data.satisfaction, null);
  assert.equal(data.technicians[0].rating, null);
});

const reportNow = '2026-10-06T18:00:00Z';
const reportTicket = (id, extra = {}) => ({ id, code: `SOL-${id}`, title: `Incidencia ${id}`, areaId: 'a', createdAt: '2026-10-01T12:00:00Z', status: 'Reportado', assigneeId: '', workLogs: [], evaluations: [], ...extra });
const reportDatabase = tickets => ({ areas: [{ id: 'a', name: 'Departamento A' }, { id: 'b', name: 'Departamento B' }], users: [{ id: 't1', name: 'Técnico uno', role: 'technician', active: true }, { id: 't2', name: 'Técnico dos', role: 'technician', active: true }], equipment: [], events: [], tickets });
const chiefGrade = extra => ({ id: 'grade', technicianId: 't1', technicianName: 'Técnico uno', accepted: true, rating: 4, gradedBy: 'chief', gradedAt: reportNow, createdAt: reportNow, ...extra });

test('reportes actuales: etapas excluyentes, encuesta sin nota no se confunde con calificada y cancelaciones aparte', () => {
  const states = ['Reportado', 'Asignado', 'En atención', 'En espera', 'Reabierto', 'Pendiente de validación', 'Pendiente de evaluación', 'Pendiente de calificación', 'Cerrado', 'Cancelado'];
  const db = reportDatabase(states.map((status, index) => reportTicket(String(index), { status, assigneeId: index ? 't1' : '', assigneeName: 'Técnico uno', evaluations: status === 'Cerrado' ? [chiefGrade()] : [] })));
  db.tickets.push(reportTicket('legacy', { status: 'Cerrado', evaluations: [{ rating: 5, accepted: true, createdAt: reportNow }] }));
  const report = computeIncidentReports(db, { days: 7, now: reportNow });
  assert.deepEqual(report.counts, { sent: 1, processing: 4, completed: 1, released: 2, graded: 1, assigned: 9, unfinished: 0, cancelled: 1, other: 1 });
  assert.equal(report.total, 11);
  assert.equal(report.departments[0].counts.released, 2);
  assert.equal(report.technicians[0].counts.graded, 1);
  assert.equal(report.technicians[0].rating, 4);
  assert.equal(report.technicians[0].grades, 1);
  assert.equal(incidentReportRows(report, { stage: 'assigned', technicianId: 't1' }).length, 9);
  assert.equal(currentIncidentStage(reportTicket('not-current', { status: 'Cerrado', resolutionVersion: 2, evaluations: [chiefGrade({ resolutionVersion: 1 })] })), 'other');
});

test('reportes de avances: fechas reales y autor de cada etapa, sin duplicar reasignaciones, reanudaciones ni ciclos', () => {
  const ticket = reportTicket('history', { createdAt: '2026-08-01T12:00:00Z', status: 'Cerrado', assigneeId: 't2', assigneeName: 'Técnico dos', assignmentHistory: [
    { technicianId: 't1', technicianName: 'Técnico uno', assignedAt: '2026-10-01T10:00:00Z' },
    { technicianId: 't1', technicianName: 'Técnico uno', assignedAt: '2026-10-02T10:00:00Z' },
    { technicianId: 't2', technicianName: 'Técnico dos', assignedAt: '2026-10-04T10:00:00Z' },
  ], workLogs: [
    { technicianId: 't1', startedAt: '2026-10-01T12:00:00Z', endedAt: '2026-10-01T12:30:00Z', minutes: 30 },
    { technicianId: 't1', startedAt: '2026-10-02T12:00:00Z', endedAt: '2026-10-02T12:30:00Z', minutes: 30 },
    { technicianId: 't2', startedAt: '2026-10-05T12:00:00Z', endedAt: '2026-10-05T12:30:00Z', minutes: 30 },
  ], resolvedAt: '2026-10-05T12:30:00Z', releasedAt: '2026-10-05T12:45:00Z', evaluations: [
    chiefGrade({ id: 'first', accepted: false, rating: 2, gradedAt: '2026-10-03T12:00:00Z' }),
    chiefGrade({ id: 'second', technicianId: 't2', technicianName: 'Técnico dos', rating: 4, resolvedAt: '2026-10-05T12:30:00Z', releasedAt: '2026-10-05T12:45:00Z' }),
  ] });
  const db = reportDatabase([ticket]);
  db.events = [
    { resource: 'tickets', recordId: ticket.id, label: 'Reparación enviada a revisión', actorId: 't1', actorName: 'Técnico uno', createdAt: '2026-10-02T12:30:00Z' },
    { resource: 'tickets', recordId: ticket.id, label: 'Incidencia liberada', actorId: 'requester', technicianId: 't1', technicianName: 'Técnico uno', createdAt: '2026-10-02T12:45:00Z' },
    { resource: 'tickets', recordId: ticket.id, label: 'Reparación enviada a revisión', actorId: 't2', actorName: 'Técnico dos', createdAt: ticket.resolvedAt },
    { resource: 'tickets', recordId: ticket.id, label: 'Incidencia liberada', actorId: 'requester', technicianId: 't2', technicianName: 'Técnico dos', createdAt: ticket.releasedAt },
  ];
  const report = computeIncidentReports(db, { days: 7, now: reportNow, mode: 'activity' });
  assert.equal(report.counts.sent, 0);
  for (const stage of ['assigned', 'processing', 'completed', 'released', 'graded']) assert.equal(report.counts[stage], 1);
  assert.equal(report.technicians[0].counts.assigned, 1);
  assert.equal(report.technicians[1].counts.assigned, 1);
  assert.equal(report.technicians[0].counts.completed, 1);
  assert.equal(report.technicians[1].counts.completed, 1);
  assert.equal(report.technicians[0].rating, 2);
  assert.equal(report.technicians[1].rating, 4);
  assert.equal(incidentReportRows(report, { stage: 'completed' }).length, 1);
  assert.equal(incidentReportRows(report, { stage: 'completed', technicianId: 't1' })[0].technicianId, 't1');
  assert.equal(report.rows.filter(row => row.stage === 'processing' && row.technicianId === 't1').length, 1);
});

test('un cierre no inventa entrega, liberación o atención; la fecha de nota del jefe es independiente del reporte', () => {
  const ticket = reportTicket('closed-only', { createdAt: '2026-08-01T12:00:00Z', status: 'Cerrado', assigneeId: 't1', closedAt: reportNow, evaluations: [chiefGrade()] });
  const report = computeIncidentReports(reportDatabase([ticket]), { days: 7, mode: 'activity', now: reportNow });
  assert.equal(report.counts.graded, 1);
  for (const stage of ['sent', 'processing', 'completed', 'released', 'assigned']) assert.equal(report.counts[stage], 0);
  const current = computeIncidentReports(reportDatabase([ticket]), { days: 7, now: reportNow });
  assert.equal(current.total, 0);
  assert.equal(current.technicians[0].rating, null);
});

test('reapertura conserva la nota de una visita fallida, sin presentarla como cierre calificado actual', () => {
  const db = reportDatabase([reportTicket('reopened', { status: 'Reabierto', assigneeId: 't2', assigneeName: 'Técnico dos', evaluations: [chiefGrade({ accepted: false, rating: 1 })] })]);
  const current = computeIncidentReports(db, { days: 7, now: reportNow });
  assert.equal(current.counts.processing, 1);
  assert.equal(current.counts.graded, 0);
  assert.equal(current.technicians.find(t => t.id === 't1').rating, 1);
  assert.equal(current.technicians.find(t => t.id === 't2').rating, null);
  const notes = incidentReportRows(current, { stage: 'evaluations', technicianId: 't1' });
  assert.equal(notes.length, 1);
  assert.equal(notes[0].ticket.id, 'reopened');
  assert.equal(notes[0].evaluation.rating, 1);
  const activity = computeIncidentReports(db, { days: 7, now: reportNow, mode: 'activity' });
  assert.equal(activity.technicians.find(t => t.id === 't1').counts.graded, 1);
  assert.equal(activity.technicians.find(t => t.id === 't2').counts.graded, 0);
});

test('alcance, límites inclusivos y CSV filtrado conservan folios reales y neutralizan fórmulas', () => {
  const boundary = '2026-09-29T18:00:00Z';
  const db = reportDatabase([
    reportTicket('boundary', { title: '=HYPERLINK("archivo")', createdAt: boundary, assigneeId: 't1', assigneeName: 'Técnico uno', status: 'Asignado' }),
    reportTicket('outside', { createdAt: '2026-09-29T17:59:59Z' }),
    reportTicket('other-area', { areaId: 'b' }),
  ]);
  db.events.push({ resource: 'tickets', recordId: 'other-area', label: 'Reparación enviada a revisión', actorId: 't2', createdAt: reportNow });
  const report = computeIncidentReports(db, { days: 7, areaId: 'a', now: reportNow });
  assert.equal(report.total, 1);
  assert.deepEqual(report.departments.map(area => area.id), ['a']);
  assert.equal(incidentReportRows(report, { search: 'tecnico uno' }).length, 1);
  assert.equal(incidentReportRows(report, { stage: 'completed' }).length, 0);
  const csv = incidentReportCsv(report, { technicianId: 't1', stage: 'processing' }, db.areas);
  assert.ok(csv.includes('"\'=HYPERLINK(""archivo"")"'));
  assert.ok(csv.includes('SOL-boundary'));
  assert.ok(!csv.includes('SOL-other-area'));
  assert.equal(computeIncidentReports(db, { days: 7, areaId: 'a', now: reportNow, mode: 'activity' }).counts.completed, 0);
});

test('liberaciones históricas sin técnico no se atribuyen al responsable de una reasignación posterior', () => {
  const db = reportDatabase([reportTicket('unknown', { status: 'Reabierto', assigneeId: 't2', assigneeName: 'Técnico dos', releasedAt: null })]);
  db.events = [{ resource: 'tickets', recordId: 'unknown', label: 'Incidencia liberada', actorId: 'requester', actorName: 'Solicitante', createdAt: reportNow }];
  const report = computeIncidentReports(db, { days: 7, now: reportNow, mode: 'activity' });
  assert.equal(report.counts.released, 1);
  assert.equal(report.departments[0].counts.released, 1);
  assert.equal(report.technicians.find(t => t.id === 't2').counts.released, 0);
  assert.equal(report.unattributed, 1);
});
