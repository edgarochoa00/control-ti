export const types = ['Computadora', 'Laptop', 'Impresora', 'Proyector', 'Servidor', 'Switch', 'Router', 'Firewall', 'Punto de acceso', 'Cableado', 'Periférico', 'Otro'];
export const equipmentStates = ['En uso', 'Disponible', 'En mantenimiento', 'En reparación', 'Fuera de servicio', 'En proceso de baja', 'Dado de baja'];
export const priorities = ['Baja', 'Media', 'Alta', 'Urgente'];
export const criticalities = ['Baja', 'Media', 'Alta', 'Crítica'];
export const ticketStates = ['Reportado', 'Asignado', 'En atención', 'En espera', 'Pendiente de validación', 'Pendiente de evaluación', 'Pendiente de calificación', 'Reabierto', 'Cerrado', 'Cancelado'];
export const componentStates = ['Disponible', 'Reservado en RFC', 'Reemplazado', 'Dado de baja'];
// Only the RFC process sets these; the warehouse cannot pick them by hand.
export const rfcComponentStates = ['Reservado en RFC', 'Reemplazado'];
export const rfcStates = ['Pendiente de autorización', 'Autorizado', 'Rechazado'];
export const roles = { admin: 'Administrador', chief: 'Jefe de taller', technician: 'Técnico', requester: 'Solicitante', manager: 'Encargado de área', warehouse: 'Encargado de almacén', problem_manager: 'Gestor de problemas' };
export const permissionLabels = { 'problems.manage': 'Investigar problemas y publicar soluciones', 'analytics.read': 'Consultar rendimiento y analíticas', 'inventory.read': 'Consultar inventario', 'inventory.write': 'Registrar y editar equipos', 'components.write': 'Registrar componentes de almacén', 'tickets.create': 'Reportar fallas', 'tickets.manage': 'Priorizar y asignar solicitudes', 'tickets.work': 'Atender trabajos asignados', 'tickets.grade': 'Asignar calificaciones como jefe de taller', 'areas.write': 'Administrar áreas' };
// What each profile may ever receive. Stored permissions outside this list are ignored,
// so an account keeps behaving like its role even if older data granted more.
// Technicians attend work but do not report it; only the workshop chief grades;
// administration manages the organization but does not attend technical work.
export const roleCapabilities = {
  problem_manager: ['problems.manage'],
  admin: ['analytics.read', 'inventory.read', 'inventory.write', 'tickets.create', 'tickets.manage', 'areas.write'],
  chief: ['analytics.read', 'inventory.read', 'tickets.create', 'tickets.manage', 'tickets.grade'],
  manager: ['analytics.read', 'inventory.read', 'inventory.write', 'tickets.create', 'tickets.manage'],
  technician: ['inventory.read', 'inventory.write', 'tickets.work'],
  warehouse: ['components.write'],
  requester: ['tickets.create'],
};
export const allowedPermission = (role, permission) => Boolean(roleCapabilities[role]?.includes(permission));
export const defaults = {
  problem_manager: [...roleCapabilities.problem_manager],
  admin: [...roleCapabilities.admin],
  technician: ['inventory.read', 'tickets.work'],
  warehouse: ['components.write'],
  requester: ['tickets.create'],
  manager: ['inventory.read', 'tickets.create', 'tickets.manage', 'analytics.read'],
  chief: ['inventory.read', 'tickets.create', 'tickets.manage', 'tickets.grade', 'analytics.read'],
};
export const supportsSoftware = type => ['Computadora', 'Laptop', 'Servidor'].includes(type);
export const technicalFields = type => {
  if (['Computadora', 'Laptop', 'Servidor'].includes(type)) return [['cpu', 'Procesador'], ['ram', 'Memoria RAM'], ['storage', 'Almacenamiento'], ['storageType', 'Tipo de almacenamiento'], ['os', 'Sistema operativo'], ['ip', 'Dirección IP'], ['mac', 'Dirección MAC']];
  if (['Switch', 'Router', 'Firewall', 'Punto de acceso'].includes(type)) return [['ip', 'Dirección IP'], ['mac', 'Dirección MAC'], ['ports', 'Puertos'], ['network', 'Red / VLAN'], ['firmware', 'Firmware']];
  if (type === 'Cableado') return [['category', 'Categoría de cable'], ['origin', 'Punto de origen'], ['destination', 'Punto de destino'], ['length', 'Longitud'], ['port', 'Puerto / panel']];
  if (type === 'Impresora') return [['technology', 'Tecnología de impresión'], ['connection', 'Conexión'], ['ip', 'Dirección IP'], ['consumable', 'Tóner / tinta']];
  if (type === 'Proyector') return [['resolution', 'Resolución'], ['lumens', 'Luminosidad'], ['connection', 'Conexiones'], ['lampHours', 'Horas de lámpara']];
  return [['specification', 'Características']];
};
export const has = (user, permission) => Boolean(user?.active && allowedPermission(user.role, permission) && (user.role === 'admin' || user.permissions?.includes(permission)));
// Staff who follow the support process (not the people who only report).
export const isSupportStaff = user => has(user, 'tickets.manage') || has(user, 'tickets.grade') || has(user, 'tickets.work');
export const inArea = (user, areaId) => user?.scope === 'all' || user?.areaIds?.includes(areaId);
export const canDecideRfc = (user, ticket) => Boolean(user?.role === 'chief' && has(user, 'tickets.grade') && inArea(user, ticket.areaId));
export const participatedInEvaluation = (user, evaluation, ticket) => {
  const contributors = evaluation.contributorIds ?? (ticket?.workLogs || []).filter(l => Date.parse(l.endedAt) <= Date.parse(evaluation.createdAt) && (!evaluation.startedAt || Date.parse(l.startedAt) >= Date.parse(evaluation.startedAt))).map(l => l.technicianId);
  return evaluation.technicianId === user.id || contributors.includes(user.id);
};
export const canGradeEvaluation = (user, ticket, evaluation) => Boolean(!ticket?.closedByRfc && has(user, 'tickets.grade') && inArea(user, ticket.areaId) && evaluation.survey && evaluation.rating == null && !participatedInEvaluation(user, evaluation, ticket));
export const collections = ['users', 'areas', 'locations', 'equipment', 'components', 'tickets', 'problems', 'events', 'notifications', 'invitations', 'services', 'settings'];
export const isPending = t => !['Cerrado', 'Cancelado'].includes(t.status);
export const isAwaitingRequester = t => ['Pendiente de validación', 'Pendiente de evaluación'].includes(t.status);
export const isAwaitingReview = t => isAwaitingRequester(t) || t.status === 'Pendiente de calificación';
