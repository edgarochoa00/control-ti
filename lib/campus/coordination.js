import { has, inArea } from './catalog.js';
import { assignmentIssue } from './support.js';

export class CoordinationError extends Error {
  constructor(message, status = 422) { super(message); this.status = status; }
}
const check = (condition, message, status = 422) => { if (!condition) throw new CoordinationError(message, status); };
const messageInput = (value, required) => {
  check(value === undefined || typeof value === 'string', 'Escribe un mensaje válido.');
  const message = (value || '').trim();
  check(!required || message.length > 0, 'Escribe un mensaje para el responsable del CI.');
  check(message.length <= 2000, 'El mensaje admite hasta 2000 caracteres.');
  return message;
};
const planningStates = ['Asignado', 'En espera', 'Reabierto'];
const contactStates = [...planningStates, 'En atención'];

export function responsibleForTicket(db, ticket) {
  const equipment = db.equipment?.find(item => item.id === ticket.equipmentId) || db.equipmentOptions?.find(item => item.id === ticket.equipmentId);
  if (!equipment?.responsibleId) return null;
  const user = db.users?.find(person => person.id === equipment.responsibleId);
  return user?.active && inArea(user, ticket.areaId) ? user : null;
}
export function canCoordinateAsResponsible(db, user, ticket) {
  return Boolean(user?.active && inArea(user, ticket.areaId) && responsibleForTicket(db, ticket)?.id === user.id);
}
export function canCoordinateAsTechnician(user, ticket) {
  return Boolean(has(user, 'tickets.work') && inArea(user, ticket.areaId) && ticket.assigneeId === user.id);
}
export function isCoordinationCurrent(db, ticket) {
  const coordination = ticket.coordination;
  if (!coordination || !['Propuesta', 'Confirmada', 'Rechazada'].includes(coordination.status)) return false;
  const responsible = responsibleForTicket(db, ticket);
  const expectedSchedule = coordination.status === 'Confirmada' ? coordination.scheduledAt : coordination.previousScheduledAt;
  return Boolean(responsible?.id === coordination.responsibleId && ticket.assigneeId === coordination.technicianId && canCoordinateAsTechnician(db.users?.find(user => user.id === coordination.technicianId), ticket) && Number(ticket.estimatedMinutes) === coordination.estimatedMinutes && Date.parse(ticket.scheduledAt) === Date.parse(expectedSchedule));
}
export function invalidateCoordination(ticket, now, reason = 'La asignación o programación cambió.') {
  if (!ticket.coordination || !['Propuesta', 'Confirmada'].includes(ticket.coordination.status)) return;
  ticket.coordination = { ...ticket.coordination, status: 'Invalidada', invalidatedAt: now, invalidationReason: reason };
}

// Runs against the cloned record in the domain transaction. Notifications and audit events
// are emitted by the caller only after all validations succeed.
export function applyCoordination(db, actor, ticket, command, input, now) {
  const allowed = { contact: ['message'], 'propose-time': ['scheduledAt', 'message'], 'respond-time': ['proposalId', 'accepted', 'message'] };
  check(Object.hasOwn(allowed, command), 'Acción de coordinación no válida.');
  check(input && typeof input === 'object' && !Array.isArray(input) && Object.keys(input).every(key => key === 'action' || allowed[command].includes(key)), 'La solicitud contiene campos no permitidos.');
  const responsible = responsibleForTicket(db, ticket);
  check(responsible, 'Vincula una cuenta activa como responsable del CI para coordinar la atención.', 409);
  const technician = db.users.find(person => person.id === ticket.assigneeId);
  check(canCoordinateAsTechnician(technician, ticket), 'Primero asigna un técnico con acceso al área.', 409);
  const asTechnician = canCoordinateAsTechnician(actor, ticket), asResponsible = canCoordinateAsResponsible(db, actor, ticket);
  check(asTechnician || asResponsible, 'Solo el técnico asignado y el responsable del CI pueden coordinar esta atención.', 403);
  check(contactStates.includes(ticket.status), 'La coordinación solo está disponible antes de terminar la atención.', 409);
  const log = { id: `${now}:${actor.id}:${(ticket.contactLog || []).length + 1}`, kind: command, actorId: actor.id, actorName: actor.name, createdAt: now, technicianId: technician.id, technicianName: technician.name, responsibleId: responsible.id, responsibleName: responsible.name };
  let label, detail;
  if (command === 'contact') {
    log.message = messageInput(input.message, true);
    label = 'Mensaje de coordinación registrado'; detail = `${actor.name} → ${asTechnician ? responsible.name : technician.name}: ${log.message}`;
  } else if (command === 'propose-time') {
    check(asTechnician, 'Solo el técnico asignado puede proponer la hora de atención.', 403);
    check(responsible.id !== actor.id, 'El técnico necesita un responsable del CI distinto para confirmar la atención.', 409);
    check(planningStates.includes(ticket.status), 'No se puede reprogramar una atención que ya está en curso.', 409);
    check(typeof input.scheduledAt === 'string' && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(input.scheduledAt) && Number.isFinite(Date.parse(input.scheduledAt)), 'Define una fecha y hora válidas.');
    check(Date.parse(input.scheduledAt) >= Date.parse(now), 'La hora propuesta no puede estar en el pasado.');
    const issue = assignmentIssue(db, technician, ticket, input.scheduledAt, ticket.estimatedMinutes);
    check(!issue, issue);
    log.message = messageInput(input.message, true);
    log.scheduledAt = new Date(input.scheduledAt).toISOString();
    log.proposalId = log.id;
    ticket.coordination = { proposalId: log.proposalId, status: 'Propuesta', technicianId: technician.id, technicianName: technician.name, responsibleId: responsible.id, responsibleName: responsible.name, scheduledAt: log.scheduledAt, previousScheduledAt: ticket.scheduledAt, estimatedMinutes: Number(ticket.estimatedMinutes), proposedAt: now, proposalMessage: log.message };
    label = 'Hora de atención propuesta'; detail = `${technician.name} propuso ${log.scheduledAt} a ${responsible.name}: ${log.message}`;
  } else {
    check(asResponsible && actor.id !== technician.id, 'Solo el responsable del CI puede confirmar la propuesta del técnico.', 403);
    check(planningStates.includes(ticket.status), 'La propuesta ya no se puede responder en este estado.', 409);
    check(ticket.coordination?.status === 'Propuesta' && isCoordinationCurrent(db, ticket) && input.proposalId === ticket.coordination.proposalId, 'La propuesta cambió o dejó de ser válida. Solicita una nueva hora al técnico.', 409);
    check(typeof input.accepted === 'boolean', 'Indica si puedes recibir al técnico en la hora propuesta.');
    log.message = messageInput(input.message, !input.accepted);
    log.proposalId = input.proposalId; log.accepted = input.accepted; log.scheduledAt = ticket.coordination.scheduledAt;
    if (input.accepted) {
      check(Date.parse(log.scheduledAt) >= Date.parse(now), 'La hora propuesta ya pasó. Solicita una nueva hora al técnico.', 409);
      const issue = assignmentIssue(db, technician, ticket, log.scheduledAt, ticket.estimatedMinutes);
      check(!issue, issue, 409);
      ticket.scheduledAt = log.scheduledAt;
    }
    ticket.coordination = { ...ticket.coordination, status: input.accepted ? 'Confirmada' : 'Rechazada', respondedAt: now, respondedBy: actor.id, responseMessage: log.message };
    label = input.accepted ? 'Hora de atención confirmada por responsable del CI' : 'Hora de atención rechazada por responsable del CI';
    detail = `${responsible.name} ${input.accepted ? 'confirmó' : 'rechazó'} ${log.scheduledAt}${log.message ? `: ${log.message}` : '.'}`;
  }
  ticket.contactLog = [...(ticket.contactLog || []), log];
  return { label, detail };
}
