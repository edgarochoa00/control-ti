export function createSeed() {
  const now = new Date().toISOString();
  const base = (id, code) => ({ id, code, createdAt: now, updatedAt: now });
  const departments = [
    ['d1', 'Sistemas y Computación', 'B · C', 'Coordinación de Sistemas'],
    ['d2', 'Servicios Escolares', 'A', 'Control Escolar'],
    ['d3', 'Centro de Información', 'J', 'Coordinación de Biblioteca'],
    ['d4', 'Administración', 'A', 'Recursos Materiales'],
    ['d5', 'Ingeniería Industrial', 'J', 'Jefatura de Industrial'],
    ['d6', 'Ciencias Básicas', 'D', 'Jefatura de Ciencias Básicas'],
  ].map(([id, name, building, responsible], i) => ({ ...base(id, `DP-${String(i + 1).padStart(3, '0')}`), name, building, responsible, notes: '' }));
  const devices = [
    ['Dell OptiPlex 7010', 'Computadora', 'Dell', 'OptiPlex 7010', 'd1', 'Laboratorio B1', 'En uso'],
    ['HP LaserJet Pro', 'Impresora', 'HP', 'M404dn', 'd2', 'Oficina A2', 'En reparación'],
    ['Cisco Catalyst 2960', 'Switch', 'Cisco', 'Catalyst 2960', 'd1', 'Site de redes B', 'En uso'],
    ['Lenovo ThinkPad E14', 'Laptop', 'Lenovo', 'ThinkPad E14', 'd4', 'Oficina A1', 'En uso'],
    ['Epson PowerLite X49', 'Proyector', 'Epson', 'PowerLite X49', 'd5', 'Aula J3', 'Disponible'],
    ['Ubiquiti UniFi U6', 'Punto de acceso', 'Ubiquiti', 'U6 Lite', 'd3', 'Sala de consulta', 'En uso'],
    ['HP ProDesk 400', 'Computadora', 'HP', 'ProDesk 400 G9', 'd2', 'Ventanilla 1', 'En uso'],
    ['Epson EcoTank L6270', 'Impresora', 'Epson', 'EcoTank L6270', 'd4', 'Oficina A1', 'En uso'],
    ['Dell Latitude 5440', 'Laptop', 'Dell', 'Latitude 5440', 'd6', 'Sala de profesores', 'En uso'],
    ['TP-Link Archer AX55', 'Router', 'TP-Link', 'Archer AX55', 'd6', 'Site D', 'En uso'],
    ['Dell PowerEdge T350', 'Servidor', 'Dell', 'PowerEdge T350', 'd1', 'Site de redes B', 'En uso'],
    ['Lenovo ThinkCentre M70', 'Computadora', 'Lenovo', 'ThinkCentre M70', 'd3', 'Sala de consulta', 'En uso'],
    ['HP EliteDesk 800', 'Computadora', 'HP', 'EliteDesk 800', 'd5', 'Laboratorio J1', 'En reparación'],
    ['Brother HL-L2350DW', 'Impresora', 'Brother', 'HL-L2350DW', 'd3', 'Recepción', 'En uso'],
    ['Dell OptiPlex 3090', 'Computadora', 'Dell', 'OptiPlex 3090', 'd1', 'Laboratorio C2', 'En uso'],
    ['Epson PowerLite E20', 'Proyector', 'Epson', 'PowerLite E20', 'd6', 'Aula D2', 'En uso'],
    ['HP ProBook 450', 'Laptop', 'HP', 'ProBook 450', 'd4', 'Almacén', 'Disponible'],
    ['Cisco SG350', 'Switch', 'Cisco', 'SG350', 'd5', 'Site J', 'En uso'],
    ['Acer Veriton X', 'Computadora', 'Acer', 'Veriton X', 'd1', 'Almacén B', 'Dado de baja'],
    ['HP LaserJet Enterprise', 'Impresora', 'HP', 'M507dn', 'd1', 'Jefatura B', 'En uso'],
  ];
  const equipment = devices.map(([name, type, brand, model, departmentId, location, status], i) => ({
    ...base(`e${i + 1}`, `EQ-${String(i + 1).padStart(3, '0')}`), name, type, brand, model, departmentId, location, status,
    inventory: `TEC-${String(i + 1).padStart(4, '0')}`, serial: `DEMO-${String(i + 1).padStart(6, '0')}`,
    responsible: departments.find(d => d.id === departmentId).responsible, purchaseDate: '2024-08-15', warrantyUntil: '2027-08-15',
    cost: type === 'Computadora' ? 18500 : type === 'Impresora' ? 6200 : 12000, supplier: 'Proveedor de demostración',
    specs: type === 'Computadora' || type === 'Laptop' ? 'Intel Core i5 · 16 GB RAM · SSD 512 GB' : model, notes: 'Registro de ejemplo. Sustituir por la información real del campus.',
  }));
  return {
    meta: { version: 1, demo: true }, departments, equipment,
    tickets: [
      { ...base('t1', 'TK-001'), title: 'Impresora no alimenta papel', departmentId: 'd2', equipmentId: 'e2', requester: 'Control Escolar', priority: 'Alta', status: 'Abierto', assignee: '', description: 'Atasco recurrente al imprimir documentos en la bandeja principal.', resolution: '' },
      { ...base('t2', 'TK-002'), title: 'Equipo no enciende en laboratorio', departmentId: 'd5', equipmentId: 'e13', requester: 'Jefatura de Industrial', priority: 'Alta', status: 'En proceso', assignee: 'Soporte TI', description: 'El equipo no responde al botón de encendido. Revisar fuente de alimentación.', resolution: '' },
      { ...base('t3', 'TK-003'), title: 'Conexión intermitente en biblioteca', departmentId: 'd3', equipmentId: 'e6', requester: 'Coordinación de Biblioteca', priority: 'Media', status: 'En proceso', assignee: 'Soporte TI', description: 'Se reportan desconexiones durante las horas de mayor uso.', resolution: '' },
      { ...base('t4', 'TK-004'), title: 'Instalación de software de laboratorio', departmentId: 'd1', equipmentId: 'e1', requester: 'Coordinación de Sistemas', priority: 'Baja', status: 'Resuelto', assignee: 'Soporte TI', description: 'Instalar las herramientas de desarrollo del semestre.', resolution: 'Se instalaron las herramientas y se verificó su funcionamiento.', closedAt: now },
    ],
    requests: [{ ...base('r1', 'RQ-001'), title: 'Dos computadoras para sala de consulta', departmentId: 'd3', requester: 'Coordinación de Biblioteca', category: 'Equipo', priority: 'Media', status: 'Pendiente', approver: '', description: 'Ampliar la capacidad de consulta digital para estudiantes.', notes: '' }],
    configurations: [{ ...base('c1', 'CF-001'), title: 'Configuración de laboratorio B1', equipmentId: 'e1', os: 'Windows 11 Pro', ip: '192.168.10.21', network: 'Laboratorios · VLAN 10', software: 'Visual Studio Code\nLibreOffice\nGoogle Chrome', notes: 'Configuración de ejemplo; no contiene credenciales.' }],
    changes: [{ ...base('ch1', 'CB-001'), title: 'Actualización de firmware del switch', equipmentId: 'e3', departmentId: 'd1', category: 'Actualización', responsible: 'Soporte TI', scheduledDate: now.slice(0, 10), status: 'Propuesto', approver: '', description: 'Programar actualización de firmware durante una ventana de mantenimiento.', rollback: 'Restaurar la configuración y versión anterior.', result: '' }],
    problems: [{ ...base('p1', 'PR-001'), title: 'Desconexiones recurrentes en biblioteca', departmentId: 'd3', ticketIds: ['t3'], priority: 'Media', status: 'En investigación', responsible: 'Soporte TI', description: 'Investigar la pérdida de conectividad en horas de mayor afluencia.', rootCause: '', solution: '' }],
    activity: [{ id: 'a1', resource: 'system', recordId: '', action: 'Inicialización', label: 'Espacio de demostración creado', actor: 'Sistema', createdAt: now, changes: [] }],
  };
}
