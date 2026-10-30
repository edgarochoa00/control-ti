import { has, inArea, isPending, isAwaitingReview } from './catalog.js';

export const incidentCategories = ['Hardware', 'Software', 'Redes', 'Otro'];
export const defaultSupportSettings = {
  id: 'support', timeZone: 'America/Mazatlan', secondPeriodStart: 8, pauseResolutionOnWait: true, initialPriority: 'Media',
  sla: {
    Alta: { responseMinutes: 30, resolutionMinutes: 0, criterion: 'Falla que impide una actividad esencial.' },
    Media: { responseMinutes: 240, resolutionMinutes: 0, criterion: 'Afectación parcial con alternativa de trabajo. Referencia: 2–4 horas.' },
    Baja: { responseMinutes: 480, resolutionMinutes: 0, criterion: 'Afectación menor que permite continuar. Referencia: 4–8 horas.' },
    Urgente: { responseMinutes: 15, resolutionMinutes: 0, criterion: 'Interrupción general de un servicio crítico.' },
  },
};
const sourceService = { id: 'power-supply', name: 'Cambio de fuente de poder', category: 'Hardware', group: '', durationMinutes: 60, description: 'Sustitución de la fuente y comprobación de funcionamiento.', active: true };
export function initializeSupport(db) {
  if (!db.services?.length) db.services = [structuredClone(sourceService)];
  db.settings ??= [];
  db.components ??= [];
  if (!db.settings.some(s => s.id === 'support')) db.settings.push(structuredClone(defaultSupportSettings));
  db.meta.periodSequences ??= {};
}
export function supportSettings(db) {
  return db.settings?.find(s => s.id === 'support') || structuredClone(defaultSupportSettings);
}
// Spanish times end in "a.m."/"p.m.", so sentences must not add a second period.
export const endSentence = text => /[.!?…]$/.test(text) ? text : `${text}.`;
// Dates written into the activity log use the organization's time zone.
export function formatWhen(db, value) {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return 'sin fecha';
  return new Intl.DateTimeFormat('es-MX', { timeZone: supportSettings(db).timeZone, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(time));
}
export function localParts(value, timeZone) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value)).filter(p => p.type !== 'literal').map(p => [p.type, p.value]));
}
export function ticketPeriod(now, settings) {
  const parts = localParts(now, settings.timeZone), month = Number(parts.month);
  const code = month <= 6 ? 'S1' : month >= settings.secondPeriodStart ? 'S2' : `IP${parts.month}`;
  const label = code === 'S1' ? 'Enero–junio' : code === 'S2' ? `${settings.secondPeriodStart === 7 ? 'Julio' : 'Agosto'}–diciembre` : 'Interperiodo';
  return { periodId: `${parts.year}-${code}`, periodLabel: `${label} ${parts.year}` };
}
export function nextTicketCode(db, now) {
  const period = ticketPeriod(now, supportSettings(db));
  const existing = db.tickets.filter(t => t.periodId === period.periodId).reduce((n, t) => Math.max(n, t.periodSequence || 0), 0);
  const sequence = Math.max(db.meta.periodSequences[period.periodId] || 0, existing) + 1;
  db.meta.periodSequences[period.periodId] = sequence;
  db.meta.sequence = (db.meta.sequence || 0) + 1;
  return { ...period, periodSequence: sequence, code: `SOL-${period.periodId}-${String(sequence).padStart(4, '0')}` };
}
export function nextComponentCode(db, now) {
  const period = ticketPeriod(now, supportSettings(db));
  const existing = (db.components || []).filter(c => c.periodId === period.periodId).reduce((n, c) => Math.max(n, c.periodSequence || 0), 0);
  db.meta.componentSequences ??= {};
  const sequence = Math.max(db.meta.componentSequences[period.periodId] || 0, existing) + 1;
  db.meta.componentSequences[period.periodId] = sequence;
  db.meta.sequence = (db.meta.sequence || 0) + 1;
  return { ...period, periodSequence: sequence, code: `CMP-${period.periodId}-${String(sequence).padStart(4, '0')}` };
}
export function nextRfcCode(db, now) {
  const period = ticketPeriod(now, supportSettings(db));
  const existing = (db.tickets || []).flatMap(t => [t.rfc, ...(t.rfcHistory || [])].filter(Boolean)).filter(r => r.periodId === period.periodId).reduce((n, r) => Math.max(n, r.periodSequence || 0), 0);
  db.meta.rfcSequences ??= {};
  const sequence = Math.max(db.meta.rfcSequences[period.periodId] || 0, existing) + 1;
  db.meta.rfcSequences[period.periodId] = sequence;
  db.meta.sequence = (db.meta.sequence || 0) + 1;
  return { ...period, periodSequence: sequence, code: `RFC-${period.periodId}-${String(sequence).padStart(4, '0')}` };
}
export function slaStatus(ticket, now = new Date().toISOString()) {
  const policy = ticket.slaPolicy;
  if (!policy) return { label: 'Por definir', response: null, resolution: null };
  const metric = (limit, stop, paused = 0) => {
    if (!limit) return null;
    const elapsedMinutes = Math.max(0, (Date.parse(stop || now) - Date.parse(ticket.createdAt)) / 60000 - paused);
    return { limitMinutes: limit, elapsedMinutes: Math.round(elapsedMinutes * 10) / 10, remainingMinutes: Math.ceil(limit - elapsedMinutes), completed: Boolean(stop), breached: elapsedMinutes > limit };
  };
  const paused = policy.pauseResolutionOnWait ? (ticket.slaPausedMinutes || 0) + (ticket.waitStartedAt ? Math.max(0, (Date.parse(now) - Date.parse(ticket.waitStartedAt)) / 60000) : 0) : 0;
  // Cancelled work and work ended by an RFC decision stop the clock when they end.
  const stopped = ticket.status === 'Cancelado' ? ticket.updatedAt : ticket.closedByRfc ? ticket.closedAt : null;
  const response = metric(policy.responseMinutes, ticket.respondedAt || stopped);
  const resolution = metric(policy.resolutionMinutes, ticket.resolvedAt || stopped, paused);
  const metrics = [response, resolution].filter(Boolean);
  const label = metrics.some(m => m.breached) ? 'Vencido' : ticket.waitStartedAt && resolution && !resolution.completed ? 'En pausa' : metrics.length && metrics.every(m => m.completed) ? 'Cumplido' : 'En plazo';
  return { label, response, resolution };
}
export function assignmentIssue(db, technician, ticket, scheduledAt, estimatedMinutes) {
  if (!technician || !has(technician, 'tickets.work') || !inArea(technician, ticket.areaId)) return 'Sin permiso para atender esta área.';
  if (technician.specialties?.length && !technician.specialties.includes(ticket.category)) return 'La especialidad no corresponde a la clasificación.';
  const start = Date.parse(scheduledAt), end = start + estimatedMinutes * 60000;
  if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isInteger(Number(estimatedMinutes)) || Number(estimatedMinutes) < 1 || Number(estimatedMinutes) > 10080) return 'Define fecha y duración válidas.';
  const availability = technician.availability;
  if (availability) {
    const first = localParts(start, availability.timeZone), last = localParts(end, availability.timeZone);
    const day = new Date(`${first.year}-${first.month}-${first.day}T12:00:00Z`).getUTCDay();
    if (!availability.days.includes(day) || first.day !== last.day || first.month !== last.month || first.year !== last.year || `${first.hour}:${first.minute}:${first.second}` < `${availability.start}:00` || `${last.hour}:${last.minute}:${last.second}` > `${availability.end}:00`) return 'El trabajo queda fuera del horario del técnico.';
  }
  if (db.tickets.some(t => t.id !== ticket.id && t.assigneeId === technician.id && isPending(t) && !isAwaitingReview(t) && Date.parse(t.scheduledAt) < end && Date.parse(t.scheduledAt) + t.estimatedMinutes * 60000 > start)) return 'El técnico ya tiene un trabajo en ese horario.';
  return '';
}
export function assignmentCandidates(db, ticket, scheduledAt, estimatedMinutes) {
  return assignmentRotation(db, ticket, scheduledAt, estimatedMinutes).map(candidate => candidate.technician);
}
export function lastAssignmentAt(db, technicianId) {
  const turn = db.assignmentTurns?.find(entry => entry.technicianId === technicianId);
  if (turn) return Number.isFinite(Date.parse(turn.lastAssignedAt)) ? turn.lastAssignedAt : '';
  const timestamps = [];
  for (const ticket of db.tickets) {
    for (const assignment of ticket.assignmentHistory || []) if (assignment.technicianId === technicianId && Number.isFinite(Date.parse(assignment.assignedAt))) timestamps.push(assignment.assignedAt);
    // Previous records retain their original assignment events; later edits must not move the turn.
    if (!ticket.assignmentHistory?.length && ticket.assigneeId === technicianId) {
      const events = (db.events || []).filter(event => event.resource === 'tickets' && event.recordId === ticket.id && event.label === 'Trabajo asignado');
      const value = events.map(event => event.createdAt).filter(value => Number.isFinite(Date.parse(value))).sort().at(-1) || ticket.assignedAt || ticket.createdAt;
      if (Number.isFinite(Date.parse(value))) timestamps.push(value);
    }
  }
  return timestamps.sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) || '';
}
export function assignmentLoad(db, technicianId, excludedTicketId = '') {
  const turn = db.assignmentTurns?.find(entry => entry.technicianId === technicianId);
  if (turn) {
    const excluded = db.tickets.find(ticket => ticket.id === excludedTicketId && ticket.assigneeId === technicianId && isPending(ticket) && !isAwaitingReview(ticket));
    return Math.max(0, Number(turn.loadMinutes) - (Number(excluded?.estimatedMinutes) || 0));
  }
  return db.tickets.filter(ticket => ticket.id !== excludedTicketId && ticket.assigneeId === technicianId && isPending(ticket) && !isAwaitingReview(ticket)).reduce((minutes, ticket) => minutes + (Number(ticket.estimatedMinutes) || 0), 0);
}
export function assignmentRotation(db, ticket, scheduledAt, estimatedMinutes) {
  const load = id => assignmentLoad(db, id, ticket.id);
  return db.users.filter(user => (user.role !== 'admin' || user.specialties?.length || user.technicalProfile || user.availability) && !assignmentIssue(db, user, ticket, scheduledAt, estimatedMinutes)).map(technician => ({ technician, technicianId: technician.id, technicianName: technician.name, lastAssignedAt: lastAssignmentAt(db, technician.id), loadMinutes: load(technician.id) })).sort((a, b) => (Date.parse(a.lastAssignedAt) || 0) - (Date.parse(b.lastAssignedAt) || 0) || a.loadMinutes - b.loadMinutes || a.technicianName.localeCompare(b.technicianName) || a.technicianId.localeCompare(b.technicianId)).map((candidate, index) => ({ ...candidate, rank: index + 1 }));
}
export function recordAssignmentRotation(db, ticket, technician, actor, now, { automatic = false, candidates, previousAssigneeId = ticket.assigneeId } = {}) {
  const eligible = candidates || assignmentCandidates(db, ticket, ticket.scheduledAt, ticket.estimatedMinutes);
  const order = eligible.map(candidate => {
    const user = candidate.technician || candidate;
    return { technicianId: user.id, technicianName: user.name, lastAssignedAt: candidate.lastAssignedAt ?? lastAssignmentAt(db, user.id), loadMinutes: candidate.loadMinutes ?? assignmentLoad(db, user.id, ticket.id) };
  });
  const entry = { technicianId: technician.id, technicianName: technician.name, assignedAt: now, assignedBy: actor.id, assignedByName: actor.name, previousAssigneeId: previousAssigneeId || '', scheduledAt: ticket.scheduledAt, estimatedMinutes: ticket.estimatedMinutes, automatic, selectedRank: order.findIndex(candidate => candidate.technicianId === technician.id) + 1, candidateOrder: order, algorithm: 'oldest-assignment-then-load' };
  if (!ticket.assignmentHistory?.length && previousAssigneeId) {
    const previous = db.tickets.find(record => record.id === ticket.id), user = db.users.find(person => person.id === previousAssigneeId);
    const legacyAt = (db.events || []).filter(event => event.resource === 'tickets' && event.recordId === ticket.id && event.label === 'Trabajo asignado')
      .map(event => event.createdAt).filter(value => Number.isFinite(Date.parse(value))).sort().at(-1) || previous?.assignedAt;
    if (legacyAt) ticket.assignmentHistory = [{ technicianId: previousAssigneeId, technicianName: user?.name || previous?.assigneeName || '', assignedAt: legacyAt, scheduledAt: previous?.scheduledAt || '', estimatedMinutes: previous?.estimatedMinutes || 0, legacy: true }];
  }
  ticket.assignmentHistory = [...(ticket.assignmentHistory || []), entry];
  ticket.assignedAt = now;
  return entry;
}
