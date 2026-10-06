import { has, inArea } from './catalog.js';

export const canReadConfiguration = user => Boolean(has(user, 'inventory.read') || has(user, 'inventory.write') || has(user, 'tickets.manage') || has(user, 'tickets.grade'));
export const isOperationalTechnician = user => Boolean(has(user, 'tickets.work') && (user.role !== 'admin' || user.specialties?.length || user.technicalProfile || user.availability));

// Build the CI log only from an already authorized snapshot. Never expand the
// ticket set simply because someone can read the equipment's inventory record.
export function equipmentLog(snapshot, equipmentId) {
  const tickets = snapshot.tickets.filter(ticket => ticket.equipmentId === equipmentId);
  const ticketById = new Map(tickets.map(ticket => [ticket.id, ticket]));
  const entries = snapshot.events.filter(event => (event.resource === 'equipment' && event.recordId === equipmentId)
    || (event.resource === 'tickets' && ticketById.has(event.recordId))).map(event => {
    const ticket = ticketById.get(event.recordId);
    return { ...event, label: ticket ? `${ticket.code} · ${event.label}` : event.label,
      detail: [event.detail, event.serviceName ? `Servicio: ${event.serviceName}` : ''].filter(Boolean).join('\n') };
  });
  for (const ticket of tickets) for (const [index, log] of (ticket.workLogs || []).entries()) {
    if (!log.endedAt) continue;
    const person = snapshot.users.find(user => user.id === log.technicianId);
    entries.push({ id: `work-${ticket.id}-${index}`, label: `${ticket.code} · Intervención registrada`,
      actorName: person?.name || (log.technicianId === ticket.assigneeId ? ticket.assigneeName : 'Personal técnico'),
      createdAt: log.endedAt, detail: `${Math.round(log.minutes * 10) / 10} minutos de trabajo activo.` });
  }
  return entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
}

export function configurationDirectory(db, actor, equipment) {
  const read = canReadConfiguration(actor), write = has(actor, 'inventory.write');
  const overlaps = user => user.scope === 'all' || (user.areaIds || []).some(areaId => inArea(actor, areaId));
  const responsibleIds = new Set(equipment.map(item => item.responsibleId).filter(Boolean));
  const minimal = user => ({ id: user.id, name: user.name, active: user.active, role: user.role,
    scope: user.scope, areaIds: user.areaIds || [] });
  return {
    locations: read ? (db.locations || []).filter(location => inArea(actor, location.areaId)) : [],
    responsibleOptions: write ? db.users.filter(user => user.active && overlaps(user)).map(minimal) : [],
    responsibles: read ? db.users.filter(user => responsibleIds.has(user.id)).map(user => ({ ...minimal(user),
      equipmentIds: equipment.filter(item => item.responsibleId === user.id).map(item => item.id) })) : [],
    technicians: read ? db.users.filter(user => isOperationalTechnician(user) && overlaps(user)).map(user => ({ ...minimal(user),
      specialties: user.specialties || [], technicalProfile: user.technicalProfile || '', availability: user.availability || null })) : [],
  };
}
