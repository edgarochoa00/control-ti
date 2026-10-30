import { has } from './catalog.js';

export const incidentReportStages = [
  { key: 'sent', label: 'Enviadas' },
  { key: 'processing', label: 'En proceso' },
  { key: 'completed', label: 'Terminadas' },
  { key: 'released', label: 'Liberadas' },
  { key: 'graded', label: 'Calificadas' },
];

// A numeric answer from an old survey is not evidence of a workshop chief's grade.
export const isChiefGrade = evaluation => Number.isInteger(evaluation.rating) && evaluation.rating >= 1 && evaluation.rating <= 5 && Boolean(evaluation.gradedBy) && Number.isFinite(Date.parse(evaluation.gradedAt));

export function currentIncidentStage(ticket) {
  // Work ended by an RFC decision is recorded for its technician, but it is not finished.
  if (ticket.closedByRfc) return 'unfinished';
  if (ticket.status === 'Reportado') return 'sent';
  if (['Asignado', 'En atención', 'En espera', 'Reabierto'].includes(ticket.status)) return 'processing';
  if (ticket.status === 'Pendiente de validación') return 'completed';
  if (['Pendiente de evaluación', 'Pendiente de calificación'].includes(ticket.status)) return 'released';
  if (ticket.status === 'Cerrado' && (ticket.evaluations || []).some(evaluation => isChiefGrade(evaluation) && evaluation.accepted && (ticket.resolutionVersion == null || (evaluation.resolutionVersion || 0) === ticket.resolutionVersion))) return 'graded';
  if (ticket.status === 'Cancelado') return 'cancelled';
  return 'other';
}

const emptyCounts = () => Object.fromEntries([...incidentReportStages.map(stage => stage.key), 'assigned', 'unfinished', 'cancelled', 'other'].map(key => [key, 0]));
const latest = rows => rows.slice().sort((a, b) => Date.parse(b.createdAt || b.gradedAt) - Date.parse(a.createdAt || a.gradedAt))[0];

export function computeIncidentReports(db, { days = 30, areaId = '', now = new Date(), mode = 'current' } = {}) {
  const end = new Date(now).getTime(), start = days === 'all' ? -Infinity : end - Number(days) * 86400000;
  const inPeriod = value => { const time = Date.parse(value); return Number.isFinite(time) && time >= start && time <= end; };
  const tickets = (db.tickets || []).filter(ticket => !areaId || ticket.areaId === areaId);
  const eventsByTicket = new Map(tickets.map(ticket => [ticket.id, []]));
  for (const event of db.events || []) if (event.resource === 'tickets' && eventsByTicket.has(event.recordId)) eventsByTicket.get(event.recordId).push(event);
  const grades = tickets.flatMap(ticket => (ticket.evaluations || []).filter(isChiefGrade).map(evaluation => ({ ...evaluation, ticketId: ticket.id, areaId: ticket.areaId })));
  let rows = [];

  if (mode === 'current') {
    rows = tickets.filter(ticket => inPeriod(ticket.createdAt)).map(ticket => ({ ticket, stage: currentIncidentStage(ticket), occurredAt: ticket.createdAt, technicianId: ticket.assigneeId || '', technicianName: ticket.assigneeName || '' }));
  } else {
    for (const ticket of tickets) {
      const events = eventsByTicket.get(ticket.id), milestones = [];
      const add = (stage, occurredAt, technicianId = '', technicianName = '') => {
        if (inPeriod(occurredAt)) milestones.push({ ticket, stage, occurredAt, technicianId, technicianName });
      };
      add('sent', ticket.createdAt);
      for (const assignment of ticket.assignmentHistory || []) add('assigned', assignment.assignedAt, assignment.technicianId, assignment.technicianName);
      const latestAssignment = latest(events.filter(event => event.label === 'Trabajo asignado'));
      // Legacy assignments cannot be attributed to previous technicians from prose.
      if (!(ticket.assignmentHistory || []).length && latestAssignment) add('assigned', latestAssignment.createdAt, latestAssignment.technicianId || ticket.assigneeId, latestAssignment.technicianName || ticket.assigneeName);
      for (const event of events) {
        if (event.label === 'Atención iniciada') add('processing', event.createdAt, event.technicianId || event.actorId, event.technicianName || event.actorName);
        if (event.label === 'Reparación enviada a revisión') add('completed', event.createdAt, event.technicianId || event.actorId, event.technicianName || event.actorName);
        if (event.label === 'Incidencia liberada') add('released', event.createdAt, event.technicianId || (event.createdAt === ticket.releasedAt ? ticket.assigneeId : ''), event.technicianName || (event.createdAt === ticket.releasedAt ? ticket.assigneeName : ''));
        if (event.label === 'Solicitud cancelada') add('cancelled', event.createdAt);
      }
      for (const log of ticket.workLogs || []) add('processing', log.startedAt, log.technicianId);
      if (ticket.activeStartedAt) add('processing', ticket.activeStartedAt, ticket.assigneeId, ticket.assigneeName);
      if (ticket.resolvedAt && !events.some(event => event.label === 'Reparación enviada a revisión' && event.createdAt === ticket.resolvedAt)) add('completed', ticket.resolvedAt, ticket.assigneeId, ticket.assigneeName);
      if (ticket.releasedAt && !events.some(event => event.label === 'Incidencia liberada' && event.createdAt === ticket.releasedAt)) add('released', ticket.releasedAt, ticket.assigneeId, ticket.assigneeName);
      for (const evaluation of ticket.evaluations || []) {
        add('completed', evaluation.resolvedAt, evaluation.technicianId, evaluation.technicianName);
        add('released', evaluation.releasedAt, evaluation.technicianId, evaluation.technicianName);
        if (isChiefGrade(evaluation)) add('graded', evaluation.gradedAt, evaluation.technicianId, evaluation.technicianName);
      }
      if (ticket.status === 'Cancelado' && !events.some(event => event.label === 'Solicitud cancelada')) add('cancelled', ticket.updatedAt);
      if (ticket.closedByRfc) add('unfinished', ticket.closedAt || ticket.updatedAt, ticket.assigneeId, ticket.assigneeName);
      // Counts are unique folios per stage and technician, even with resumed work,
      // repeated assignments, multiple cycles or duplicate snapshot/event sources.
      const unique = new Map();
      for (const row of milestones) {
        const key = `${row.stage}:${row.technicianId || ''}`;
        if (!unique.has(key) || Date.parse(row.occurredAt) > Date.parse(unique.get(key).occurredAt)) unique.set(key, row);
      }
      rows.push(...unique.values());
    }
  }

  rows.sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt) || String(a.ticket.code || a.ticket.id).localeCompare(String(b.ticket.code || b.ticket.id)));
  for (const row of rows) if (row.technicianId && !row.technicianName) row.technicianName = (db.users || []).find(user => user.id === row.technicianId)?.name || 'Técnico no disponible';
  const includedIds = new Set(rows.map(row => row.ticket.id));
  const selectedGrades = mode === 'current' ? grades.filter(grade => includedIds.has(grade.ticketId)) : grades.filter(grade => inPeriod(grade.gradedAt));
  const countRows = selected => {
    const counts = emptyCounts();
    for (const stage of Object.keys(counts)) counts[stage] = new Set(selected.filter(row => row.stage === stage).map(row => row.ticket.id)).size;
    if (mode === 'current') counts.assigned = new Set(selected.filter(row => row.technicianId).map(row => row.ticket.id)).size;
    return counts;
  };
  const knownAreas = new Map((db.areas || []).filter(area => !areaId || area.id === areaId).map(area => [area.id, area.name]));
  for (const ticket of tickets) if (!knownAreas.has(ticket.areaId)) knownAreas.set(ticket.areaId, 'Departamento no disponible');
  const departments = [...knownAreas].map(([id, name]) => { const selected = rows.filter(row => row.ticket.areaId === id); return { id, name, counts: countRows(selected), total: new Set(selected.map(row => row.ticket.id)).size }; });
  const identities = new Map((db.users || []).filter(user => user.role === 'technician' || (has(user, 'tickets.work') && (user.specialties?.length || user.technicalProfile))).map(user => [user.id, user.name]));
  for (const row of rows) if (row.technicianId && !identities.has(row.technicianId)) identities.set(row.technicianId, row.technicianName || 'Técnico no disponible');
  for (const grade of selectedGrades) if (grade.technicianId && !identities.has(grade.technicianId)) identities.set(grade.technicianId, grade.technicianName || 'Técnico no disponible');
  const technicians = [...identities].map(([id, name]) => {
    const selected = rows.filter(row => row.technicianId === id), evaluations = selectedGrades.filter(grade => grade.technicianId === id);
    return { id, name, counts: countRows(selected), rating: evaluations.length ? evaluations.reduce((sum, grade) => sum + grade.rating, 0) / evaluations.length : null, grades: evaluations.length };
  });
  const gradeRows = selectedGrades.map(evaluation => ({ ticket: tickets.find(ticket => ticket.id === evaluation.ticketId), stage: 'graded', occurredAt: evaluation.gradedAt, technicianId: evaluation.technicianId || '', technicianName: evaluation.technicianName || (db.users || []).find(user => user.id === evaluation.technicianId)?.name || 'Técnico no disponible', evaluation })).sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
  return { mode, rows, gradeRows, counts: countRows(rows), departments, technicians, grades: selectedGrades, total: includedIds.size, unattributed: rows.filter(row => row.stage !== 'sent' && row.stage !== 'cancelled' && row.stage !== 'other' && !row.technicianId).length };
}

export function incidentReportRows(report, { stage = '', technicianId = '', departmentId = '', search = '' } = {}) {
  const normalized = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const query = normalized(search), seen = new Set();
  return (stage === 'evaluations' ? report.gradeRows : report.rows).filter(row => {
    const matchesStage = !stage || stage === 'evaluations' || row.stage === stage || (stage === 'assigned' && report.mode === 'current' && row.technicianId);
    if (!matchesStage || technicianId && row.technicianId !== technicianId || departmentId && row.ticket.areaId !== departmentId) return false;
    if (query && !normalized(`${row.ticket.code} ${row.ticket.title} ${row.ticket.requesterName} ${row.technicianName}`).includes(query)) return false;
    const key = `${row.ticket.id}:${row.stage}${stage === 'evaluations' ? `:${row.evaluation.id || row.evaluation.gradedAt}` : ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const reportStageLabel = key => incidentReportStages.find(stage => stage.key === key)?.label || ({ assigned: 'Asignadas', unfinished: 'Sin terminar (RFC)', cancelled: 'Canceladas', other: 'Otros estados', evaluations: 'Atenciones calificadas' })[key] || key;
export const csvCell = value => { let text = String(value ?? ''); if (/^[=+@\-\t\r]/.test(text)) text = "'" + text; return '"' + text.replaceAll('"', '""') + '"'; };

export function incidentReportCsv(report, filters = {}, departments = []) {
  const rows = [['Folio', 'Asunto', 'Departamento', 'Etapa del reporte', 'Estado actual', filters.stage === 'evaluations' ? 'Fecha de calificación' : report.mode === 'current' ? 'Fecha de envío' : 'Fecha del avance', 'Técnico', 'Calificación del jefe', 'Jefe de taller'], ...incidentReportRows(report, filters).map(row => [row.ticket.code, row.ticket.title, departments.find(area => area.id === row.ticket.areaId)?.name || 'Departamento no disponible', reportStageLabel(row.stage), row.ticket.status, row.occurredAt, row.technicianName || (row.technicianId ? 'Técnico no disponible' : 'Sin técnico registrado'), row.evaluation?.rating ?? '', row.evaluation?.gradedByName || row.evaluation?.gradedBy || ''])];
  return '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n');
}
