export const equipmentTypes = ['Computadora', 'Laptop', 'Impresora', 'Switch', 'Router', 'Punto de acceso', 'Proyector', 'Servidor', 'Otro'];
export const equipmentStates = ['En uso', 'Disponible', 'En reparación', 'Dado de baja'];
export const priorities = ['Baja', 'Media', 'Alta', 'Urgente'];
export const modules = {
  equipment: { title: 'Inventario de equipos', singular: 'equipo', prefix: 'EQ', description: 'Cada equipo, su ubicación y su historia. Todo en un solo lugar.', fields: [
    ['name', 'Nombre del equipo', 'text', true], ['inventory', 'Número de inventario', 'text', true],
    ['type', 'Tipo de equipo', equipmentTypes, true], ['status', 'Estado', equipmentStates, true],
    ['brand', 'Marca', 'text', true], ['model', 'Modelo', 'text', true], ['serial', 'Número de serie', 'text'],
    ['departmentId', 'Departamento', 'department', true], ['location', 'Ubicación / edificio', 'text', true],
    ['responsible', 'Responsable', 'text'], ['purchaseDate', 'Fecha de compra', 'date'], ['cost', 'Costo (MXN)', 'number'],
    ['supplier', 'Proveedor', 'text'], ['warrantyUntil', 'Garantía hasta', 'date'], ['specs', 'Características técnicas', 'textarea'], ['notes', 'Observaciones', 'textarea'],
  ] },
  tickets: { title: 'Incidencias y tickets', singular: 'ticket', prefix: 'TK', description: 'Da seguimiento a las incidencias y mantén el campus en marcha.', fields: [
    ['title', 'Asunto', 'text', true], ['departmentId', 'Departamento', 'department', true],
    ['equipmentId', 'Equipo relacionado', 'equipment'], ['requester', 'Solicitante', 'text', true],
    ['priority', 'Prioridad', priorities, true], ['status', 'Estado', ['Abierto', 'En proceso', 'En espera', 'Resuelto', 'Cerrado'], true],
    ['assignee', 'Técnico asignado', 'text'], ['description', 'Descripción de la incidencia', 'textarea', true], ['resolution', 'Acciones realizadas / solución', 'textarea'],
  ] },
  requests: { title: 'Requerimientos', singular: 'requerimiento', prefix: 'RQ', description: 'Organiza las solicitudes de equipos, software y servicios.', fields: [
    ['title', 'Solicitud', 'text', true], ['departmentId', 'Departamento', 'department', true], ['requester', 'Solicitante', 'text', true],
    ['category', 'Categoría', ['Equipo', 'Software', 'Accesorio', 'Servicio'], true], ['priority', 'Prioridad', priorities, true],
    ['status', 'Estado', ['Pendiente', 'Aprobado', 'En proceso', 'Completado', 'Rechazado'], true], ['approver', 'Responsable de aprobación', 'text'],
    ['description', 'Justificación y detalle', 'textarea', true], ['notes', 'Seguimiento', 'textarea'],
  ] },
  configurations: { title: 'Configuraciones', singular: 'configuración', prefix: 'CF', description: 'Conoce la configuración técnica de tu infraestructura.', fields: [
    ['title', 'Nombre de la configuración', 'text', true], ['equipmentId', 'Equipo', 'equipment', true], ['os', 'Sistema operativo / firmware', 'text'],
    ['ip', 'Dirección IP', 'text'], ['network', 'Red / VLAN', 'text'], ['software', 'Software instalado', 'textarea'], ['notes', 'Parámetros y observaciones (sin contraseñas)', 'textarea'],
  ] },
  changes: { title: 'Control de cambios', singular: 'cambio', prefix: 'CB', description: 'Documenta cada actualización, traslado y reemplazo.', fields: [
    ['title', 'Cambio propuesto', 'text', true], ['equipmentId', 'Equipo relacionado', 'equipment'], ['departmentId', 'Departamento', 'department', true],
    ['category', 'Tipo', ['Actualización', 'Traslado', 'Reemplazo', 'Configuración'], true], ['responsible', 'Responsable', 'text', true],
    ['scheduledDate', 'Fecha programada', 'date', true], ['status', 'Estado', ['Propuesto', 'Autorizado', 'En proceso', 'Implementado', 'Cancelado'], true],
    ['approver', 'Autorizado por', 'text'], ['description', 'Motivo y alcance', 'textarea', true], ['rollback', 'Plan de reversión', 'textarea'], ['result', 'Resultado', 'textarea'],
  ] },
  problems: { title: 'Problemas', singular: 'problema', prefix: 'PR', description: 'Encuentra la causa de las fallas recurrentes y registra su solución.', fields: [
    ['title', 'Problema identificado', 'text', true], ['departmentId', 'Departamento', 'department', true],
    ['ticketIds', 'Tickets relacionados', 'tickets'], ['priority', 'Prioridad', priorities, true],
    ['status', 'Estado', ['Abierto', 'En investigación', 'Causa identificada', 'Resuelto'], true], ['responsible', 'Responsable', 'text'],
    ['description', 'Descripción', 'textarea', true], ['rootCause', 'Causa raíz', 'textarea'], ['solution', 'Solución definitiva', 'textarea'],
  ] },
  departments: { title: 'Departamentos', singular: 'departamento', prefix: 'DP', description: 'Una vista de los recursos tecnológicos de cada área.', fields: [
    ['name', 'Nombre', 'text', true], ['building', 'Edificio / ubicación', 'text', true], ['responsible', 'Responsable', 'text'], ['notes', 'Observaciones', 'textarea'],
  ] },
};

export function validateRecord(resource, input, db, existingId) {
  const schema = modules[resource];
  if (!schema) throw new Error('Recurso no válido.');
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Datos no válidos.');
  const result = {};
  for (const [key, label, type, required] of schema.fields) {
    const value = input[key] ?? '';
    if (typeof value !== 'string' && typeof value !== 'number' && !(type === 'tickets' && Array.isArray(value))) throw new Error(`${label}: valor no válido.`);
    if (type === 'tickets') {
      if (!Array.isArray(value) && value !== '') throw new Error('Selecciona los tickets relacionados.');
      result[key] = [...new Set(value || [])];
      if (result[key].some(id => !db.tickets.some(t => t.id === id))) throw new Error('Hay un ticket relacionado que no existe.');
      continue;
    }
    const clean = String(value).trim();
    if (required && !clean) throw new Error(`${label} es obligatorio.`);
    if (clean.length > 5000) throw new Error(`${label} supera el límite de 5000 caracteres.`);
    if (Array.isArray(type) && clean && !type.includes(clean)) throw new Error(`${label}: opción no válida.`);
    if (type === 'date' && clean && (!/^\d{4}-\d{2}-\d{2}$/.test(clean) || Number.isNaN(Date.parse(clean)) || new Date(clean).toISOString().slice(0,10) !== clean)) throw new Error(`${label}: fecha no válida.`);
    if (type === 'number' && clean && (!Number.isFinite(Number(clean)) || Number(clean) < 0)) throw new Error(`${label} debe ser un número positivo.`);
    if (type === 'department' && clean && !db.departments.some(d => d.id === clean)) throw new Error('El departamento no existe.');
    if (type === 'equipment' && clean && !db.equipment.some(e => e.id === clean)) throw new Error('El equipo no existe.');
    result[key] = type === 'number' && clean ? Number(clean) : clean;
  }
  if (resource === 'equipment') {
    for (const key of ['inventory', 'serial']) {
      if (result[key] && db.equipment.some(e => e.id !== existingId && e[key]?.toLowerCase() === result[key].toLowerCase())) throw new Error(`Ya existe un equipo con ese ${key === 'serial' ? 'número de serie' : 'número de inventario'}.`);
    }
    if (result.purchaseDate && result.warrantyUntil && result.warrantyUntil < result.purchaseDate) throw new Error('La garantía no puede terminar antes de la compra.');
  }
  if (result.equipmentId && result.departmentId && db.equipment.find(e => e.id === result.equipmentId)?.departmentId !== result.departmentId) throw new Error('El equipo seleccionado pertenece a otro departamento.');
  if (resource === 'tickets' && ['Resuelto', 'Cerrado'].includes(result.status) && !result.resolution) throw new Error('Registra una solución antes de resolver o cerrar el ticket.');
  if (resource === 'changes' && ['Autorizado', 'En proceso', 'Implementado'].includes(result.status) && !result.approver) throw new Error('Indica quién autoriza el cambio.');
  if (resource === 'changes' && result.status === 'Implementado' && !result.result) throw new Error('Registra el resultado del cambio.');
  if (resource === 'requests' && ['Aprobado', 'En proceso', 'Completado'].includes(result.status) && !result.approver) throw new Error('Indica el responsable de aprobación.');
  if (resource === 'problems' && result.status === 'Resuelto' && (!result.rootCause || !result.solution)) throw new Error('Registra la causa raíz y la solución para resolver el problema.');
  return result;
}
