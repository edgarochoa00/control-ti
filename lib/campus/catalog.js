export const types = ['Computadora', 'Laptop', 'Impresora', 'Proyector', 'Servidor', 'Switch', 'Router', 'Firewall', 'Punto de acceso', 'Cableado', 'Periférico', 'Otro'];
export const equipmentStates = ['En uso', 'Disponible', 'En mantenimiento', 'En reparación', 'Fuera de servicio', 'En proceso de baja', 'Dado de baja'];
export const priorities = ['Baja', 'Media', 'Alta', 'Urgente'];
export const criticalities = ['Baja', 'Media', 'Alta', 'Crítica'];
export const ticketStates = ['Reportado', 'Asignado', 'En atención', 'En espera', 'Pendiente de validación', 'Reabierto', 'Cerrado', 'Cancelado'];
export const roles = { admin: 'Administrador', technician: 'Técnico', requester: 'Solicitante', manager: 'Encargado de área' };
export const permissionLabels = { 'analytics.read': 'Consultar rendimiento y analíticas', 'inventory.read': 'Consultar inventario', 'inventory.write': 'Registrar y editar equipos', 'tickets.create': 'Reportar fallas', 'tickets.manage': 'Priorizar y asignar solicitudes', 'tickets.work': 'Atender trabajos asignados', 'areas.write': 'Administrar áreas' };
export const defaults = {
  admin: Object.keys(permissionLabels),
  technician: ['inventory.read', 'tickets.create', 'tickets.work'],
  requester: ['tickets.create'],
  manager: ['inventory.read', 'tickets.create', 'tickets.manage', 'analytics.read'],
};
export const technicalFields = type => {
  if (['Computadora', 'Laptop', 'Servidor'].includes(type)) return [['cpu', 'Procesador'], ['ram', 'Memoria RAM'], ['storage', 'Almacenamiento'], ['storageType', 'Tipo de almacenamiento'], ['os', 'Sistema operativo'], ['ip', 'Dirección IP'], ['mac', 'Dirección MAC']];
  if (['Switch', 'Router', 'Firewall', 'Punto de acceso'].includes(type)) return [['ip', 'Dirección IP'], ['mac', 'Dirección MAC'], ['ports', 'Puertos'], ['network', 'Red / VLAN'], ['firmware', 'Firmware']];
  if (type === 'Cableado') return [['category', 'Categoría de cable'], ['origin', 'Punto de origen'], ['destination', 'Punto de destino'], ['length', 'Longitud'], ['port', 'Puerto / panel']];
  if (type === 'Impresora') return [['technology', 'Tecnología de impresión'], ['connection', 'Conexión'], ['ip', 'Dirección IP'], ['consumable', 'Tóner / tinta']];
  if (type === 'Proyector') return [['resolution', 'Resolución'], ['lumens', 'Luminosidad'], ['connection', 'Conexiones'], ['lampHours', 'Horas de lámpara']];
  return [['specification', 'Características']];
};
export const has = (user, permission) => Boolean(user?.active && (user.role === 'admin' || user.permissions?.includes(permission)));
export const inArea = (user, areaId) => user?.scope === 'all' || user?.areaIds?.includes(areaId);
export const collections = ['users', 'areas', 'equipment', 'tickets', 'events', 'notifications', 'invitations'];
export const isPending = t => !['Cerrado', 'Cancelado'].includes(t.status);
