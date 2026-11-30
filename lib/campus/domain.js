import { randomUUID, createHash } from 'node:crypto';
import { collections, types, equipmentStates, componentStates, rfcComponentStates, priorities, criticalities, roles, defaults, permissionLabels, technicalFields, has, inArea, isPending, isAwaitingReview, participatedInEvaluation, allowedPermission, canDecideRfc } from './catalog.js';
import { feedbackQuestions, feedbackAnswers } from './feedback.js';
import { initializeSupport, supportSettings, nextTicketCode, nextComponentCode, nextRfcCode, incidentCategories, assignmentIssue, assignmentCandidates, recordAssignmentRotation, lastAssignmentAt, formatWhen, endSentence } from './support.js';
import { configurationDirectory } from './configuration.js';
import { canInvestigate, problemStates, visibleProblems } from './problems.js';
import { applyCoordination, canCoordinateAsResponsible, responsibleForTicket, invalidateCoordination, visitCounterpart, isVisitConfirmed, proposeAssignedVisit, completeVisit } from './coordination.js';

export class CampusError extends Error {
  constructor(message, status = 422, code = '') { super(message); this.status = status; if (code) this.code = code; }
}
const fail = (message, status) => { throw new CampusError(message, status); };
const check = (condition, message, status = 422) => { if (!condition) fail(message, status); };
const text = (input, label, required = false, max = 4000) => {
  check(input === undefined || typeof input === 'string', `${label}: escribe un texto válido.`);
  const value = (input || '').trim();
  check(!required || value.length > 0, `${label} es obligatorio.`);
  check(value.length <= max, `${label}: máximo ${max} caracteres.`);
  return value;
};
const option = (input, allowed, label) => { check(allowed.includes(input), `${label}: opción no válida.`); return input; };
const date = (input, label) => {
  const value = text(input, label);
  check(!value || (/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value), `${label}: fecha no válida.`);
  return value;
};
const need = (user, permission, areaId) => check(has(user, permission) && (!areaId || inArea(user, areaId)), 'No tienes permiso para esta acción o área.', 403);
const integer = (value, label, min = 0, max = 10080) => {
  check((typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number.isInteger(Number(value)) && Number(value) >= min && Number(value) <= max, `${label}: usa un entero entre ${min} y ${max}.`);
  return Number(value);
};
const timeZone = value => {
  const zone = text(value, 'Zona horaria', true, 100);
  try { new Intl.DateTimeFormat('es', { timeZone: zone }); } catch { fail('Zona horaria no válida.'); }
  return zone;
};
const evaluationInput = input => {
  const comment = text(input.comment, 'Comentario', true);
  check(input.survey && typeof input.survey === 'object' && !Array.isArray(input.survey), 'Completa todos los puntos de la evaluación.');
  const survey = {};
  rejectUnknown(input.survey, feedbackQuestions.map(q => q.key));
  for (const question of feedbackQuestions) {
    const value = input.survey[question.key];
    check((typeof value === 'string' || typeof value === 'number') && question.options.some(o => o.value === String(value)), `Responde: ${question.label}`);
    survey[question.key] = value;
  }
  return { comment, survey };
};
export function emptyDatabase(local = false) {
  const db = Object.fromEntries(collections.map(key => [key, []]));
  db.meta = { version: 2, sequence: 0 };
  initializeSupport(db);
  if (local) db.users = [
    { id: 'local-admin', name: 'Administración de prueba', role: 'admin' },
    { id: 'local-technician', name: 'Técnico de prueba', role: 'technician' },
    { id: 'local-requester', name: 'Solicitante de prueba', role: 'requester' },
  ].map(u => ({ ...u, email: '', active: true, scope: 'all', areaIds: [], permissions: defaults[u.role] }));
  return db;
}
export function actorFor(db, uid) {
  const user = db.users.find(u => u.id === uid && u.active);
  if (!user) throw new CampusError('Tu cuenta no tiene acceso activo. Contacta al administrador.', 403, 'NO_ACCESS');
  return user;
}
const locationKey = location => JSON.stringify([location.areaId, location.name, location.building || '', location.floor || ''].map(value => value.trim().toLocaleLowerCase('es')));
function initializeConfiguration(db) {
  db.locations ??= [];
  for (const equipment of db.equipment) {
    if (!equipment.locationId && equipment.location && db.areas.some(area => area.id === equipment.areaId)) {
      const values = { name: equipment.location, areaId: equipment.areaId, building: equipment.building || '', floor: equipment.floor || '' };
      const key = locationKey(values);
      let location = db.locations.find(row => locationKey(row) === key);
      if (!location) {
        location = { ...values, id: `legacy-${createHash('sha256').update(key).digest('hex').slice(0, 24)}`, active: true, notes: '',
          createdAt: equipment.createdAt || '', updatedAt: equipment.updatedAt || '', migrated: true };
        db.locations.push(location);
      }
      equipment.locationId = location.id;
    }
    // A legacy name is preserved as text. Only an explicit account selection
    // grants a person access to the CI's incidents and coordination.
  }
}
export function canSeeTicket(user, ticket, db) {
  return ticket.requesterId === user.id || (ticket.assigneeId === user.id && has(user, 'tickets.work') && inArea(user, ticket.areaId)) || ((has(user, 'tickets.manage') || has(user, 'tickets.grade')) && inArea(user, ticket.areaId)) || (has(user, 'components.write') && Boolean(ticket.rfc) && inArea(user, ticket.areaId)) || Boolean(db && canCoordinateAsResponsible(db, user, ticket));
}
// The chief, area managers and administration supervise the whole record of a ticket.
const supervises = (user, ticket) => Boolean(ticket && (has(user, 'tickets.manage') || has(user, 'tickets.grade')) && inArea(user, ticket.areaId));
const workedOn = (user, ticket) => ticket.assigneeId === user.id || ticket.rfc?.technicianId === user.id || (ticket.evaluations || []).some(e => e.technicianId === user.id || e.contributorIds?.includes(user.id));
// People who only report (or own the CI) follow their request without the internal
// assignment rotation or the chief's grade, which is feedback for the technician.
function ticketFor(user, ticket) {
  if (supervises(user, ticket)) return ticket;
  const { assignmentHistory, ...visible } = ticket;
  if (workedOn(user, ticket)) return visible;
  const { knownError, ...publicDetails } = visible;
  return { ...publicDetails, evaluations: (ticket.evaluations || []).map(({ rating, gradeComment, gradedBy, gradedByName, gradedAt, ...evaluation }) => ({ ...evaluation, graded: rating != null })) };
}
function eventFor(user, event, ticketsById, purchaseVisible) {
  // Equipment edits list each changed field; cost and supplier stay with inventory editors.
  if (event.resource === 'equipment') return purchaseVisible.has(event.recordId) || !event.detail ? event : { ...event, detail: event.detail.split('\n').filter(line => !/^(cost|supplier):/.test(line)).join('\n') };
  if (event.resource !== 'tickets') return event;
  const ticket = ticketsById.get(event.recordId);
  if (supervises(user, ticket)) return event;
  if (event.label === 'Calificación del jefe de taller registrada' && !workedOn(user, ticket)) return null;
  if (event.label === 'Trabajo asignado') return { ...event, detail: `Atención asignada a ${event.technicianName || ticket.assigneeName}.` };
  return event;
}
export function visibleDatabase(db, uid, mode) {
  initializeSupport(db);
  initializeConfiguration(db);
  const user = actorFor(db, uid);
  const tickets = db.tickets.filter(t => canSeeTicket(user, t, db));
  const problems = visibleProblems(db, user);
  const problemTickets = canInvestigate(user) ? db.tickets.filter(t => inArea(user, t.areaId)).map(t => ({
    id: t.id, code: t.code, title: t.title, description: t.description, category: t.category, areaId: t.areaId,
    status: t.status, diagnosis: t.diagnosis || t.worksheet?.diagnosis || '', resolution: t.resolution || '',
  })) : [];
  const inventoryWriter = has(user, 'inventory.write');
  const componentWriter = has(user, 'components.write');
  const canReadComponents = componentWriter || inventoryWriter || has(user, 'inventory.read') || has(user, 'tickets.work') || has(user, 'tickets.manage') || has(user, 'tickets.grade');
  // Purchase cost and supplier are administrative data; the technical record is shared.
  const equipment = db.equipment.filter(e => (has(user, 'inventory.read') || inventoryWriter) && inArea(user, e.areaId)).map(e => inventoryWriter ? e : (({ cost, supplier, ...technical }) => technical)(e));
  const components = (db.components || []).filter(c => canReadComponents && (!c.areaId || inArea(user, c.areaId))).map(c => (componentWriter || inventoryWriter) ? c : (({ cost, supplier, ...technical }) => technical)(c));
  const purchaseVisible = new Set(inventoryWriter ? equipment.map(e => e.id) : []);
  const ticketIds = new Set(tickets.map(t => t.id));
  const ticketsById = new Map(tickets.map(t => [t.id, t]));
  const equipmentIds = new Set(equipment.map(e => e.id));
  const componentIds = new Set(components.map(c => c.id));
  const areas = db.areas.filter(a => inArea(user, a.id) || tickets.some(t => t.areaId === a.id));
  // Participants of visible tickets appear with their name only, so each side of the
  // conversation knows who reported, who attends and who owns the CI.
  const participantIds = new Set(tickets.flatMap(ticket => [ticket.requesterId, ticket.assigneeId, responsibleForTicket(db, ticket)?.id]).filter(Boolean));
  const manages = has(user, 'tickets.manage');
  const overlaps = person => person.scope === 'all' || (person.areaIds || []).some(areaId => inArea(user, areaId));
  const assignable = person => manages && person.active && has(person, 'tickets.work') && overlaps(person);
  const profile = ({ id, name, role, active, scope, areaIds, permissions, specialties, technicalProfile, availability }) => ({ id, name, role, active, scope, areaIds: areaIds || [], permissions: permissions || [], specialties: specialties || [], technicalProfile: technicalProfile || '', availability: availability || null });
  const participant = ({ id, name, role, active, scope, areaIds }) => ({ id, name, role, active, scope, areaIds: areaIds || [] });
  const visibleUsers = db.users.filter(person => person.id === uid || participantIds.has(person.id) || assignable(person));
  return {
    me: user, revision: db.meta?.revision || 0, meta: { mode, stale: Boolean(db.meta?.stale) }, areas, equipment, components, tickets: tickets.map(ticket => ticketFor(user, ticket)), problems, problemTickets, ...configurationDirectory(db, user, equipment),
    services: db.services.filter(s => s.active || user.role === 'admin'), settings: db.settings,
    // Reporting only needs a minimal selector, not technical or financial data.
    equipmentOptions: db.equipment.filter(e => (has(user, 'tickets.create') && inArea(user, e.areaId) && e.status !== 'Dado de baja') || tickets.some(ticket => ticket.equipmentId === e.id)).map(({ id, name, inventory, areaId, location, responsibleId }) => ({ id, name, inventory, areaId, location, ...(tickets.some(ticket => ticket.equipmentId === id) ? { responsibleId: responsibleId || '' } : {}) })),
    users: user.role === 'admin' ? db.users : visibleUsers.map(person => person.id === uid || assignable(person) ? profile(person) : participant(person)),
    assignmentTurns: manages ? db.users.filter(assignable).map(person => ({ technicianId: person.id, lastAssignedAt: lastAssignmentAt(db, person.id), loadMinutes: db.tickets.filter(ticket => ticket.assigneeId === person.id && isPending(ticket) && !isAwaitingReview(ticket)).reduce((minutes, ticket) => minutes + (Number(ticket.estimatedMinutes) || 0), 0) })) : [],
    events: db.events.filter(e => user.role === 'admin' || (e.resource === 'tickets' && ticketIds.has(e.recordId)) || (e.resource === 'equipment' && equipmentIds.has(e.recordId)) || (e.resource === 'components' && componentIds.has(e.recordId))).map(e => eventFor(user, e, ticketsById, purchaseVisible)).filter(Boolean),
    notifications: db.notifications.filter(n => n.userId === uid && ticketIds.has(n.ticketId)),
  };
}
function addEvent(db, actor, resource, record, label, detail, now, context = {}) {
  db.events.push({ id: randomUUID(), resource, recordId: record.id, label, detail, actorId: actor.id, actorName: actor.name, createdAt: now,
    ...(resource === 'tickets' ? { equipmentId: record.equipmentId || '', ticketCode: record.code || '', status: record.status || '',
      technicianId: record.assigneeId || '', technicianName: record.assigneeName || '', serviceName: record.service?.name || '' } : {}), ...context });
}
// Who runs the workshop for an area. Administration is notified only when no chief or
// area manager can receive the report, so its bell does not repeat every step.
function supervisorsOf(db, ticket) {
  const staff = db.users.filter(u => u.active && u.role !== 'admin' && (has(u, 'tickets.manage') || has(u, 'tickets.grade')) && inArea(u, ticket.areaId));
  return (staff.length ? staff : db.users.filter(u => u.active && u.role === 'admin' && has(u, 'tickets.manage'))).map(u => u.id);
}
const gradersOf = (db, ticket) => db.users.filter(u => has(u, 'tickets.grade') && inArea(u, ticket.areaId)).map(u => u.id);
// Each step notifies only the people who must act or who are directly involved.
function notify(db, ticket, actor, now, messages) {
  const sent = new Set([actor.id, '', undefined, null]);
  for (const [userId, title] of messages) {
    if (sent.has(userId) || !db.users.some(u => u.id === userId && u.active)) continue;
    sent.add(userId);
    db.notifications.push({ id: randomUUID(), userId, ticketId: ticket.id, title, detail: `${ticket.code} · ${ticket.title}`, read: false, createdAt: now });
  }
}
// Conversation notices are grouped per ticket while unread, instead of one per message.
function notifyConversation(db, ticket, actor, recipients, message, now) {
  const excerpt = message.length > 90 ? `${message.slice(0, 87)}…` : message;
  for (const userId of recipients) {
    if (userId === actor.id || !db.users.some(u => u.id === userId && u.active)) continue;
    const existing = db.notifications.find(n => n.userId === userId && n.ticketId === ticket.id && n.kind === 'conversation' && !n.read);
    if (existing) Object.assign(existing, { count: (existing.count || 1) + 1, title: `${(existing.count || 1) + 1} mensajes nuevos`, detail: `${ticket.code} · ${actor.name}: ${excerpt}`, createdAt: now });
    else db.notifications.push({ id: randomUUID(), userId, ticketId: ticket.id, kind: 'conversation', count: 1, title: `Mensaje de ${actor.name}`, detail: `${ticket.code} · ${excerpt}`, read: false, createdAt: now });
  }
}
// Read notices older than 45 days are removed and each person keeps the latest 100,
// so the collection stays small for every load.
function pruneNotifications(db, now) {
  const cutoff = Date.parse(now) - 45 * 86400000, perUser = new Map();
  db.notifications = db.notifications.filter(n => !(n.read && Date.parse(n.createdAt) < cutoff));
  for (const n of [...db.notifications].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) { const list = perUser.get(n.userId) || []; list.push(n); perUser.set(n.userId, list); }
  const removed = new Set([...perUser.values()].flatMap(list => list.slice(100)));
  if (removed.size) db.notifications = db.notifications.filter(n => !removed.has(n));
}
function rejectUnknown(input, allowed) { check(Object.keys(input).every(k => allowed.includes(k)), 'La solicitud contiene campos no permitidos.'); }
// Human-readable audit lines instead of raw JSON in the activity log.
function accessChanges(db, before, after) {
  const areas = person => person.scope === 'all' ? 'todas las áreas' : (person.areaIds || []).map(id => db.areas.find(a => a.id === id)?.name || 'área retirada').join(', ') || 'sin áreas';
  const lines = [];
  if (before.name !== after.name) lines.push(`Nombre: ${before.name} → ${after.name}`);
  if (before.role !== after.role) lines.push(`Perfil: ${roles[before.role] || before.role} → ${roles[after.role]}`);
  if (before.active !== after.active) lines.push(`Acceso: ${before.active ? 'activo' : 'desactivado'} → ${after.active ? 'activo' : 'desactivado'}`);
  if (areas(before) !== areas(after)) lines.push(`Alcance: ${areas(before)} → ${areas(after)}`);
  const added = after.permissions.filter(p => !(before.permissions || []).includes(p)), removed = (before.permissions || []).filter(p => !after.permissions.includes(p));
  if (added.length) lines.push(`Permisos agregados: ${added.map(p => permissionLabels[p] || p).join(', ')}`);
  if (removed.length) lines.push(`Permisos retirados: ${removed.map(p => permissionLabels[p] || p).join(', ')}`);
  if (JSON.stringify([before.specialties || [], before.technicalProfile || '', before.availability || null]) !== JSON.stringify([after.specialties, after.technicalProfile, after.availability])) lines.push('Perfil técnico u horario actualizado');
  return lines.join('\n') || 'Sin cambios en el acceso.';
}
const worksheetSummary = sheet => [sheet.diagnosis && `Diagnóstico: ${sheet.diagnosis}`, sheet.checks.length ? `Comprobaciones: ${sheet.checks.filter(c => c.done).length} de ${sheet.checks.length} completadas` : '', sheet.materials && `Materiales: ${sheet.materials}`, sheet.evidence && `Evidencias: ${sheet.evidence}`].filter(Boolean).join('\n') || 'Hoja de trabajo sin datos.';
function validArea(db, id) { check(db.areas.some(a => a.id === id), 'Selecciona un área existente.'); }
function equipmentRecord(db, actor, input, previous) {
  const keys = ['name', 'inventory', 'type', 'status', 'criticality', 'areaId', 'locationId', 'responsibleId', 'location', 'building', 'floor', 'position', 'responsible', 'brand', 'model', 'serial', 'purchaseDate', 'warrantyUntil', 'supplier', 'cost', 'lastReview', 'nextReview', 'notes', 'specs', 'dependencyIds', 'software', 'softwareNotes'];
  rejectUnknown(input, keys);
  const v = { ...previous, ...input };
  validArea(db, v.areaId); need(actor, 'inventory.write', v.areaId);
  const r = { areaId: v.areaId, locationId: text(v.locationId, 'Ubicación del catálogo', false, 128), responsibleId: text(v.responsibleId, 'Responsable del CI', false, 128) };
  const location = r.locationId ? db.locations.find(row => row.id === r.locationId) : null;
  check(!r.locationId || (location && location.areaId === r.areaId && (location.active || previous?.locationId === location.id)), 'Selecciona una ubicación activa del área del equipo.');
  for (const key of ['name', 'inventory', 'location']) r[key] = text(key === 'location' && location ? location.name : v[key], {name:'Nombre', inventory:'Número de inventario', location:'Ubicación'}[key], true, 200);
  for (const key of ['building', 'floor', 'position', 'responsible', 'brand', 'model', 'serial', 'supplier', 'notes']) r[key] = text(v[key], key);
  r.software = text(v.software, 'Software instalado');
  r.softwareNotes = text(v.softwareNotes, 'Configuración para trabajar con el software');
  if (location) { r.building = location.building; r.floor = location.floor; }
  if (r.responsibleId) {
    const responsible = db.users.find(user => user.id === r.responsibleId);
    check(responsible && inArea(responsible, r.areaId) && (responsible.active || previous?.responsibleId === responsible.id), 'Selecciona una cuenta activa con acceso al área como responsable del CI.');
    r.responsible = responsible.name;
  }
  r.type = option(v.type, types, 'Tipo'); r.status = option(v.status || 'En uso', equipmentStates, 'Estado'); r.criticality = option(v.criticality || 'Media', criticalities, 'Criticidad');
  for (const key of ['purchaseDate', 'warrantyUntil', 'lastReview', 'nextReview']) r[key] = date(v[key], key);
  check(!r.purchaseDate || !r.warrantyUntil || r.warrantyUntil >= r.purchaseDate, 'La garantía debe terminar después de la adquisición.');
  check(!r.lastReview || !r.nextReview || r.nextReview >= r.lastReview, 'La próxima revisión debe ser posterior a la última.');
  check(v.cost === undefined || v.cost === '' || ((typeof v.cost === 'string' || typeof v.cost === 'number') && Number.isFinite(Number(v.cost)) && Number(v.cost) >= 0), 'Costo no válido.');
  r.cost = v.cost === undefined || v.cost === '' ? '' : Number(v.cost);
  r.specs = {}; check(!v.specs || (typeof v.specs === 'object' && !Array.isArray(v.specs)), 'Características no válidas.');
  for (const [key, label] of technicalFields(r.type)) r.specs[key] = text(v.specs?.[key], label, false, 300);
  r.dependencyIds = v.dependencyIds || [];
  check(Array.isArray(r.dependencyIds) && r.dependencyIds.length <= 50 && r.dependencyIds.every(id => id !== previous?.id && db.equipment.some(e => e.id === id && inArea(actor, e.areaId))), 'Las dependencias deben ser equipos accesibles y distintos al actual.');
  r.dependencyIds = [...new Set(r.dependencyIds)];
  for (const key of ['inventory', 'serial']) check(!r[key] || !db.equipment.some(e => e.id !== previous?.id && e[key]?.toLowerCase() === r[key].toLowerCase()), `Ya existe un equipo con ese ${key === 'serial' ? 'número de serie' : 'número de inventario'}.`);
  if (previous && r.areaId !== previous.areaId) check(!db.tickets.some(t => t.equipmentId === previous.id && isPending(t)), 'Resuelve las solicitudes activas antes de trasladar el equipo de área.');
  if (!r.locationId) {
    const existing = db.locations.find(row => locationKey(row) === locationKey({ ...r, name: r.location }));
    check(!existing || existing.active || previous?.locationId === existing.id, 'Selecciona una ubicación activa del área del equipo.');
    if (existing) r.locationId = existing.id;
  }
  return r;
}
function componentRecord(db, actor, input, previous) {
  const keys = ['name', 'category', 'areaId', 'brand', 'model', 'serial', 'location', 'status', 'cost', 'supplier', 'notes'];
  rejectUnknown(input, keys);
  const v = { ...previous, ...input };
  const areaId = text(v.areaId ?? (actor.scope === 'areas' && actor.areaIds?.length === 1 ? actor.areaIds[0] : ''), 'Área', false, 128);
  if (areaId) { validArea(db, areaId); need(actor, 'components.write', areaId); }
  else { need(actor, 'components.write'); check(actor.scope === 'all', 'Selecciona un área para el componente.'); }
  const r = {
    name: text(v.name, 'Nombre del componente', true, 200),
    category: text(v.category || 'Hardware', 'Categoría', true, 100),
    areaId,
    brand: text(v.brand, 'Marca'),
    model: text(v.model, 'Modelo'),
    serial: text(v.serial, 'Número de serie'),
    location: text(v.location, 'Ubicación'),
    supplier: text(v.supplier, 'Proveedor'),
    notes: text(v.notes, 'Observaciones'),
    status: option(v.status || 'Disponible', componentStates, 'Estado'),
  };
  // A reserved or used component stays linked to its RFC until the chief decides.
  if (previous && rfcComponentStates.includes(previous.status)) {
    check(r.status === previous.status, 'Este componente está ligado a un RFC; su estado cambia con la decisión del jefe de taller.', 409);
    check(r.areaId === previous.areaId, 'Un componente ligado a un RFC no puede cambiar de área.', 409);
  }
  else check(!rfcComponentStates.includes(r.status), 'Los estados «Reservado en RFC» y «Reemplazado» se asignan desde el RFC.');
  check(v.cost === undefined || v.cost === '' || ((typeof v.cost === 'string' || typeof v.cost === 'number') && Number.isFinite(Number(v.cost)) && Number(v.cost) >= 0), 'Costo no válido.');
  r.cost = v.cost === undefined || v.cost === '' ? '' : Number(v.cost);
  check(!r.serial || !(db.components || []).some(c => c.id !== previous?.id && c.serial?.toLowerCase() === r.serial.toLowerCase()), 'Ya existe un componente con ese número de serie.');
  if (previous) {
    Object.assign(r, {
      code: previous.code, periodId: previous.periodId, periodLabel: previous.periodLabel, periodSequence: previous.periodSequence,
      createdBy: previous.createdBy, createdByName: previous.createdByName,
      usedInTicketId: previous.usedInTicketId || '', usedInTicketCode: previous.usedInTicketCode || '', usedInRfcCode: previous.usedInRfcCode || '',
      ...(previous.usedAt ? { usedAt: previous.usedAt } : {}),
      ...(previous.authorizedBy ? { authorizedBy: previous.authorizedBy, authorizedByName: previous.authorizedByName } : {}),
    });
  } else {
    Object.assign(r, { createdBy: actor.id, createdByName: actor.name, usedInTicketId: '', usedInTicketCode: '', usedInRfcCode: '' });
  }
  return r;
}
export function mutateDatabase(db, uid, resource, id, input, now = new Date().toISOString()) {
  initializeSupport(db);
  initializeConfiguration(db);
  const actor = actorFor(db, uid);
  check(input && typeof input === 'object' && !Array.isArray(input), 'Datos no válidos.');
  check(['areas', 'locations', 'equipment', 'components', 'tickets', 'problems', 'users', 'notifications', 'services', 'settings'].includes(resource), 'Recurso no encontrado.', 404);
  db.problems ??= [];
  if (resource === 'notifications' && id === 'read-all') {
    // Marks the person's unread notices, optionally only those of one ticket.
    rejectUnknown(input, ['read', 'ticketId']); check(input.read === true, 'Acción no válida.');
    check(input.ticketId === undefined || typeof input.ticketId === 'string', 'Solicitud no válida.');
    const marked = db.notifications.filter(n => n.userId === uid && !n.read && (!input.ticketId || n.ticketId === input.ticketId));
    for (const notification of marked) notification.read = true;
    return { updated: marked.length };
  }
  const previous = id ? db[resource].find(r => r.id === id) : null;
  if (id) check(previous, 'Registro no encontrado.', 404);
  let record; let action = previous ? 'Registro actualizado' : 'Registro creado'; let detail = '';
  // Ticket steps fill these: targeted notices, a grouped chat notice, and whether the
  // step belongs in the activity log (chat messages already live in the conversation).
  let messages = [], conversation = null, skipEvent = false;
  if (resource === 'problems') {
    need(actor, 'problems.manage', previous?.areaId);
    rejectUnknown(input, ['title', 'areaId', 'category', 'symptoms', 'rootCause', 'solution', 'status', 'ticketIds', 'version']);
    check(!previous || input.version === previous.version, 'El problema cambió. Actualiza la página antes de guardar.', 409);
    const values = { ...previous, ...input };
    validArea(db, values.areaId);
    need(actor, 'problems.manage', values.areaId);
    check(!previous || previous.areaId === values.areaId, 'El área del problema queda fija después de registrarlo.');
    const status = option(values.status || 'En investigación', problemStates, 'Estado');
    const publishing = status === 'Solución publicada';
    const ticketIds = values.ticketIds ?? [];
    check(Array.isArray(ticketIds) && ticketIds.length <= 100 && ticketIds.every(ticketId =>
      typeof ticketId === 'string' && db.tickets.some(ticket => ticket.id === ticketId && ticket.areaId === values.areaId)),
      'Selecciona hasta 100 incidencias de la misma área.');
    record = {
      title: text(values.title, 'Error o problema', true, 180),
      symptoms: text(values.symptoms, 'Síntomas', true),
      category: option(values.category, incidentCategories, 'Clasificación'),
      areaId: values.areaId, status, ticketIds: [...new Set(ticketIds)],
      rootCause: text(values.rootCause, 'Causa raíz', publishing),
      solution: text(values.solution, 'Solución', publishing),
      version: (previous?.version || 0) + 1, updatedBy: actor.id,
      investigatorId: previous?.investigatorId || actor.id,
      investigatorName: previous?.investigatorName || actor.name,
    };
    if (previous) record.code = previous.code;
    else {
      db.meta.problemSequence = (db.meta.problemSequence || 0) + 1;
      record.code = `PR-${String(db.meta.problemSequence).padStart(4, '0')}`;
    }
    action = previous ? 'Problema actualizado' : 'Problema registrado';
    detail = `${record.code} · ${status}`;
  }
  if (resource === 'locations') {
    need(actor, 'inventory.write', previous?.areaId);
    rejectUnknown(input, ['name', 'areaId', 'building', 'floor', 'notes', 'active']);
    const values = { ...previous, ...input };
    validArea(db, values.areaId); need(actor, 'inventory.write', values.areaId);
    check(values.active === undefined || typeof values.active === 'boolean', 'Estado de ubicación no válido.');
    record = { name: text(values.name, 'Ubicación', true, 200), areaId: values.areaId,
      building: text(values.building, 'Edificio', false, 200), floor: text(values.floor, 'Piso', false, 200), notes: text(values.notes, 'Observaciones'), active: values.active ?? true };
    check(!db.locations.some(row => row.id !== id && locationKey(row) === locationKey(record)), 'Ya existe esa ubicación en el área.');
    check(!previous || previous.areaId === record.areaId || !db.equipment.some(item => item.locationId === id), 'La ubicación está vinculada a equipos; no se puede cambiar de área.');
    action = previous ? 'Ubicación actualizada' : 'Ubicación registrada'; detail = `${record.name} · ${record.building}`;
  }
  if (resource === 'services') {
    check(actor.role === 'admin', 'Solo administración puede editar el catálogo.', 403);
    rejectUnknown(input, ['name', 'category', 'group', 'durationMinutes', 'description', 'active']);
    const v = { ...previous, ...input };
    check(v.active === undefined || typeof v.active === 'boolean', 'Estado del servicio no válido.');
    record = { name: text(v.name, 'Actividad', true, 180), category: option(v.category, incidentCategories, 'Categoría'), group: text(v.group, 'Grupo', false, 50), durationMinutes: integer(v.durationMinutes, 'Duración', 1), description: text(v.description, 'Descripción'), active: v.active ?? true };
    check(!db.services.some(s => s.id !== id && s.name.toLowerCase() === record.name.toLowerCase()), 'Ya existe esa actividad en el catálogo.');
    action = previous ? 'Servicio actualizado' : 'Servicio registrado'; detail = `${record.name} · ${record.durationMinutes} min`;
  }
  if (resource === 'settings') {
    check(actor.role === 'admin', 'Solo administración puede configurar el soporte.', 403);
    check(id === 'support', 'Configuración no encontrada.', 404);
    rejectUnknown(input, ['timeZone', 'secondPeriodStart', 'pauseResolutionOnWait', 'initialPriority', 'sla']);
    const v = { ...previous, ...input };
    check([7, 8].includes(Number(v.secondPeriodStart)), 'El segundo periodo empieza en julio o agosto.');
    check(typeof v.pauseResolutionOnWait === 'boolean', 'Define cómo se cuentan las esperas.');
    check(v.sla && typeof v.sla === 'object' && !Array.isArray(v.sla) && Object.keys(v.sla).length === priorities.length, 'Define los plazos de todas las prioridades.');
    const sla = {};
    for (const priority of priorities) {
      const policy = v.sla[priority]; check(policy && typeof policy === 'object' && !Array.isArray(policy), `Define los plazos de ${priority}.`);
      rejectUnknown(policy, ['responseMinutes', 'resolutionMinutes', 'criterion']);
      sla[priority] = { responseMinutes: integer(policy.responseMinutes, 'Primera respuesta', 1), resolutionMinutes: integer(policy.resolutionMinutes, 'Resolución'), criterion: text(policy.criterion, 'Criterio de prioridad', true, 500) };
    }
    record = { id: 'support', timeZone: timeZone(v.timeZone), secondPeriodStart: Number(v.secondPeriodStart), pauseResolutionOnWait: v.pauseResolutionOnWait, initialPriority: option(v.initialPriority || 'Media', priorities, 'Prioridad provisional'), sla };
    action = 'Configuración de soporte actualizada'; detail = JSON.stringify(record);
  }
  if (resource === 'areas') {
    need(actor, 'areas.write', previous?.id);
    check(actor.scope === 'all', 'Crear y administrar áreas requiere alcance de todas las áreas.', 403);
    rejectUnknown(input, ['name', 'building', 'responsible', 'notes']);
    const v = { ...previous, ...input };
    record = { name: text(v.name, 'Nombre del área', true, 150), building: text(v.building, 'Edificio', true, 150), responsible: text(v.responsible, 'Responsable'), notes: text(v.notes, 'Observaciones') };
    check(!db.areas.some(a => a.id !== id && a.name.toLowerCase() === record.name.toLowerCase()), 'Ya existe un área con ese nombre.');
  }
  if (resource === 'equipment') {
    need(actor, 'inventory.write', previous?.areaId);
    record = equipmentRecord(db, actor, input, previous);
    if (previous) detail = Object.keys(record).filter(k => JSON.stringify(record[k]) !== JSON.stringify(previous[k])).map(k => `${k}: ${JSON.stringify(previous[k] ?? '')} → ${JSON.stringify(record[k])}`).join('\n');
  }
  if (resource === 'components') {
    need(actor, 'components.write', previous?.areaId || undefined);
    record = componentRecord(db, actor, input, previous);
    if (!previous) Object.assign(record, nextComponentCode(db, now));
    action = previous ? 'Componente actualizado' : 'Componente registrado en almacén';
    detail = `${record.code} · ${record.name}`;
  }
  if (resource === 'users') {
    check(actor.role === 'admin', 'Solo administración puede gestionar accesos.', 403);
    rejectUnknown(input, ['uid', 'name', 'email', 'role', 'active', 'scope', 'areaIds', 'permissions', 'specialties', 'technicalProfile', 'availability']);
    const v = { ...previous, ...input };
    const role = option(v.role, Object.keys(roles), 'Perfil');
    check(typeof v.active === 'boolean', 'Estado de usuario no válido.');
    const requested = input.permissions ?? (previous && role === previous.role ? (previous.permissions || []).filter(p => allowedPermission(role, p)) : defaults[role]);
    check(Array.isArray(requested) && requested.every(p => Object.hasOwn(permissionLabels, p)), 'Permisos no válidos.');
    // Each profile has a fixed set of possible actions (for example, technicians do not report).
    const outside = role === 'admin' ? [] : requested.filter(p => !allowedPermission(role, p));
    check(!outside.length, `El perfil ${roles[role]} no puede recibir: ${outside.map(p => permissionLabels[p].toLowerCase()).join(', ')}.`);
    const permissions = role === 'admin' ? [...defaults.admin] : requested;
    const areaIds = v.areaIds || []; check(Array.isArray(areaIds) && areaIds.every(a => db.areas.some(row => row.id === a)), 'Áreas no válidas.');
    const scope = role === 'admin' ? 'all' : option(v.scope, ['all', 'areas'], 'Alcance');
    check(scope === 'all' || areaIds.length > 0, 'Selecciona al menos un área.');
    check(id !== actor.id, 'Pide a otro administrador que modifique tu acceso.', 403);
    const userId = previous?.id || text(v.uid, 'Identificador de usuario', true, 128);
    check(!/[\/]/.test(userId) && !['.', '..', '__proto__', 'constructor'].includes(userId), 'Identificador no válido.');
    check(previous || !db.users.some(u => u.id === userId), 'Esta cuenta ya tiene acceso.');
    check(!db.users.some(u => u.id !== userId && u.email && u.email === v.email), 'Ese correo ya está registrado.');
    const works = v.active && allowedPermission(role, 'tickets.work') && permissions.includes('tickets.work');
    if (previous && (!works || scope !== previous.scope || JSON.stringify(areaIds) !== JSON.stringify(previous.areaIds))) {
      check(!db.tickets.some(t => t.assigneeId === id && isPending(t) && !isAwaitingReview(t) && (!works || (scope === 'areas' && !areaIds.includes(t.areaId)))), 'Reasigna los trabajos activos antes de retirar este acceso.');
    }
    record = { id: userId, name: text(v.name, 'Nombre', true, 150), email: text(v.email, 'Correo', !(previous?.email === '' && previous.id.startsWith('local-')), 254), role, active: v.active, scope, areaIds: [...new Set(areaIds)], permissions: [...new Set(permissions)] };
    const specialties = v.specialties || [];
    check(Array.isArray(specialties) && specialties.every(s => incidentCategories.includes(s)), 'Especialidades no válidas.');
    record.specialties = [...new Set(specialties)]; record.technicalProfile = text(v.technicalProfile, 'Perfil técnico', false, 1000); record.availability = null;
    if (v.availability != null) {
      const a = v.availability; check(typeof a === 'object' && !Array.isArray(a), 'Horario no válido.');
      rejectUnknown(a, ['days', 'start', 'end', 'timeZone']);
      check(Array.isArray(a.days) && a.days.length > 0 && a.days.every(d => Number.isInteger(d) && d >= 0 && d <= 6), 'Selecciona los días de trabajo.');
      check(typeof a.start === 'string' && typeof a.end === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(a.start) && /^([01]\d|2[0-3]):[0-5]\d$/.test(a.end) && a.start < a.end, 'El horario debe terminar después de iniciar, dentro del mismo día.');
      record.availability = { days: [...new Set(a.days)], start: a.start, end: a.end, timeZone: timeZone(a.timeZone) };
    }
    if (previous) for (const ticket of db.tickets.filter(t => t.assigneeId === id && isPending(t) && !isAwaitingReview(t))) check(!assignmentIssue(db, record, ticket, ticket.scheduledAt, ticket.estimatedMinutes), 'Reasigna los trabajos que no cumplen el nuevo perfil u horario.');
    action = previous ? 'Permisos actualizados' : 'Acceso registrado';
    detail = previous ? accessChanges(db, previous, record) : roles[role];
  }
  if (resource === 'tickets') {
    if (!previous) {
      rejectUnknown(input, ['title', 'description', 'areaId', 'equipmentId', 'location', 'impact', 'contact', 'evidence']);
      need(actor, 'tickets.create', input.areaId); validArea(db, input.areaId);
      const equipmentId = text(input.equipmentId, 'Equipo');
      const equipment = db.equipment.find(e => e.id === equipmentId);
      check(!equipmentId || (equipment && equipment.areaId === input.areaId && equipment.status !== 'Dado de baja'), 'El equipo no pertenece al área o está dado de baja.');
      record = { title: text(input.title, 'Asunto', true, 180), description: text(input.description, 'Descripción', true), areaId: input.areaId, equipmentId, location: text(input.location || equipment?.location, 'Ubicación', true, 300), impact: text(input.impact, 'Impacto'), requesterId: uid, requesterName: actor.name, status: 'Reportado', priority: 'Sin definir', assigneeId: '', assigneeName: '', scheduledAt: '', estimatedMinutes: 0, workLogs: [], evaluations: [], resolution: '', waitReason: '', activeStartedAt: null, actualMinutes: 0 };
      Object.assign(record, { category: 'Sin clasificar', contact: text(input.contact, 'Contacto', false, 300), evidence: text(input.evidence, 'Evidencias'), worksheet: { diagnosis: '', checks: [], materials: '', evidence: '' }, slaPausedMinutes: 0, waitStartedAt: null });
      record.equipmentName = equipment?.name || '';
      const settings = supportSettings(db), initialPriority = settings.initialPriority || 'Media';
      record.slaPolicy = { ...settings.sla[initialPriority], pauseResolutionOnWait: settings.pauseResolutionOnWait, provisional: true, provisionalPriority: initialPriority };
      action = 'Falla reportada'; detail = record.description;
      messages = supervisorsOf(db, record).map(userId => [userId, 'Nuevo reporte por asignar']);
    } else {
      check(canSeeTicket(actor, previous, db), 'Solicitud no encontrada.', 404);
      record = structuredClone(previous);
      const command = input.action;
      // While the chief has not decided the RFC, the work cannot resume, change hands or be cancelled.
      const rfcPending = previous.rfc?.status === 'Pendiente de autorización';
      const classificationFields = ['category', 'priority', 'priorityReason'];
      const allowed = { contact: ['message'], 'propose-time': ['scheduledAt', 'message'], 'respond-time': ['proposalId', 'accepted', 'message'], classify: classificationFields, assign: ['assigneeId', 'scheduledAt', 'estimatedMinutes', 'serviceId', 'knownErrorId', ...classificationFields], worksheet: ['diagnosis', 'checks', 'materials', 'evidence'], start: ['presenceNote'], wait: ['reason'], resolve: ['diagnosis', 'resolution', 'serviceId'], 'request-rfc': ['componentId', 'reason', 'diagnosis', 'changeDescription', 'riskReason', 'urgency'], 'decide-rfc': ['approved', 'comment', 'reason', 'decisionNote'], 'authorize-rfc': ['approved', 'comment', 'reason', 'decisionNote'], 'reject-rfc': ['comment', 'reason', 'decisionNote'], release: ['comment'], evaluate: ['comment', 'survey'], rate: ['comment', 'survey'], accept: ['comment', 'survey'], grade: ['evaluationId', 'rating', 'comment'], reject: ['comment'], cancel: ['reason'] };
      check(Object.hasOwn(allowed, command), 'Acción no válida.'); rejectUnknown(input, ['action', ...allowed[command]]);
      const supervisors = () => supervisorsOf(db, record);
      if (['contact', 'propose-time', 'respond-time'].includes(command)) {
        try {
          const result = applyCoordination(db, actor, record, command, input, now); action = result.label; detail = result.detail;
          if (command === 'contact') { conversation = { recipients: result.recipients, message: record.contactLog.at(-1).message }; skipEvent = true; }
          else messages = result.recipients.map(userId => [userId, command === 'propose-time' ? `${actor.name} propone una visita: confirma si estarás` : result.label]);
        }
        catch (error) { if (Number.isInteger(error.status)) throw new CampusError(error.message, error.status); throw error; }
      }
      const endPause = () => {
        if (record.waitStartedAt) record.slaPausedMinutes = (record.slaPausedMinutes || 0) + Math.max(0, (Date.parse(now) - Date.parse(record.waitStartedAt)) / 60000);
        record.waitStartedAt = null;
      };
      const selectService = () => {
        if (!Object.hasOwn(input, 'serviceId')) return;
        if (!input.serviceId) { record.service = null; return; }
        if (record.service?.id === input.serviceId && (record.service.category === record.category || record.service.category === 'Otro')) return;
        const service = db.services.find(s => s.id === input.serviceId && s.active);
        check(service && (service.category === record.category || service.category === 'Otro'), 'El servicio no corresponde a la clasificación o está archivado.');
        record.service = { id: service.id, name: service.name, category: service.category, durationMinutes: service.durationMinutes };
      };
      const classify = () => {
        record.category = option(input.category || (incidentCategories.includes(record.category) ? record.category : 'Otro'), incidentCategories, 'Clasificación');
        const priority = option(input.priority, priorities, 'Prioridad');
        const settings = supportSettings(db);
        if (!record.slaPolicy || priority !== record.priority) record.slaPolicy = { ...settings.sla[priority], pauseResolutionOnWait: settings.pauseResolutionOnWait };
        record.priority = priority;
        if (record.service && ![record.category, 'Otro'].includes(record.service.category)) record.service = null;
        record.priorityReason = text(input.priorityReason ?? record.priorityReason ?? settings.sla[priority].criterion, 'Motivo de prioridad', true, 1000);
        record.respondedAt ||= db.events.filter(e => e.resource === 'tickets' && e.recordId === record.id && ['Trabajo asignado', 'Atención iniciada', 'Incidencia clasificada'].includes(e.label)).map(e => e.createdAt).sort()[0] || now;
        record.classifiedAt = now;
      };
      if (command === 'classify') {
        need(actor, 'tickets.manage', record.areaId);
        check(['Reportado', 'Asignado', 'En espera', 'Reabierto'].includes(record.status), 'Esta incidencia no se puede reclasificar en su estado actual.', 409);
        classify();
        if (record.category !== previous.category) delete record.knownError;
        if (record.assigneeId) check(!assignmentIssue(db, db.users.find(u => u.id === record.assigneeId), record, record.scheduledAt, record.estimatedMinutes), 'Reasigna antes de cambiar a una clasificación que no corresponde al técnico.');
        action = 'Incidencia clasificada'; detail = `${record.category} · ${record.priority} · ${record.priorityReason}`;
      }
      const endWork = () => {
        if (record.activeStartedAt) {
          const minutes = Math.max(0, (Date.parse(now) - Date.parse(record.activeStartedAt)) / 60000);
          record.workLogs.push({ technicianId: record.assigneeId, startedAt: record.activeStartedAt, endedAt: now, minutes });
          record.cycleActualMinutes = (record.cycleActualMinutes || 0) + minutes;
          record.actualMinutes = Math.round(record.workLogs.reduce((n, l) => n + l.minutes, 0) * 10) / 10;
          record.activeStartedAt = null;
        }
      };
      if (command === 'assign') {
        need(actor, 'tickets.manage', record.areaId);
        check(['Reportado', 'Asignado', 'En espera', 'Reabierto'].includes(record.status), 'Solo puedes asignar solicitudes que no estén en atención, revisión o cerradas.', 409);
        check(!rfcPending, 'Hay un RFC pendiente: el jefe de taller debe decidirlo antes de reasignar.', 409);
        classify();
        check(typeof input.scheduledAt === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(input.scheduledAt) && Number.isFinite(Date.parse(input.scheduledAt)), 'Define una fecha y hora válidas.');
        const minutes = integer(input.estimatedMinutes, 'Duración estimada', 1);
        // Whoever reported cannot attend (or validate) their own request.
        const candidates = assignmentCandidates(db, record, input.scheduledAt, minutes).filter(person => person.id !== record.requesterId);
        const technician = input.assigneeId === 'auto' ? candidates[0] : db.users.find(u => u.id === input.assigneeId && u.active);
        check(technician, 'No hay una persona disponible con permiso, especialidad y horario compatibles.');
        check(technician.id !== record.requesterId, 'Quien reportó la falla no puede atenderla. Elige a otra persona.');
        const issue = assignmentIssue(db, technician, record, input.scheduledAt, minutes); check(!issue, issue);
        const knownErrorId = text(input.knownErrorId, 'Error conocido', false, 128);
        const problem = knownErrorId && db.problems.find(entry => entry.id === knownErrorId && entry.status === 'Solución publicada' && entry.areaId === record.areaId && entry.category === record.category);
        check(!knownErrorId || problem, 'La solución elegida ya no está publicada para esta área y clasificación.', 409);
        if (problem) {
          const { id, code, title, rootCause, solution } = problem;
          record.knownError = { id, code, title, rootCause, solution };
        } else if (input.knownErrorId !== undefined || record.category !== previous.category) delete record.knownError;
        selectService();
        endPause();
        detail = `${record.assigneeName ? `Asignación anterior: ${record.assigneeName}. ` : ''}Responsable: ${technician.name}. Fecha: ${endSentence(formatWhen(db, input.scheduledAt))} Estimación: ${minutes} min. Prioridad: ${record.priority}.`;
        if (record.knownError) detail += ` Error conocido: \${record.knownError.code}.`;
        else if (input.knownErrorId === '') detail += ' Sin solución de la base vinculada.';
        const previousAssigneeId = record.assigneeId;
        // Same technician, time and duration: the visit already confirmed stays valid.
        const keepVisit = isVisitConfirmed(db, record) && previousAssigneeId === technician.id && Date.parse(record.scheduledAt) === Date.parse(input.scheduledAt) && Number(record.estimatedMinutes) === minutes;
        if (!keepVisit) invalidateCoordination(record, now);
        Object.assign(record, { assigneeId: technician.id, assigneeName: technician.name, scheduledAt: new Date(input.scheduledAt).toISOString(), estimatedMinutes: minutes, status: 'Asignado', waitReason: '' });
        const rotation = recordAssignmentRotation(db, record, technician, actor, now, { automatic: input.assigneeId === 'auto', candidates, previousAssigneeId });
        detail += ` Selección ${rotation.automatic ? 'por rotación' : 'manual'}; posición ${rotation.selectedRank} de ${rotation.candidateOrder.length}.`;
        action = 'Trabajo asignado';
        if (keepVisit) messages = [[technician.id, 'Se actualizó tu trabajo asignado']];
        else {
          // The assigned date is the first visit proposal for the person who must be on site.
          const counterpart = proposeAssignedVisit(db, record, actor, now);
          messages = [[technician.id, 'Nuevo trabajo asignado'], [record.requesterId, counterpart?.id === record.requesterId ? 'Tu reporte fue asignado: confirma la visita' : 'Tu reporte fue asignado'],
            ...(counterpart && counterpart.id !== record.requesterId ? [[counterpart.id, 'Confirma la visita del técnico']] : []),
            ...(previousAssigneeId && previousAssigneeId !== technician.id ? [[previousAssigneeId, 'Se reasignó un trabajo que tenías']] : [])];
        }
      }
      if (['start', 'wait', 'resolve', 'worksheet'].includes(command)) {
        check(record.assigneeId === uid && has(actor, 'tickets.work') && inArea(actor, record.areaId), 'Solo la persona asignada puede registrar la atención.', 403);
        if (command === 'worksheet') {
          check(['En atención', 'En espera'].includes(record.status), 'Inicia la atención antes de completar la hoja de trabajo.', 409);
          check(Array.isArray(input.checks) && input.checks.length <= 50, 'La hoja admite hasta 50 comprobaciones.');
          const checks = input.checks.map(c => { check(c && typeof c === 'object' && !Array.isArray(c), 'Comprobación no válida.'); rejectUnknown(c, ['label', 'done']); check(typeof c.done === 'boolean', 'Estado de comprobación no válido.'); return { label: text(c.label, 'Comprobación', true, 300), done: c.done }; });
          record.worksheet = { diagnosis: text(input.diagnosis, 'Diagnóstico'), checks, materials: text(input.materials, 'Materiales'), evidence: text(input.evidence, 'Evidencias'), updatedAt: now, technicianId: uid };
          record.diagnosis = record.worksheet.diagnosis; action = 'Hoja de trabajo actualizada'; detail = worksheetSummary(record.worksheet);
        } else if (command === 'start') {
          check(['Asignado', 'Reabierto', 'En espera'].includes(record.status), 'Este trabajo no se puede iniciar en su estado actual.', 409);
          check(!rfcPending, 'El trabajo espera la decisión del jefe de taller sobre el RFC.', 409);
          // Going on site requires that the person who reported confirmed the visit. If they
          // confirmed by phone or in person, the technician records how, for the chief to review.
          const counterpart = visitCounterpart(db, record), resuming = record.status === 'En espera';
          if (!resuming && counterpart && !isVisitConfirmed(db, record)) {
            const note = text(input.presenceNote, `Cómo confirmaste con ${counterpart.name} que te recibiría`, true, 500);
            record.contactLog = [...(record.contactLog || []), { id: `${now}:${uid}:${(record.contactLog || []).length + 1}`, kind: 'start-note', actorId: uid, actorName: actor.name, createdAt: now, message: note }];
            detail = `Inicio sin confirmación de visita en el sistema. ${note}`;
          } else check(input.presenceNote === undefined || typeof input.presenceNote === 'string', 'Nota no válida.');
          if (!resuming) completeVisit(record, now);
          endPause(); record.respondedAt ||= now;
          record.cycleStartedAt ||= now;
          record.cycleContributorIds = [...new Set([...(record.cycleContributorIds || []), uid])];
          record.status = 'En atención'; record.activeStartedAt = now; record.waitReason = ''; action = 'Atención iniciada';
          messages = [record.requesterId, responsibleForTicket(db, record)?.id].map(userId => [userId, resuming ? 'Se reanudó la atención' : 'El técnico inició la atención en sitio']);
        } else {
          check(record.status === 'En atención', 'Inicia la atención antes de registrar este resultado.', 409);
          if (command === 'wait') { record.waitReason = text(input.reason, 'Motivo de espera', true); record.status = 'En espera'; record.waitStartedAt = now; action = 'Trabajo en espera'; detail = record.waitReason; messages = [record.requesterId, ...supervisors()].map(userId => [userId, 'La atención quedó en espera']); }
          if (command === 'resolve') {
            record.diagnosis = text(input.diagnosis, 'Diagnóstico', true); record.resolution = text(input.resolution, 'Trabajo realizado', true);
            check(!(record.worksheet?.checks || []).some(c => !c.done), 'Completa las comprobaciones de la hoja de trabajo antes de entregar.');
            selectService();
            record.worksheet ||= { checks: [], materials: '', evidence: '' };
            record.worksheet.diagnosis ||= record.diagnosis;
            record.worksheet.updatedAt = now; record.worksheet.technicianId = uid;
            record.status = 'Pendiente de validación'; record.resolvedAt = now; action = 'Reparación enviada a revisión'; detail = `Diagnóstico: ${record.diagnosis}\nTrabajo: ${record.resolution}`;
            record.resolutionVersion = (record.resolutionVersion || 0) + 1;
            messages = [[record.requesterId, 'Revisa y confirma la reparación'], [responsibleForTicket(db, record)?.id, 'Se entregó la reparación de tu equipo']];
          }
          endWork();
        }
      }
      if (command === 'request-rfc') {
        check(record.assigneeId === uid && has(actor, 'tickets.work') && inArea(actor, record.areaId), 'Solo la persona asignada puede solicitar la reposición mediante RFC.', 403);
        check(record.status === 'En atención', 'Inicia la atención antes de solicitar una reposición mediante RFC.', 409);
        check(!record.rfc || record.rfc.status !== 'Pendiente de autorización', 'Ya existe una solicitud de cambio (RFC) pendiente de decisión.', 409);
        const componentId = text(input.componentId, 'Componente de almacén', true, 128);
        const component = (db.components || []).find(c => c.id === componentId);
        check(component, 'Componente no encontrado en almacén.', 404);
        check(!component.areaId || component.areaId === record.areaId, 'El componente no corresponde al área de la solicitud.', 403);
        check(component.status === 'Disponible', 'El componente seleccionado ya no está disponible en almacén.', 409);
        const reason = text(input.reason ?? input.changeDescription ?? input.diagnosis, 'Motivo del RFC', true, 2000);
        const diagnosis = text(input.diagnosis ?? record.diagnosis ?? record.worksheet?.diagnosis ?? reason, 'Diagnóstico', false, 2000);
        const riskReason = text(input.riskReason, 'Riesgo o justificación', false, 2000);
        const urgency = input.urgency !== undefined && input.urgency !== '' ? integer(input.urgency, 'Urgencia', 1, 10) : 5;
        endWork();
        const rfcMeta = nextRfcCode(db, now);
        const rfc = {
          id: randomUUID(),
          ...rfcMeta,
          ticketId: record.id,
          ticketCode: record.code,
          componentId: component.id,
          componentCode: component.code,
          componentName: component.name,
          technicianId: uid,
          technicianName: actor.name,
          reason,
          diagnosis,
          riskReason,
          urgency,
          status: 'Pendiente de autorización',
          createdAt: now,
          decidedAt: null,
          decidedBy: '',
          decidedByName: '',
          decisionComment: '',
        };
        record.rfc = rfc;
        record.rfcHistory = [...(record.rfcHistory || []), structuredClone(rfc)];
        if (diagnosis) {
          record.diagnosis = diagnosis;
          record.worksheet ||= { checks: [], materials: '', evidence: '' };
          record.worksheet.diagnosis ||= diagnosis;
        }
        Object.assign(component, { status: 'Reservado en RFC', usedInTicketId: record.id, usedInTicketCode: record.code, usedInRfcCode: rfc.code, updatedAt: now });
        record.status = 'En espera';
        record.waitStartedAt = now;
        record.waitReason = `RFC ${rfc.code}: reposición del componente ${component.code} (${component.name}) pendiente de decisión del jefe de taller.`;
        action = 'Solicitud de cambio (RFC) registrada';
        detail = `${rfc.code} · Componente: ${component.code} (${component.name}) · ${reason}`;
        messages = gradersOf(db, record).map(userId => [userId, `RFC ${rfc.code} pendiente de decisión`]);
      }
      if (['decide-rfc', 'authorize-rfc', 'reject-rfc'].includes(command)) {
        check(canDecideRfc(actor, record), 'Solo el jefe de taller puede decidir sobre una solicitud de cambio (RFC).', 403);
        check(record.rfc && record.rfc.status === 'Pendiente de autorización', 'No hay una solicitud de cambio (RFC) pendiente de decisión.', 409);
        const approved = command === 'authorize-rfc' && input.approved === undefined ? true : command === 'reject-rfc' ? false : input.approved;
        check(typeof approved === 'boolean', 'Indica si se autoriza o rechaza el RFC.');
        const decisionComment = text(input.decisionNote ?? input.comment ?? input.reason, 'Motivo de la decisión', true, 2000);
        const component = (db.components || []).find(c => c.id === record.rfc.componentId);
        check(component, 'El componente del RFC ya no existe en almacén.', 409);
        check(!component.areaId || component.areaId === record.areaId, 'El componente no corresponde al área de la solicitud.', 403);
        check(component.status === 'Reservado en RFC' && component.usedInTicketId === record.id && component.usedInRfcCode === record.rfc.code, 'La reserva del componente no corresponde a este RFC. Revisa el registro de almacén.', 409);
        Object.assign(record.rfc, {
          status: approved ? 'Autorizado' : 'Rechazado',
          approved,
          decidedAt: now,
          decidedBy: uid,
          decidedByName: actor.name,
          decisionComment,
        });
        if (record.rfcHistory?.length) {
          const idx = record.rfcHistory.findIndex(r => r.id === record.rfc.id);
          if (idx !== -1) record.rfcHistory[idx] = structuredClone(record.rfc);
        }
        if (component) {
          if (approved) {
            Object.assign(component, {
              status: 'Reemplazado',
              usedInTicketId: record.id,
              usedInTicketCode: record.code,
              usedInRfcCode: record.rfc.code,
              usedAt: now,
              authorizedBy: uid,
              authorizedByName: actor.name,
              updatedAt: now,
            });
            addEvent(db, actor, 'components', component, 'Componente repuesto mediante RFC', `${record.rfc.code} · Solicitud ${record.code} · Autorizado por ${actor.name}`, now);
          } else {
            Object.assign(component, { status: 'Disponible', usedInTicketId: '', usedInTicketCode: '', usedInRfcCode: '', updatedAt: now });
          }
        }
        endWork();
        endPause();
        record.status = 'Cerrado';
        record.closedAt = now;
        record.closedByRfc = true;
        record.workCompleted = false;
        record.workStatus = 'Registrado sin terminar';
        record.waitReason = '';
        record.resolvedAt = null;
        record.releasedAt = null;
        record.resolution = `Trabajo registrado sin terminar por RFC ${record.rfc.code} (${approved ? 'Autorizado' : 'Rechazado'} · ${record.rfc.componentCode} · ${record.rfc.componentName}). ${decisionComment}`;
        action = approved ? 'RFC autorizado por jefe de taller · Trabajo terminado sin completar' : 'RFC rechazado por jefe de taller · Trabajo terminado sin completar';
        detail = `${record.rfc.code} · Componente: ${record.rfc.componentCode} (${record.rfc.componentName}) · Técnico registrado: ${record.assigneeName} · ${decisionComment}`;
        messages = [
          [record.assigneeId, approved ? `RFC ${record.rfc.code} autorizado: el trabajo quedó registrado sin terminar` : `RFC ${record.rfc.code} rechazado: el trabajo quedó registrado sin terminar`],
          [record.requesterId, 'Tu solicitud finalizó por proceso de cambio (RFC)'],
          ...db.users.filter(u => u.active && has(u, 'components.write') && inArea(u, record.areaId)).map(u => [u.id, approved ? `Componente ${record.rfc.componentCode} autorizado en ${record.rfc.code}` : `RFC ${record.rfc.code} rechazado: componente ${record.rfc.componentCode} disponible`]),
        ];
      }
      const reopen = () => {
        record.status = 'Reabierto'; record.closedAt = null; record.releasedAt = null; record.releasedBy = ''; record.releaseComment = ''; record.resolvedAt = null;
        record.cycleStartedAt = null; record.cycleActualMinutes = 0;
        record.cycleContributorIds = [];
        record.worksheet = { ...(record.worksheet || {}), checks: (record.worksheet?.checks || []).map(c => ({ ...c, done: false })) };
        // A new visit must be agreed before the technician returns.
        invalidateCoordination(record, now, 'La falla continúa: acuerda una nueva visita.');
      };
      const evaluate = () => {
        check(!record.evaluations.some(e => e.survey && (e.resolutionVersion || 0) === (record.resolutionVersion || 0)), 'Esta atención ya tiene una evaluación.', 409);
        const feedback = evaluationInput(input), solved = feedback.survey.problemSolved === 'yes';
        const contributorIds = [...new Set([record.assigneeId, ...(record.cycleContributorIds || []), ...record.workLogs.filter(l => !record.cycleStartedAt || Date.parse(l.startedAt) >= Date.parse(record.cycleStartedAt)).map(l => l.technicianId)].filter(Boolean))];
        record.evaluations.push({ id: randomUUID(), requesterId: uid, requesterName: actor.name, technicianId: record.assigneeId, technicianName: record.assigneeName, contributorIds, accepted: solved, ...feedback, rating: null, resolution: record.resolution, resolutionVersion: record.resolutionVersion || 0, scheduledAt: record.scheduledAt, startedAt: record.cycleStartedAt || record.workLogs[0]?.startedAt || '', resolvedAt: record.resolvedAt || '', releasedAt: record.releasedAt || '', estimatedMinutes: record.estimatedMinutes, actualMinutes: Math.round((record.cycleActualMinutes ?? record.actualMinutes) * 10) / 10, createdAt: now });
        if (solved) { record.status = 'Pendiente de calificación'; record.closedAt = null; } else reopen();
        action = solved ? 'Evaluación del solicitante recibida' : 'Evaluación recibida: requiere otra revisión';
        detail = `${feedback.comment}\n${feedbackAnswers(feedback.survey).map(a => `${a.label} ${a.answer}`).join('\n')}`;
        messages = solved ? [...gradersOf(db, record).map(userId => [userId, 'Encuesta respondida: asigna la calificación']), [record.assigneeId, 'Quien reportó respondió la encuesta']]
          : [record.assigneeId, ...supervisors()].map(userId => [userId, 'La falla continúa: se reabrió la atención']);
      };
      if (['evaluate', 'rate'].includes(command)) {
        check(uid === record.requesterId, 'Solo quien reportó puede responder la evaluación.', 403);
        check(!record.closedByRfc, 'Un trabajo terminado mediante RFC no se evalúa ni se califica.', 409);
        const legacyAwaitingSurvey = record.status === 'Cerrado' && !record.closedByRfc && !record.evaluations.some(e => e.accepted && e.rating != null);
        check(record.status === 'Pendiente de evaluación' || legacyAwaitingSurvey, 'Libera la incidencia antes de responder la evaluación; una atención ya calificada no se vuelve a evaluar.', 409);
        evaluate();
      }
      if (command === 'grade') {
        need(actor, 'tickets.grade', record.areaId);
        check(!record.closedByRfc, 'Un trabajo terminado mediante RFC no se califica.', 409);
        const evaluation = record.evaluations.find(e => e.id === input.evaluationId && e.survey);
        check(evaluation, 'La persona que reportó todavía no ha respondido esta evaluación.', 409);
        check(!participatedInEvaluation(actor, evaluation, record), 'No puedes calificar una atención en la que participaste.', 403);
        check(evaluation.rating == null, 'Esta atención ya tiene una calificación del jefe de taller.', 409);
        const rating = integer(input.rating, 'Calificación', 1, 5), gradeComment = text(input.comment, 'Motivo de la calificación', true);
        Object.assign(evaluation, { rating, gradeComment, gradedBy: uid, gradedByName: actor.name, gradedAt: now });
        if (record.status === 'Pendiente de calificación' && evaluation.accepted && evaluation.resolutionVersion === (record.resolutionVersion || 0)) { record.status = 'Cerrado'; record.closedAt = now; }
        action = 'Calificación del jefe de taller registrada'; detail = `${rating}/5 · ${gradeComment}`;
        messages = [...new Set([evaluation.technicianId, ...(evaluation.contributorIds || [])])].map(userId => [userId, 'El jefe de taller calificó tu atención']);
      }
      if (['accept', 'reject', 'release'].includes(command)) {
        check(uid === record.requesterId, 'Solo quien reportó la falla puede validar el trabajo.', 403);
        check(record.status === 'Pendiente de validación', 'La reparación todavía no está pendiente de validación.', 409);
        const comment = text(input.comment, 'Comentario', true);
        if (command === 'reject') {
          record.evaluations.push({ id: randomUUID(), requesterId: uid, technicianId: record.assigneeId, accepted: false, rating: null, comment, resolution: record.resolution, resolutionVersion: record.resolutionVersion || 0, createdAt: now });
          reopen(); action = 'Reparación devuelta'; detail = comment;
          messages = [record.assigneeId, ...supervisors()].map(userId => [userId, 'La falla continúa: se reabrió la atención']);
        } else {
          record.status = 'Pendiente de evaluación'; record.closedAt = null; record.releasedAt = now; record.releasedBy = uid; record.releaseComment = comment;
          action = 'Incidencia liberada'; detail = comment;
          messages = [[record.assigneeId, `${actor.name} confirmó la reparación`]];
          if (command === 'accept') evaluate();
        }
      }
      if (command === 'cancel') {
        need(actor, 'tickets.manage', record.areaId); check(isPending(record), 'Esta solicitud ya terminó.', 409);
        check(!rfcPending, 'Hay un RFC pendiente: el jefe de taller debe decidirlo antes de cancelar la solicitud.', 409);
        detail = text(input.reason, 'Motivo de cancelación', true); endWork(); endPause(); record.status = 'Cancelado'; record.cancelReason = detail; action = 'Solicitud cancelada';
        messages = [record.requesterId, record.assigneeId].map(userId => [userId, 'Se canceló la solicitud']);
      }
    }
  }
  if (resource === 'notifications') {
    check(previous && previous.userId === uid, 'Notificación no encontrada.', 404);
    rejectUnknown(input, ['read']); check(input.read === true, 'Acción no válida.');
    previous.read = true; return previous;
  }
  record = { ...record, id: record.id || id || randomUUID(), createdAt: previous?.createdAt || now, updatedAt: now };
  if (resource === 'tickets' && !previous) Object.assign(record, nextTicketCode(db, now));
  if (previous) db[resource][db[resource].findIndex(r => r.id === id)] = record; else db[resource].push(record);
  if (resource === 'equipment') initializeConfiguration(db);
  if (resource === 'equipment' && previous && previous.responsibleId !== record.responsibleId) for (const ticket of db.tickets.filter(item => item.equipmentId === record.id && isPending(item))) {
    // The CI responsible only receives the visit when the reporter's account is no longer active.
    if (ticket.coordination?.counterpartId && ticket.coordination.counterpartId === previous.responsibleId) invalidateCoordination(ticket, now, 'Cambió el responsable del CI.');
    addEvent(db, actor, 'tickets', ticket, 'Responsable del CI actualizado', `${previous.responsible || 'Sin cuenta vinculada'} → ${record.responsible || 'Sin cuenta vinculada'}`, now);
    notify(db, ticket, actor, now, [[record.responsibleId, 'Eres responsable del equipo de esta solicitud'], [ticket.assigneeId, 'Cambió el responsable del equipo']]);
  }
  if (resource === 'locations' && previous) for (const equipment of db.equipment.filter(item => item.locationId === record.id)) {
    const before = [equipment.location, equipment.building, equipment.floor].filter(Boolean).join(' / ');
    Object.assign(equipment, { location: record.name, building: record.building, floor: record.floor, updatedAt: now });
    addEvent(db, actor, 'equipment', equipment, 'Ubicación del CI actualizada', `${before} → ${[record.name, record.building, record.floor].filter(Boolean).join(' / ')}`, now);
  }
  if (resource === 'users' && previous?.name !== record.name) for (const equipment of db.equipment.filter(item => item.responsibleId === record.id)) equipment.responsible = record.name;
  const graded = resource === 'tickets' && input.action === 'grade' ? record.evaluations.find(evaluation => evaluation.id === input.evaluationId) : null;
  if (resource === 'tickets' && input.action === 'accept') addEvent(db, actor, resource, record, 'Incidencia liberada', record.releaseComment, now);
  if (!skipEvent) addEvent(db, actor, resource, record, action, detail, now, graded ? { technicianId: graded.technicianId, technicianName: graded.technicianName } : {});
  if (resource === 'tickets') {
    if (conversation) notifyConversation(db, record, actor, conversation.recipients, conversation.message, now);
    else notify(db, record, actor, now, messages);
  }
  pruneNotifications(db, now);
  return record;
}
