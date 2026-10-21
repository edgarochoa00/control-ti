import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDatabase, mutateDatabase, visibleDatabase } from '../lib/campus/domain.js';
import { defaults, has } from '../lib/campus/catalog.js';
import { isVisitConfirmed } from '../lib/campus/coordination.js';

const at = '2026-10-20T15:00:00Z', visit = '2026-10-21T16:00:00Z';
function fixture() {
  const db = emptyDatabase(true);
  const act = (uid, resource, id, input, now = at) => mutateDatabase(db, uid, resource, id, input, now);
  const area = act('local-admin', 'areas', null, { name: 'Laboratorio', building: 'A' });
  const add = (uid, role) => act('local-admin', 'users', null, { uid, name: uid, email: `${uid}@example.com`, role, active: true, scope: 'all', areaIds: [], permissions: defaults[role] });
  add('chief', 'chief'); add('tech', 'technician'); add('maria', 'requester');
  const report = () => act('maria', 'tickets', null, { title: 'No enciende', description: 'La computadora no prende', areaId: area.id, location: 'Mesa 3', contact: 'Ext. 104' });
  const assign = (ticket, scheduledAt = visit) => act('chief', 'tickets', ticket.id, { action: 'assign', category: 'Hardware', priority: 'Alta', assigneeId: 'tech', scheduledAt, estimatedMinutes: 60 });
  const inbox = uid => db.notifications.filter(n => n.userId === uid);
  return { db, act, area, report, assign, inbox };
}
const rejects = (fn, status, pattern) => assert.throws(fn, error => error.status === status && (!pattern || pattern.test(error.message)));

test('el técnico no reporta fallas y nadie puede atender la falla que reportó', () => {
  const { db, act, area } = fixture();
  assert.equal(has(db.users.find(u => u.id === 'tech'), 'tickets.create'), false);
  rejects(() => act('tech', 'tickets', null, { title: 'X', description: 'Y', areaId: area.id, location: 'Z' }), 403);
  const own = act('chief', 'tickets', null, { title: 'Proyector', description: 'Sin imagen', areaId: area.id, location: 'Sala' });
  assert.equal(own.requesterId, 'chief');
  assert.equal(visibleDatabase(db, 'tech', 'local').tickets.length, 0);
  // A report created by a technician before the role rules cannot be assigned to that technician.
  db.tickets.find(t => t.id === own.id).requesterId = 'tech';
  const input = { action: 'assign', category: 'Hardware', priority: 'Alta', scheduledAt: visit, estimatedMinutes: 60 };
  rejects(() => act('chief', 'tickets', own.id, { ...input, assigneeId: 'tech' }), 422, /Quien reportó la falla no puede atenderla/);
  const rotated = act('chief', 'tickets', own.id, { ...input, assigneeId: 'auto' });
  assert.notEqual(rotated.assigneeId, 'tech');
  assert.ok(!rotated.assignmentHistory.at(-1).candidateOrder.some(candidate => candidate.technicianId === 'tech'));
});

test('reportar avisa al jefe de taller (no a administración) y asignar propone la visita a quien reportó', () => {
  const { db, report, assign, inbox } = fixture();
  const ticket = report();
  assert.deepEqual(inbox('chief').map(n => n.title), ['Nuevo reporte por asignar']);
  assert.equal(inbox('local-admin').length, 0);
  const assigned = assign(ticket);
  assert.equal(assigned.coordination.status, 'Propuesta');
  assert.equal(assigned.coordination.counterpartId, 'maria');
  assert.equal(assigned.coordination.automatic, true);
  assert.deepEqual(inbox('maria').map(n => n.title), ['Tu reporte fue asignado: confirma la visita']);
  assert.deepEqual(inbox('tech').map(n => n.title), ['Nuevo trabajo asignado']);
  assert.equal(inbox('chief').length, 1);
  // The requester learns who attends, but not the internal rotation.
  const view = visibleDatabase(db, 'maria', 'local');
  assert.ok(view.users.some(u => u.id === 'tech' && u.name === 'tech' && !('permissions' in u)));
  assert.equal(view.tickets[0].assignmentHistory, undefined);
  assert.match(view.events.find(e => e.label === 'Trabajo asignado').detail, /^Atención asignada a tech\.$/);
});

test('sin visita confirmada el técnico debe registrar cómo confirmó; con visita confirmada inicia directo', () => {
  const { db, act, report, assign, inbox } = fixture();
  const first = report(); assign(first, '2026-10-20T14:00:00Z');
  assert.equal(db.tickets.find(t => t.id === first.id).coordination, undefined);
  rejects(() => act('tech', 'tickets', first.id, { action: 'start' }), 422, /Cómo confirmaste con maria/);
  const started = act('tech', 'tickets', first.id, { action: 'start', presenceNote: 'Me confirmó por teléfono a las 9:40' });
  assert.equal(started.status, 'En atención');
  assert.equal(started.contactLog.at(-1).kind, 'start-note');
  assert.match(db.events.at(-1).detail, /Inicio sin confirmación de visita en el sistema\. Me confirmó por teléfono/);
  assert.ok(inbox('maria').some(n => n.title === 'El técnico inició la atención en sitio'));

  const second = report(); const assigned = assign(second);
  rejects(() => act('maria', 'tickets', second.id, { action: 'start' }), 403);
  act('maria', 'tickets', second.id, { action: 'respond-time', proposalId: assigned.coordination.proposalId, accepted: true });
  assert.ok(inbox('tech').some(n => n.title === 'Visita confirmada'));
  assert.equal(isVisitConfirmed(db, db.tickets.find(t => t.id === second.id)), true);
  assert.equal(act('tech', 'tickets', second.id, { action: 'start' }, '2026-10-21T16:05:00Z').status, 'En atención');
});

test('si la falla continúa se invalida la visita anterior y hay que acordar una nueva', () => {
  const { db, act, report, assign } = fixture();
  const ticket = report(); const assigned = assign(ticket);
  act('maria', 'tickets', ticket.id, { action: 'respond-time', proposalId: assigned.coordination.proposalId, accepted: true });
  act('tech', 'tickets', ticket.id, { action: 'start' }, '2026-10-21T16:00:00Z');
  act('tech', 'tickets', ticket.id, { action: 'resolve', diagnosis: 'Fuente', resolution: 'Cambio de fuente' }, '2026-10-21T16:40:00Z');
  const reopened = act('maria', 'tickets', ticket.id, { action: 'reject', comment: 'Se volvió a apagar' }, '2026-10-21T17:00:00Z');
  assert.equal(reopened.status, 'Reabierto');
  // The first visit was used when the technician started; returning needs a new agreement.
  assert.equal(reopened.coordination.status, 'Realizada');
  assert.equal(isVisitConfirmed(db, reopened), false);
  rejects(() => act('tech', 'tickets', ticket.id, { action: 'start' }, '2026-10-21T17:10:00Z'), 422);
  act('tech', 'tickets', ticket.id, { action: 'propose-time', scheduledAt: '2026-10-22T16:00:00Z', message: 'Llevo otra fuente' }, '2026-10-21T17:10:00Z');
  const proposal = db.tickets.find(t => t.id === ticket.id).coordination;
  act('maria', 'tickets', ticket.id, { action: 'respond-time', proposalId: proposal.proposalId, accepted: true }, '2026-10-21T17:20:00Z');
  assert.equal(act('tech', 'tickets', ticket.id, { action: 'start' }, '2026-10-22T16:00:00Z').status, 'En atención');
});

test('reasignar sin cambiar técnico, hora ni duración conserva la visita confirmada; cambiar la hora pide confirmar otra vez', () => {
  const { db, act, report, assign, inbox } = fixture();
  const ticket = report(); const assigned = assign(ticket);
  act('maria', 'tickets', ticket.id, { action: 'respond-time', proposalId: assigned.coordination.proposalId, accepted: true });
  const before = inbox('maria').length;
  const same = act('chief', 'tickets', ticket.id, { action: 'assign', category: 'Hardware', priority: 'Urgente', assigneeId: 'tech', scheduledAt: visit, estimatedMinutes: 60 });
  assert.equal(same.coordination.status, 'Confirmada');
  assert.equal(isVisitConfirmed(db, same), true);
  assert.equal(inbox('maria').length, before);
  assert.ok(inbox('tech').some(n => n.title === 'Se actualizó tu trabajo asignado'));
  const moved = act('chief', 'tickets', ticket.id, { action: 'assign', category: 'Hardware', priority: 'Urgente', assigneeId: 'tech', scheduledAt: '2026-10-22T16:00:00Z', estimatedMinutes: 60 });
  assert.equal(moved.coordination.status, 'Propuesta');
  assert.equal(moved.coordination.scheduledAt, '2026-10-22T16:00:00.000Z');
});

test('al iniciar se usa la visita; en espera se puede proponer el regreso y reanudar no pide confirmación', () => {
  const { db, act, report, assign } = fixture();
  const ticket = report(); const assigned = assign(ticket);
  act('maria', 'tickets', ticket.id, { action: 'respond-time', proposalId: assigned.coordination.proposalId, accepted: true });
  const started = act('tech', 'tickets', ticket.id, { action: 'start' }, '2026-10-21T16:00:00Z');
  assert.equal(started.coordination.status, 'Realizada'); assert.equal(started.coordination.visitedAt, '2026-10-21T16:00:00Z');
  act('tech', 'tickets', ticket.id, { action: 'wait', reason: 'Falta una pieza' }, '2026-10-21T16:30:00Z');
  act('tech', 'tickets', ticket.id, { action: 'propose-time', scheduledAt: '2026-10-23T16:00:00Z', message: 'Regreso con la pieza' }, '2026-10-21T16:40:00Z');
  const record = db.tickets.find(t => t.id === ticket.id);
  assert.equal(record.coordination.status, 'Propuesta');
  act('maria', 'tickets', ticket.id, { action: 'respond-time', proposalId: record.coordination.proposalId, accepted: true }, '2026-10-21T16:45:00Z');
  assert.equal(act('tech', 'tickets', ticket.id, { action: 'start' }, '2026-10-23T16:00:00Z').status, 'En atención');
});

test('quien consulta inventario sin editarlo no ve costo ni proveedor, tampoco en la bitácora del equipo', () => {
  const { db, act, area } = fixture();
  const item = act('local-admin', 'equipment', null, { name: 'Servidor', inventory: 'SRV-1', type: 'Servidor', areaId: area.id, location: 'Site', cost: 1000, supplier: 'Proveedor original' });
  act('local-admin', 'equipment', item.id, { cost: 45000, supplier: 'Proveedor nuevo', notes: 'Cambio de rack' });
  const tech = visibleDatabase(db, 'tech', 'local');
  assert.equal(tech.equipment[0].cost, undefined); assert.equal(tech.equipment[0].supplier, undefined);
  assert.ok(!JSON.stringify(tech).includes('45000') && !JSON.stringify(tech).includes('Proveedor'));
  assert.ok(tech.events.some(e => e.resource === 'equipment' && /notes:/.test(e.detail)));
  const admin = visibleDatabase(db, 'local-admin', 'local');
  assert.ok(admin.events.some(e => e.resource === 'equipment' && /cost: 1000 → 45000/.test(e.detail)));
});

test('los mensajes avisan a los participantes en un solo aviso agrupado y no llenan la bitácora', () => {
  const { db, act, report, assign, inbox } = fixture();
  const ticket = report(); assign(ticket);
  const events = db.events.length;
  act('tech', 'tickets', ticket.id, { action: 'contact', message: 'Hola María, ¿estarás mañana?' });
  act('tech', 'tickets', ticket.id, { action: 'contact', message: 'Llevo el cargador de repuesto.' });
  const notice = inbox('maria').filter(n => n.kind === 'conversation');
  assert.equal(notice.length, 1); assert.equal(notice[0].count, 2);
  assert.equal(notice[0].title, '2 mensajes nuevos');
  assert.match(notice[0].detail, /tech: Llevo el cargador/);
  assert.equal(db.events.length, events);
  assert.equal(inbox('chief').filter(n => n.kind === 'conversation').length, 0);
  act('maria', 'tickets', ticket.id, { action: 'contact', message: 'Sí, aquí estaré.' });
  assert.equal(inbox('tech').filter(n => n.kind === 'conversation').length, 1);
  // Opening the request marks its notices as read, only for that person and ticket.
  const result = act('maria', 'notifications', 'read-all', { read: true, ticketId: ticket.id });
  assert.equal(result.updated, 2);
  assert.ok(inbox('maria').every(n => n.read));
  assert.ok(inbox('tech').some(n => !n.read));
  rejects(() => act('maria', 'notifications', 'read-all', { read: true, userId: 'tech' }), 422);
});

test('las notificaciones leídas antiguas se depuran y cada persona conserva las 100 más recientes', () => {
  const { db, act, report } = fixture();
  const ticket = report();
  db.notifications.push(...Array.from({ length: 130 }, (_, i) => ({ id: `n${i}`, userId: 'maria', ticketId: ticket.id, title: 'Aviso', detail: '', read: i < 20, createdAt: new Date(Date.parse('2026-08-01T00:00:00Z') + i * 3600000).toISOString() })));
  act('chief', 'tickets', ticket.id, { action: 'classify', category: 'Hardware', priority: 'Media' });
  const mine = db.notifications.filter(n => n.userId === 'maria');
  assert.equal(mine.length, 100);
  assert.ok(mine.every(n => !n.read));
});

test('la cuenta sin acceso recibe un código para cerrar la sesión en pantalla', () => {
  const { db } = fixture();
  assert.throws(() => visibleDatabase(db, 'nobody', 'local'), error => error.status === 403 && error.code === 'NO_ACCESS');
});
