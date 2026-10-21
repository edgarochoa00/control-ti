import { has, inArea } from './catalog.js';
import { assignmentIssue, formatWhen, endSentence } from './support.js';

export class CoordinationError extends Error {
  constructor(message, status = 422) { super(message); this.status = status; }
}
const check = (condition, message, status = 422) => { if (!condition) throw new CoordinationError(message, status); };
export const MAX_CONVERSATION = 200;
const messageInput = (value, required) => {
  check(value === undefined || typeof value === 'string', 'Escribe un mensaje válido.');
  const message = (value || '').trim();
  check(!required || message.length > 0, 'Escribe un mensaje.');
  check(message.length <= 1000, 'El mensaje admite hasta 1000 caracteres.');
  return message;
};
// The visit can be planned while nobody is working on site; the conversation stays
// open until the person who reported confirms that the repair works.
export const planningStates = ['Asignado', 'En espera', 'Reabierto'];
export const conversationStates = ['Asignado', 'En atención', 'En espera', 'Reabierto', 'Pendiente de validación'];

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
// Who must be on site: the person who reported. If that account is no longer
// active, the CI responsible receives the technician instead.
export function visitCounterpart(db, ticket) {
  const requester = db.users?.find(person => person.id === ticket.requesterId);
  if (requester?.active && requester.id !== ticket.assigneeId) return requester;
  const responsible = responsibleForTicket(db, ticket);
  return responsible && responsible.id !== ticket.assigneeId ? responsible : null;
}
export function canJoinConversation(db, user, ticket) {
  return Boolean(user?.active && (canCoordinateAsTechnician(user, ticket) || ticket.requesterId === user.id || canCoordinateAsResponsible(db, user, ticket)));
}
// People who receive conversation notices, except the author.
export function conversationRecipients(db, ticket, authorId) {
  return [...new Set([ticket.assigneeId, ticket.requesterId, responsibleForTicket(db, ticket)?.id])].filter(id => id && id !== authorId);
}
export function isCoordinationCurrent(db, ticket) {
  const coordination = ticket.coordination;
  if (!coordination || !['Propuesta', 'Confirmada', 'Rechazada'].includes(coordination.status)) return false;
  const counterpart = visitCounterpart(db, ticket);
  const expectedSchedule = coordination.status === 'Confirmada' ? coordination.scheduledAt : coordination.previousScheduledAt;
  return Boolean(counterpart && counterpart.id === coordination.counterpartId && ticket.assigneeId === coordination.technicianId && Number(ticket.estimatedMinutes) === coordination.estimatedMinutes && Date.parse(ticket.scheduledAt) === Date.parse(expectedSchedule));
}
export const isVisitConfirmed = (db, ticket) => ticket.coordination?.status === 'Confirmada' && isCoordinationCurrent(db, ticket);
// Summary used by every screen so all roles read the same visit status.
// `expired`: the proposed time already passed without an answer.
export function visitState(db, ticket, now = Date.now()) {
  const counterpart = visitCounterpart(db, ticket), coordination = ticket.coordination, current = isCoordinationCurrent(db, ticket);
  const status = !ticket.assigneeId || !counterpart ? 'none' : current ? { Propuesta: 'proposed', Confirmada: 'confirmed', Rechazada: 'declined' }[coordination.status] : 'pending';
  const scheduledAt = current ? coordination.scheduledAt : ticket.scheduledAt;
  return { status, counterpart, coordination: current ? coordination : null, scheduledAt, expired: status === 'proposed' && Date.parse(scheduledAt) < Number(new Date(now)) };
}
export function invalidateCoordination(ticket, now, reason = 'La asignación o programación cambió.') {
  if (!ticket.coordination || !['Propuesta', 'Confirmada'].includes(ticket.coordination.status)) return;
  ticket.coordination = { ...ticket.coordination, status: 'Invalidada', invalidatedAt: now, invalidationReason: reason };
}
// The technician arrived: the agreed visit is used, so a later return needs a new agreement.
export function completeVisit(ticket, now) {
  if (!ticket.coordination || ['Invalidada', 'Realizada'].includes(ticket.coordination.status)) return;
  ticket.coordination = { ...ticket.coordination, status: 'Realizada', visitedAt: now };
}
const entryId = (ticket, actor, now) => `${now}:${actor.id}:${(ticket.contactLog || []).length + 1}`;
function startProposal(ticket, actor, technician, counterpart, scheduledAt, message, now, automatic = false) {
  const log = { id: entryId(ticket, actor, now), kind: 'propose-time', actorId: actor.id, actorName: actor.name, createdAt: now, technicianId: technician.id, technicianName: technician.name, counterpartId: counterpart.id, counterpartName: counterpart.name, message, scheduledAt: new Date(scheduledAt).toISOString(), ...(automatic ? { automatic: true } : {}) };
  log.proposalId = log.id;
  ticket.coordination = { proposalId: log.proposalId, status: 'Propuesta', technicianId: technician.id, technicianName: technician.name, counterpartId: counterpart.id, counterpartName: counterpart.name, scheduledAt: log.scheduledAt, previousScheduledAt: ticket.scheduledAt, estimatedMinutes: Number(ticket.estimatedMinutes), proposedAt: now, proposedBy: actor.id, proposedByName: actor.name, proposalMessage: message, ...(automatic ? { automatic: true } : {}) };
  ticket.contactLog = [...(ticket.contactLog || []), log];
  return log;
}
// When the chief assigns a date, that date becomes the first visit proposal, so
// the person who reported can confirm it right away or ask for another time.
export function proposeAssignedVisit(db, ticket, actor, now) {
  const technician = db.users.find(person => person.id === ticket.assigneeId), counterpart = visitCounterpart(db, ticket);
  if (!technician || !counterpart || !(Date.parse(ticket.scheduledAt) >= Date.parse(now))) return null;
  startProposal(ticket, actor, technician, counterpart, ticket.scheduledAt, '', now, true);
  return counterpart;
}

// Runs against the cloned record in the domain transaction. Notifications and audit events
// are emitted by the caller only after all validations succeed.
export function applyCoordination(db, actor, ticket, command, input, now) {
  const allowed = { contact: ['message'], 'propose-time': ['scheduledAt', 'message'], 'respond-time': ['proposalId', 'accepted', 'message'] };
  check(Object.hasOwn(allowed, command), 'Acción de coordinación no válida.');
  check(input && typeof input === 'object' && !Array.isArray(input) && Object.keys(input).every(key => key === 'action' || allowed[command].includes(key)), 'La solicitud contiene campos no permitidos.');
  const technician = db.users.find(person => person.id === ticket.assigneeId);
  check(canCoordinateAsTechnician(technician, ticket), 'Primero se debe asignar un técnico con acceso al área.', 409);
  const counterpart = visitCounterpart(db, ticket);
  const asTechnician = canCoordinateAsTechnician(actor, ticket);
  check(canJoinConversation(db, actor, ticket), 'Solo el técnico asignado, quien reportó y el responsable del equipo participan en esta conversación.', 403);
  check(conversationStates.includes(ticket.status), 'La conversación está disponible desde la asignación hasta que se valida la reparación.', 409);
  check((ticket.contactLog || []).length < MAX_CONVERSATION, 'La conversación llegó al máximo de mensajes. Continúa por teléfono y registra los acuerdos en la hoja de trabajo.', 409);
  let label, detail, recipients;
  if (command === 'contact') {
    const log = { id: entryId(ticket, actor, now), kind: 'contact', actorId: actor.id, actorName: actor.name, createdAt: now, message: messageInput(input.message, true) };
    ticket.contactLog = [...(ticket.contactLog || []), log];
    label = 'Mensaje en la conversación'; detail = `${actor.name}: ${log.message}`;
    recipients = conversationRecipients(db, ticket, actor.id);
  } else if (command === 'propose-time') {
    check(asTechnician, 'Solo el técnico asignado puede proponer la visita.', 403);
    check(counterpart, 'No hay una cuenta activa que pueda recibir al técnico. Coordina la visita con el jefe de taller.', 409);
    check(planningStates.includes(ticket.status), 'No se puede reprogramar una atención que ya está en curso.', 409);
    check(typeof input.scheduledAt === 'string' && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(input.scheduledAt) && Number.isFinite(Date.parse(input.scheduledAt)), 'Define una fecha y hora válidas.');
    check(Date.parse(input.scheduledAt) >= Date.parse(now), 'La hora propuesta no puede estar en el pasado.');
    const issue = assignmentIssue(db, technician, ticket, input.scheduledAt, ticket.estimatedMinutes);
    check(!issue, issue);
    const log = startProposal(ticket, actor, technician, counterpart, input.scheduledAt, messageInput(input.message, false), now);
    label = 'Visita propuesta'; detail = `${technician.name} propuso visitar a ${counterpart.name} el ${formatWhen(db, log.scheduledAt)}${log.message ? `: ${log.message}` : ''}`; detail = endSentence(detail);
    recipients = [counterpart.id];
  } else {
    check(counterpart && actor.id === counterpart.id && actor.id !== technician.id, `Solo ${counterpart?.name || 'quien reportó'} puede confirmar la visita.`, 403);
    check(planningStates.includes(ticket.status), 'La propuesta ya no se puede responder en este estado.', 409);
    check(ticket.coordination?.status === 'Propuesta' && isCoordinationCurrent(db, ticket) && input.proposalId === ticket.coordination.proposalId, 'La propuesta cambió o dejó de ser válida. Revisa la conversación.', 409);
    check(typeof input.accepted === 'boolean', 'Indica si podrás recibir al técnico en ese horario.');
    const log = { id: entryId(ticket, actor, now), kind: 'respond-time', actorId: actor.id, actorName: actor.name, createdAt: now, technicianId: technician.id, technicianName: technician.name, counterpartId: counterpart.id, counterpartName: counterpart.name, message: messageInput(input.message, !input.accepted), proposalId: input.proposalId, accepted: input.accepted, scheduledAt: ticket.coordination.scheduledAt };
    if (input.accepted) {
      check(Date.parse(log.scheduledAt) >= Date.parse(now), 'La hora propuesta ya pasó. Pide al técnico un nuevo horario.', 409);
      const issue = assignmentIssue(db, technician, ticket, log.scheduledAt, ticket.estimatedMinutes);
      check(!issue, issue, 409);
      ticket.scheduledAt = log.scheduledAt;
    }
    ticket.coordination = { ...ticket.coordination, status: input.accepted ? 'Confirmada' : 'Rechazada', respondedAt: now, respondedBy: actor.id, responseMessage: log.message };
    ticket.contactLog = [...(ticket.contactLog || []), log];
    label = input.accepted ? 'Visita confirmada' : 'Piden otro horario para la visita';
    detail = endSentence(`${counterpart.name} ${input.accepted ? 'confirmó que recibirá al técnico el' : 'pidió cambiar la visita del'} ${formatWhen(db, log.scheduledAt)}${log.message ? `: ${log.message}` : ''}`);
    recipients = [technician.id];
  }
  return { label, detail, recipients };
}
