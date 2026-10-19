import { randomUUID, createHash } from 'node:crypto';
import { collections, types, equipmentStates, priorities, criticalities, roles, defaults, permissionLabels, technicalFields, has, inArea, isPending, isAwaitingReview, participatedInEvaluation } from './catalog.js';
import { feedbackQuestions, feedbackAnswers } from './feedback.js';
import { initializeSupport, supportSettings, nextTicketCode, incidentCategories, assignmentIssue, assignmentCandidates, recordAssignmentRotation, lastAssignmentAt } from './support.js';
import { configurationDirectory } from './configuration.js';
import { applyCoordination, canCoordinateAsResponsible, responsibleForTicket, invalidateCoordination } from './coordination.js';

export class CampusError extends Error {
  constructor(message, status = 422) { super(message); this.status = status; }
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
  check(user, 'Tu cuenta no tiene acceso activo. Contacta al administrador.', 403);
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
  return ticket.requesterId === user.id || (ticket.assigneeId === user.id && has(user, 'tickets.work') && inArea(user, ticket.areaId)) || ((has(user, 'tickets.manage') || has(user, 'tickets.grade')) && inArea(user, ticket.areaId)) || Boolean(db && canCoordinateAsResponsible(db, user, ticket));
}
export function visibleDatabase(db, uid, mode) {
  initializeSupport(db);
  initializeConfiguration(db);
  const user = actorFor(db, uid);
  const tickets = db.tickets.filter(t => canSeeTicket(user, t, db));
  const equipment = db.equipment.filter(e => (has(user, 'inventory.read') || has(user, 'inventory.write')) && inArea(user, e.areaId));
  const ticketIds = new Set(tickets.map(t => t.id));
  const equipmentIds = new Set(equipment.map(e => e.id));
  const areas = db.areas.filter(a => inArea(user, a.id) || tickets.some(t => t.areaId === a.id));
  const responsibleIds = new Set(tickets.map(ticket => responsibleForTicket(db, ticket)?.id).filter(Boolean));
  const coordinationTechnicianIds = new Set(tickets.filter(ticket => responsibleForTicket(db, ticket)).map(ticket => ticket.assigneeId).filter(Boolean));
  const visibleUsers = db.users.filter(person => person.id === uid || responsibleIds.has(person.id)
    || coordinationTechnicianIds.has(person.id)
    || (has(user, 'tickets.manage') && person.active && has(person, 'tickets.work') && (person.scope === 'all' || (person.areaIds || []).some(areaId => inArea(user, areaId)))));
  return {
    me: user, meta: { mode }, areas, equipment, tickets, ...configurationDirectory(db, user, equipment),
    services: db.services.filter(s => s.active || user.role === 'admin'), settings: db.settings,
    // Reporting only needs a minimal selector, not technical or financial data.
    equipmentOptions: db.equipment.filter(e => (has(user, 'tickets.create') && inArea(user, e.areaId) && e.status !== 'Dado de baja') || tickets.some(ticket => ticket.equipmentId === e.id)).map(({ id, name, inventory, areaId, location, responsibleId }) => ({ id, name, inventory, areaId, location, ...(tickets.some(ticket => ticket.equipmentId === id) ? { responsibleId: responsibleId || '' } : {}) })),
    users: user.role === 'admin' ? db.users : visibleUsers.map(({ id, name, role, active, scope, areaIds, permissions, specialties, technicalProfile, availability }) => ({ id, name, role, active, scope, areaIds, permissions, specialties: specialties || [], technicalProfile: technicalProfile || '', availability: availability || null })),
    assignmentTurns: has(user, 'tickets.manage') ? visibleUsers.filter(person => has(person, 'tickets.work')).map(person => ({ technicianId: person.id, lastAssignedAt: lastAssignmentAt(db, person.id), loadMinutes: db.tickets.filter(ticket => ticket.assigneeId === person.id && isPending(ticket) && !isAwaitingReview(ticket)).reduce((minutes, ticket) => minutes + (Number(ticket.estimatedMinutes) || 0), 0) })) : [],
    events: db.events.filter(e => user.role === 'admin' || (e.resource === 'tickets' && ticketIds.has(e.recordId)) || (e.resource === 'equipment' && equipmentIds.has(e.recordId))),
    notifications: db.notifications.filter(n => n.userId === uid && ticketIds.has(n.ticketId)),
  };
}
function addEvent(db, actor, resource, record, label, detail, now, context = {}) {
  db.events.push({ id: randomUUID(), resource, recordId: record.id, label, detail, actorId: actor.id, actorName: actor.name, createdAt: now,
    ...(resource === 'tickets' ? { equipmentId: record.equipmentId || '', ticketCode: record.code || '', status: record.status || '',
      technicianId: record.assigneeId || '', technicianName: record.assigneeName || '', serviceName: record.service?.name || '' } : {}), ...context });
}
function notify(db, ticket, actor, label, now) {
  const recipients = new Set([ticket.requesterId, ticket.assigneeId, responsibleForTicket(db, ticket)?.id, ...db.users.filter(u => u.active && (has(u, 'tickets.manage') || has(u, 'tickets.grade')) && inArea(u, ticket.areaId)).map(u => u.id)]);
  recipients.delete(''); recipients.delete(undefined); recipients.delete(actor.id);
  for (const userId of recipients) db.notifications.push({ id: randomUUID(), userId, ticketId: ticket.id, title: label, detail: `${ticket.code} · ${ticket.title}`, read: false, createdAt: now });
}
function rejectUnknown(input, allowed) { check(Object.keys(input).every(k => allowed.includes(k)), 'La solicitud contiene campos no permitidos.'); }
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
export function mutateDatabase(db, uid, resource, id, input, now = new Date().toISOString()) {
  initializeSupport(db);
  initializeConfiguration(db);
  const actor = actorFor(db, uid);
  check(input && typeof input === 'object' && !Array.isArray(input), 'Datos no válidos.');
  check(['areas', 'locations', 'equipment', 'tickets', 'users', 'notifications', 'services', 'settings'].includes(resource), 'Recurso no encontrado.', 404);
  const previous = id ? db[resource].find(r => r.id === id) : null;
  if (id) check(previous, 'Registro no encontrado.', 404);
  let record; let action = previous ? 'Registro actualizado' : 'Registro creado'; let detail = '';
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
  if (resource === 'users') {
    check(actor.role === 'admin', 'Solo administración puede gestionar accesos.', 403);
    rejectUnknown(input, ['uid', 'name', 'email', 'role', 'active', 'scope', 'areaIds', 'permissions', 'specialties', 'technicalProfile', 'availability']);
    const v = { ...previous, ...input };
    const role = option(v.role, Object.keys(roles), 'Perfil');
    check(typeof v.active === 'boolean', 'Estado de usuario no válido.');
    const permissions = input.permissions ?? (previous && role === previous.role ? previous.permissions.filter(p => p !== 'tickets.grade' || role === 'chief') : defaults[role]);
    check(Array.isArray(permissions) && permissions.every(p => Object.hasOwn(permissionLabels, p)), 'Permisos no válidos.');
    check(role === 'chief' || !permissions.includes('tickets.grade'), 'Solo el perfil jefe de taller puede recibir el permiso de calificar.');
    const areaIds = v.areaIds || []; check(Array.isArray(areaIds) && areaIds.every(a => db.areas.some(row => row.id === a)), 'Áreas no válidas.');
    const scope = role === 'admin' ? 'all' : option(v.scope, ['all', 'areas'], 'Alcance');
    check(scope === 'all' || areaIds.length > 0, 'Selecciona al menos un área.');
    check(id !== actor.id, 'Pide a otro administrador que modifique tu acceso.', 403);
    const userId = previous?.id || text(v.uid, 'Identificador de usuario', true, 128);
    check(!/[\/]/.test(userId) && !['.', '..', '__proto__', 'constructor'].includes(userId), 'Identificador no válido.');
    check(previous || !db.users.some(u => u.id === userId), 'Esta cuenta ya tiene acceso.');
    check(!db.users.some(u => u.id !== userId && u.email && u.email === v.email), 'Ese correo ya está registrado.');
    if (previous && (!v.active || !permissions.includes('tickets.work') || scope !== previous.scope || JSON.stringify(areaIds) !== JSON.stringify(previous.areaIds))) {
      check(!db.tickets.some(t => t.assigneeId === id && isPending(t) && !isAwaitingReview(t) && (!v.active || (role !== 'admin' && !permissions.includes('tickets.work')) || (scope === 'areas' && !areaIds.includes(t.areaId)))), 'Reasigna los trabajos activos antes de retirar este acceso.');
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
    detail = previous ? JSON.stringify({ before: previous, after: record }) : roles[role];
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
    } else {
      check(canSeeTicket(actor, previous, db), 'Solicitud no encontrada.', 404);
      record = structuredClone(previous);
      const command = input.action;
      const classificationFields = ['category', 'priority', 'priorityReason'];
      const allowed = { contact: ['message'], 'propose-time': ['scheduledAt', 'message'], 'respond-time': ['proposalId', 'accepted', 'message'], classify: classificationFields, assign: ['assigneeId', 'scheduledAt', 'estimatedMinutes', 'serviceId', ...classificationFields], worksheet: ['diagnosis', 'checks', 'materials', 'evidence'], start: [], wait: ['reason'], resolve: ['diagnosis', 'resolution', 'serviceId'], release: ['comment'], evaluate: ['comment', 'survey'], rate: ['comment', 'survey'], accept: ['comment', 'survey'], grade: ['evaluationId', 'rating', 'comment'], reject: ['comment'], cancel: ['reason'] };
      check(Object.hasOwn(allowed, command), 'Acción no válida.'); rejectUnknown(input, ['action', ...allowed[command]]);
      if (['contact', 'propose-time', 'respond-time'].includes(command)) {
        try { const result = applyCoordination(db, actor, record, command, input, now); action = result.label; detail = result.detail; }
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
        classify();
        check(typeof input.scheduledAt === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(input.scheduledAt) && Number.isFinite(Date.parse(input.scheduledAt)), 'Define una fecha y hora válidas.');
        const minutes = integer(input.estimatedMinutes, 'Duración estimada', 1);
        const candidates = assignmentCandidates(db, record, input.scheduledAt, minutes);
        const technician = input.assigneeId === 'auto' ? candidates[0] : db.users.find(u => u.id === input.assigneeId && u.active);
        check(technician, 'No hay una persona disponible con permiso, especialidad y horario compatibles.');
        const issue = assignmentIssue(db, technician, record, input.scheduledAt, minutes); check(!issue, issue);
        selectService();
        endPause();
        detail = `${record.assigneeName ? `Asignación anterior: ${record.assigneeName}. ` : ''}Responsable: ${technician.name}. Fecha: ${input.scheduledAt}. Estimación: ${minutes} min. Prioridad: ${record.priority}.`;
        const previousAssigneeId = record.assigneeId;
        invalidateCoordination(record, now);
        Object.assign(record, { assigneeId: technician.id, assigneeName: technician.name, scheduledAt: new Date(input.scheduledAt).toISOString(), estimatedMinutes: minutes, status: 'Asignado', waitReason: '' });
        const rotation = recordAssignmentRotation(db, record, technician, actor, now, { automatic: input.assigneeId === 'auto', candidates, previousAssigneeId });
        detail += ` Selección ${rotation.automatic ? 'por rotación' : 'manual'}; posición ${rotation.selectedRank} de ${rotation.candidateOrder.length}.`;
        action = 'Trabajo asignado';
      }
      if (['start', 'wait', 'resolve', 'worksheet'].includes(command)) {
        check(record.assigneeId === uid && has(actor, 'tickets.work') && inArea(actor, record.areaId), 'Solo la persona asignada puede registrar la atención.', 403);
        if (command === 'worksheet') {
          check(['En atención', 'En espera'].includes(record.status), 'Inicia la atención antes de completar la hoja de trabajo.', 409);
          check(Array.isArray(input.checks) && input.checks.length <= 50, 'La hoja admite hasta 50 comprobaciones.');
          const checks = input.checks.map(c => { check(c && typeof c === 'object' && !Array.isArray(c), 'Comprobación no válida.'); rejectUnknown(c, ['label', 'done']); check(typeof c.done === 'boolean', 'Estado de comprobación no válido.'); return { label: text(c.label, 'Comprobación', true, 300), done: c.done }; });
          record.worksheet = { diagnosis: text(input.diagnosis, 'Diagnóstico'), checks, materials: text(input.materials, 'Materiales'), evidence: text(input.evidence, 'Evidencias'), updatedAt: now, technicianId: uid };
          record.diagnosis = record.worksheet.diagnosis; action = 'Hoja de trabajo actualizada'; detail = JSON.stringify(record.worksheet);
        } else if (command === 'start') {
          check(['Asignado', 'Reabierto', 'En espera'].includes(record.status), 'Este trabajo no se puede iniciar en su estado actual.', 409);
          endPause(); record.respondedAt ||= now;
          record.cycleStartedAt ||= now;
          record.cycleContributorIds = [...new Set([...(record.cycleContributorIds || []), uid])];
          record.status = 'En atención'; record.activeStartedAt = now; record.waitReason = ''; action = 'Atención iniciada';
        } else {
          check(record.status === 'En atención', 'Inicia la atención antes de registrar este resultado.', 409);
          if (command === 'wait') { record.waitReason = text(input.reason, 'Motivo de espera', true); record.status = 'En espera'; record.waitStartedAt = now; action = 'Trabajo en espera'; detail = record.waitReason; }
          if (command === 'resolve') {
            record.diagnosis = text(input.diagnosis, 'Diagnóstico', true); record.resolution = text(input.resolution, 'Trabajo realizado', true);
            check(!(record.worksheet?.checks || []).some(c => !c.done), 'Completa las comprobaciones de la hoja de trabajo antes de entregar.');
            selectService();
            record.worksheet ||= { checks: [], materials: '', evidence: '' };
            record.worksheet.diagnosis = record.diagnosis;
            record.worksheet.updatedAt = now; record.worksheet.technicianId = uid;
            record.status = 'Pendiente de validación'; record.resolvedAt = now; action = 'Reparación enviada a revisión'; detail = `Diagnóstico: ${record.diagnosis}\nTrabajo: ${record.resolution}`;
            record.resolutionVersion = (record.resolutionVersion || 0) + 1;
          }
          endWork();
        }
      }
      const reopen = () => {
        record.status = 'Reabierto'; record.closedAt = null; record.releasedAt = null; record.releasedBy = ''; record.releaseComment = ''; record.resolvedAt = null;
        record.cycleStartedAt = null; record.cycleActualMinutes = 0;
        record.cycleContributorIds = [];
        record.worksheet = { ...(record.worksheet || {}), checks: (record.worksheet?.checks || []).map(c => ({ ...c, done: false })) };
      };
      const evaluate = () => {
        check(!record.evaluations.some(e => e.survey && (e.resolutionVersion || 0) === (record.resolutionVersion || 0)), 'Esta atención ya tiene una evaluación.', 409);
        const feedback = evaluationInput(input), solved = feedback.survey.problemSolved === 'yes';
        const contributorIds = [...new Set([record.assigneeId, ...(record.cycleContributorIds || []), ...record.workLogs.filter(l => !record.cycleStartedAt || Date.parse(l.startedAt) >= Date.parse(record.cycleStartedAt)).map(l => l.technicianId)].filter(Boolean))];
        record.evaluations.push({ id: randomUUID(), requesterId: uid, requesterName: actor.name, technicianId: record.assigneeId, technicianName: record.assigneeName, contributorIds, accepted: solved, ...feedback, rating: null, resolution: record.resolution, resolutionVersion: record.resolutionVersion || 0, scheduledAt: record.scheduledAt, startedAt: record.cycleStartedAt || record.workLogs[0]?.startedAt || '', resolvedAt: record.resolvedAt || '', releasedAt: record.releasedAt || '', estimatedMinutes: record.estimatedMinutes, actualMinutes: Math.round((record.cycleActualMinutes ?? record.actualMinutes) * 10) / 10, createdAt: now });
        if (solved) { record.status = 'Pendiente de calificación'; record.closedAt = null; } else reopen();
        action = solved ? 'Evaluación del solicitante recibida' : 'Evaluación recibida: requiere otra revisión';
        detail = `${feedback.comment}\n${feedbackAnswers(feedback.survey).map(a => `${a.label} ${a.answer}`).join('\n')}`;
      };
      if (['evaluate', 'rate'].includes(command)) {
        check(uid === record.requesterId, 'Solo quien reportó puede responder la evaluación.', 403);
        const legacyAwaitingSurvey = record.status === 'Cerrado' && !record.evaluations.some(e => e.accepted && e.rating != null);
        check(record.status === 'Pendiente de evaluación' || legacyAwaitingSurvey, 'Libera la incidencia antes de responder la evaluación; una atención ya calificada no se vuelve a evaluar.', 409);
        evaluate();
      }
      if (command === 'grade') {
        need(actor, 'tickets.grade', record.areaId);
        const evaluation = record.evaluations.find(e => e.id === input.evaluationId && e.survey);
        check(evaluation, 'La persona que reportó todavía no ha respondido esta evaluación.', 409);
        check(!participatedInEvaluation(actor, evaluation, record), 'No puedes calificar una atención en la que participaste.', 403);
        check(evaluation.rating == null, 'Esta atención ya tiene una calificación del jefe de taller.', 409);
        const rating = integer(input.rating, 'Calificación', 1, 5), gradeComment = text(input.comment, 'Motivo de la calificación', true);
        Object.assign(evaluation, { rating, gradeComment, gradedBy: uid, gradedByName: actor.name, gradedAt: now });
        if (record.status === 'Pendiente de calificación' && evaluation.accepted && evaluation.resolutionVersion === (record.resolutionVersion || 0)) { record.status = 'Cerrado'; record.closedAt = now; }
        action = 'Calificación del jefe de taller registrada'; detail = `${rating}/5 · ${gradeComment}`;
      }
      if (['accept', 'reject', 'release'].includes(command)) {
        check(uid === record.requesterId, 'Solo quien reportó la falla puede validar el trabajo.', 403);
        check(record.status === 'Pendiente de validación', 'La reparación todavía no está pendiente de validación.', 409);
        const comment = text(input.comment, 'Comentario', true);
        if (command === 'reject') {
          record.evaluations.push({ id: randomUUID(), requesterId: uid, technicianId: record.assigneeId, accepted: false, rating: null, comment, resolution: record.resolution, resolutionVersion: record.resolutionVersion || 0, createdAt: now });
          reopen(); action = 'Reparación devuelta'; detail = comment;
        } else {
          record.status = 'Pendiente de evaluación'; record.closedAt = null; record.releasedAt = now; record.releasedBy = uid; record.releaseComment = comment;
          action = 'Incidencia liberada'; detail = comment;
          if (command === 'accept') evaluate();
        }
      }
      if (command === 'cancel') {
        need(actor, 'tickets.manage', record.areaId); check(isPending(record), 'Esta solicitud ya terminó.', 409);
        detail = text(input.reason, 'Motivo de cancelación', true); endWork(); endPause(); record.status = 'Cancelado'; record.cancelReason = detail; action = 'Solicitud cancelada';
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
    invalidateCoordination(ticket, now, 'Cambió el responsable del CI.');
    addEvent(db, actor, 'tickets', ticket, 'Responsable del CI actualizado', `${previous.responsible || 'Sin cuenta vinculada'} → ${record.responsible || 'Sin cuenta vinculada'}`, now);
    notify(db, ticket, actor, 'Responsable del CI actualizado', now);
  }
  if (resource === 'locations' && previous) for (const equipment of db.equipment.filter(item => item.locationId === record.id)) {
    const before = [equipment.location, equipment.building, equipment.floor].filter(Boolean).join(' / ');
    Object.assign(equipment, { location: record.name, building: record.building, floor: record.floor, updatedAt: now });
    addEvent(db, actor, 'equipment', equipment, 'Ubicación del CI actualizada', `${before} → ${[record.name, record.building, record.floor].filter(Boolean).join(' / ')}`, now);
  }
  if (resource === 'users' && previous?.name !== record.name) for (const equipment of db.equipment.filter(item => item.responsibleId === record.id)) equipment.responsible = record.name;
  const graded = resource === 'tickets' && input.action === 'grade' ? record.evaluations.find(evaluation => evaluation.id === input.evaluationId) : null;
  if (resource === 'tickets' && input.action === 'accept') addEvent(db, actor, resource, record, 'Incidencia liberada', record.releaseComment, now);
  addEvent(db, actor, resource, record, action, detail, now, graded ? { technicianId: graded.technicianId, technicianName: graded.technicianName } : {});
  if (resource === 'tickets') notify(db, record, actor, action, now);
  return record;
}
