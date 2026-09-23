import { randomUUID } from 'node:crypto';
import { collections, types, equipmentStates, priorities, criticalities, roles, defaults, permissionLabels, technicalFields, has, inArea, isPending } from './catalog.js';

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
export function emptyDatabase(local = false) {
  const db = Object.fromEntries(collections.map(key => [key, []]));
  db.meta = { version: 2, sequence: 0 };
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
export function canSeeTicket(user, ticket) {
  return ticket.requesterId === user.id || (ticket.assigneeId === user.id && has(user, 'tickets.work')) || (has(user, 'tickets.manage') && inArea(user, ticket.areaId));
}
export function visibleDatabase(db, uid, mode) {
  const user = actorFor(db, uid);
  const tickets = db.tickets.filter(t => canSeeTicket(user, t));
  const equipment = db.equipment.filter(e => ((has(user, 'inventory.read') || has(user, 'inventory.write')) && inArea(user, e.areaId)) || tickets.some(t => t.equipmentId === e.id && t.assigneeId === uid));
  const ticketIds = new Set(tickets.map(t => t.id));
  const equipmentIds = new Set(equipment.map(e => e.id));
  const areas = db.areas.filter(a => inArea(user, a.id) || tickets.some(t => t.areaId === a.id));
  return {
    me: user, meta: { mode }, areas, equipment, tickets,
    // Reporting only needs a minimal selector, not technical or financial data.
    equipmentOptions: db.equipment.filter(e => inArea(user, e.areaId) && e.status !== 'Dado de baja').map(({ id, name, inventory, areaId, location }) => ({ id, name, inventory, areaId, location })),
    users: user.role === 'admin' ? db.users : db.users.filter(u => u.id === uid || (has(user, 'tickets.manage') && u.active && has(u, 'tickets.work') && (u.scope === 'all' || u.areaIds.some(a => inArea(user, a))))).map(({ id, name, role, active, scope, areaIds, permissions }) => ({ id, name, role, active, scope, areaIds, permissions })),
    events: db.events.filter(e => user.role === 'admin' || (e.resource === 'tickets' && ticketIds.has(e.recordId)) || (e.resource === 'equipment' && equipmentIds.has(e.recordId))),
    notifications: db.notifications.filter(n => n.userId === uid && ticketIds.has(n.ticketId)),
  };
}
function addEvent(db, actor, resource, record, label, detail, now) {
  db.events.push({ id: randomUUID(), resource, recordId: record.id, label, detail, actorId: actor.id, actorName: actor.name, createdAt: now });
}
function notify(db, ticket, actor, label, now) {
  const recipients = new Set([ticket.requesterId, ticket.assigneeId, ...db.users.filter(u => u.active && has(u, 'tickets.manage') && inArea(u, ticket.areaId)).map(u => u.id)]);
  recipients.delete(''); recipients.delete(undefined); recipients.delete(actor.id);
  for (const userId of recipients) db.notifications.push({ id: randomUUID(), userId, ticketId: ticket.id, title: label, detail: `${ticket.code} · ${ticket.title}`, read: false, createdAt: now });
}
function rejectUnknown(input, allowed) { check(Object.keys(input).every(k => allowed.includes(k)), 'La solicitud contiene campos no permitidos.'); }
function validArea(db, id) { check(db.areas.some(a => a.id === id), 'Selecciona un área existente.'); }
function equipmentRecord(db, actor, input, previous) {
  const keys = ['name', 'inventory', 'type', 'status', 'criticality', 'areaId', 'location', 'building', 'floor', 'position', 'responsible', 'brand', 'model', 'serial', 'purchaseDate', 'warrantyUntil', 'supplier', 'cost', 'lastReview', 'nextReview', 'notes', 'specs', 'dependencyIds'];
  rejectUnknown(input, keys);
  const v = { ...previous, ...input };
  validArea(db, v.areaId); need(actor, 'inventory.write', v.areaId);
  const r = { areaId: v.areaId };
  for (const key of ['name', 'inventory', 'location']) r[key] = text(v[key], {name:'Nombre', inventory:'Número de inventario', location:'Ubicación'}[key], true, 200);
  for (const key of ['building', 'floor', 'position', 'responsible', 'brand', 'model', 'serial', 'supplier', 'notes']) r[key] = text(v[key], key);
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
  return r;
}
export function mutateDatabase(db, uid, resource, id, input, now = new Date().toISOString()) {
  const actor = actorFor(db, uid);
  check(input && typeof input === 'object' && !Array.isArray(input), 'Datos no válidos.');
  check(['areas', 'equipment', 'tickets', 'users', 'notifications'].includes(resource), 'Recurso no encontrado.', 404);
  const previous = id ? db[resource].find(r => r.id === id) : null;
  if (id) check(previous, 'Registro no encontrado.', 404);
  let record; let action = previous ? 'Registro actualizado' : 'Registro creado'; let detail = '';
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
    rejectUnknown(input, ['uid', 'name', 'email', 'role', 'active', 'scope', 'areaIds', 'permissions']);
    const v = { ...previous, ...input };
    const role = option(v.role, Object.keys(roles), 'Perfil');
    check(typeof v.active === 'boolean', 'Estado de usuario no válido.');
    const permissions = v.permissions ?? defaults[role];
    check(Array.isArray(permissions) && permissions.every(p => Object.hasOwn(permissionLabels, p)), 'Permisos no válidos.');
    const areaIds = v.areaIds || []; check(Array.isArray(areaIds) && areaIds.every(a => db.areas.some(row => row.id === a)), 'Áreas no válidas.');
    const scope = role === 'admin' ? 'all' : option(v.scope, ['all', 'areas'], 'Alcance');
    check(scope === 'all' || areaIds.length > 0, 'Selecciona al menos un área.');
    check(id !== actor.id, 'Pide a otro administrador que modifique tu acceso.', 403);
    const userId = previous?.id || text(v.uid, 'Identificador de usuario', true, 128);
    check(!/[\/]/.test(userId) && !['.', '..', '__proto__', 'constructor'].includes(userId), 'Identificador no válido.');
    check(previous || !db.users.some(u => u.id === userId), 'Esta cuenta ya tiene acceso.');
    check(!db.users.some(u => u.id !== userId && u.email && u.email === v.email), 'Ese correo ya está registrado.');
    if (previous && (!v.active || !permissions.includes('tickets.work') || scope !== previous.scope || JSON.stringify(areaIds) !== JSON.stringify(previous.areaIds))) {
      check(!db.tickets.some(t => t.assigneeId === id && isPending(t) && (!v.active || (role !== 'admin' && !permissions.includes('tickets.work')) || (scope === 'areas' && !areaIds.includes(t.areaId)))), 'Reasigna los trabajos activos antes de retirar este acceso.');
    }
    record = { id: userId, name: text(v.name, 'Nombre', true, 150), email: text(v.email, 'Correo', true, 254), role, active: v.active, scope, areaIds: [...new Set(areaIds)], permissions: [...new Set(permissions)] };
    action = previous ? 'Permisos actualizados' : 'Acceso registrado';
    detail = previous ? JSON.stringify({ before: previous, after: record }) : roles[role];
  }
  if (resource === 'tickets') {
    if (!previous) {
      rejectUnknown(input, ['title', 'description', 'areaId', 'equipmentId', 'location', 'impact']);
      need(actor, 'tickets.create', input.areaId); validArea(db, input.areaId);
      const equipmentId = text(input.equipmentId, 'Equipo');
      const equipment = db.equipment.find(e => e.id === equipmentId);
      check(!equipmentId || (equipment && equipment.areaId === input.areaId && equipment.status !== 'Dado de baja'), 'El equipo no pertenece al área o está dado de baja.');
      record = { title: text(input.title, 'Asunto', true, 180), description: text(input.description, 'Descripción', true), areaId: input.areaId, equipmentId, location: text(input.location || equipment?.location, 'Ubicación', true, 300), impact: text(input.impact, 'Impacto'), requesterId: uid, requesterName: actor.name, status: 'Reportado', priority: 'Sin definir', assigneeId: '', assigneeName: '', scheduledAt: '', estimatedMinutes: 0, workLogs: [], evaluations: [], resolution: '', waitReason: '', activeStartedAt: null, actualMinutes: 0 };
      action = 'Falla reportada'; detail = record.description;
    } else {
      check(canSeeTicket(actor, previous), 'Solicitud no encontrada.', 404);
      record = structuredClone(previous);
      const command = input.action;
      const allowed = { assign: ['assigneeId', 'priority', 'scheduledAt', 'estimatedMinutes'], start: [], wait: ['reason'], resolve: ['diagnosis', 'resolution'], accept: ['rating', 'comment'], reject: ['comment'], cancel: ['reason'] };
      check(Object.hasOwn(allowed, command), 'Acción no válida.'); rejectUnknown(input, ['action', ...allowed[command]]);
      const endWork = () => {
        if (record.activeStartedAt) {
          const minutes = Math.max(0, (Date.parse(now) - Date.parse(record.activeStartedAt)) / 60000);
          record.workLogs.push({ technicianId: record.assigneeId, startedAt: record.activeStartedAt, endedAt: now, minutes });
          record.actualMinutes = Math.round(record.workLogs.reduce((n, l) => n + l.minutes, 0) * 10) / 10;
          record.activeStartedAt = null;
        }
      };
      if (command === 'assign') {
        need(actor, 'tickets.manage', record.areaId);
        check(['Reportado', 'Asignado', 'En espera', 'Reabierto'].includes(record.status), 'Solo puedes asignar solicitudes que no estén en atención, revisión o cerradas.', 409);
        const technician = db.users.find(u => u.id === input.assigneeId && u.active);
        check(technician && has(technician, 'tickets.work') && inArea(technician, record.areaId), 'Selecciona una persona con permiso para atender esta área.');
        check(typeof input.scheduledAt === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(input.scheduledAt) && Number.isFinite(Date.parse(input.scheduledAt)), 'Define una fecha y hora válidas.');
        const minutes = Number(input.estimatedMinutes); check(Number.isInteger(minutes) && minutes > 0 && minutes <= 10080, 'La duración debe ser de 1 a 10080 minutos.');
        record.priority = option(input.priority, priorities, 'Prioridad');
        detail = `${record.assigneeName ? `Asignación anterior: ${record.assigneeName}. ` : ''}Responsable: ${technician.name}. Fecha: ${input.scheduledAt}. Estimación: ${minutes} min. Prioridad: ${record.priority}.`;
        Object.assign(record, { assigneeId: technician.id, assigneeName: technician.name, scheduledAt: new Date(input.scheduledAt).toISOString(), estimatedMinutes: minutes, status: 'Asignado', waitReason: '' });
        action = 'Trabajo asignado';
      }
      if (['start', 'wait', 'resolve'].includes(command)) {
        check(record.assigneeId === uid && has(actor, 'tickets.work') && inArea(actor, record.areaId), 'Solo la persona asignada puede registrar la atención.', 403);
        if (command === 'start') {
          check(['Asignado', 'Reabierto', 'En espera'].includes(record.status), 'Este trabajo no se puede iniciar en su estado actual.', 409);
          record.status = 'En atención'; record.activeStartedAt = now; record.waitReason = ''; action = 'Atención iniciada';
        } else {
          check(record.status === 'En atención', 'Inicia la atención antes de registrar este resultado.', 409);
          if (command === 'wait') { record.waitReason = text(input.reason, 'Motivo de espera', true); record.status = 'En espera'; action = 'Trabajo en espera'; detail = record.waitReason; }
          if (command === 'resolve') {
            record.diagnosis = text(input.diagnosis, 'Diagnóstico', true); record.resolution = text(input.resolution, 'Trabajo realizado', true);
            record.status = 'Pendiente de validación'; record.resolvedAt = now; action = 'Reparación enviada a revisión'; detail = `Diagnóstico: ${record.diagnosis}\nTrabajo: ${record.resolution}`;
          }
          endWork();
        }
      }
      if (['accept', 'reject'].includes(command)) {
        check(uid === record.requesterId, 'Solo quien reportó la falla puede validar el trabajo.', 403);
        check(record.status === 'Pendiente de validación', 'La reparación todavía no está pendiente de validación.', 409);
        const comment = text(input.comment, 'Comentario', true);
        const rating = command === 'accept' ? Number(input.rating) : null;
        check(command === 'reject' || (Number.isInteger(rating) && rating >= 1 && rating <= 5), 'Selecciona una calificación de 1 a 5.');
        record.evaluations.push({ id: randomUUID(), requesterId: uid, technicianId: record.assigneeId, accepted: command === 'accept', rating, comment, resolution: record.resolution, createdAt: now });
        record.status = command === 'accept' ? 'Cerrado' : 'Reabierto'; record.closedAt = command === 'accept' ? now : null;
        action = command === 'accept' ? 'Reparación aceptada' : 'Reparación devuelta'; detail = `${rating ? `${rating}/5 · ` : ''}${comment}`;
      }
      if (command === 'cancel') {
        need(actor, 'tickets.manage', record.areaId); check(isPending(record), 'Esta solicitud ya terminó.', 409);
        detail = text(input.reason, 'Motivo de cancelación', true); endWork(); record.status = 'Cancelado'; record.cancelReason = detail; action = 'Solicitud cancelada';
      }
    }
  }
  if (resource === 'notifications') {
    check(previous && previous.userId === uid, 'Notificación no encontrada.', 404);
    rejectUnknown(input, ['read']); check(input.read === true, 'Acción no válida.');
    previous.read = true; return previous;
  }
  record = { ...record, id: record.id || id || randomUUID(), createdAt: previous?.createdAt || now, updatedAt: now };
  if (resource === 'tickets') record.code = previous?.code || `SOL-${String(++db.meta.sequence).padStart(4, '0')}`;
  if (previous) db[resource][db[resource].findIndex(r => r.id === id)] = record; else db[resource].push(record);
  addEvent(db, actor, resource, record, action, detail, now);
  if (resource === 'tickets') notify(db, record, actor, action, now);
  return record;
}
