# Evaluación de alcance y experiencia de Control TI

Fecha: 24 de septiembre de 2026.

Control TI cubre un flujo básico de inventario y soporte para solicitantes, personal técnico y administradores. Tiene una base funcional para una prueba piloto, pero la revisión del código y las pruebas locales no permiten afirmar que ya satisface todas las necesidades de una organización ni que está listo para operar en producción.

El documento facilitado se utilizó para identificar criterios generales de inventario: identificación, ubicación, responsabilidad, características por tipo, criticidad y trazabilidad. No se incorporaron sus nombres, personas, equipos, direcciones ni estructura organizativa. Su contenido no constituye una especificación completa de soporte ni una autorización para importar datos.

## Cobertura por perfil

| Perfil | Necesidad | Cobertura actual | Límite pendiente |
| --- | --- | --- | --- |
| Solicitante | Reportar sin conocimientos técnicos | Captura guiada de área, equipo opcional, ubicación, descripción e impacto | Sin fotografías ni archivos adjuntos |
| Solicitante | Conocer el avance y confirmar el resultado | Folio, estados, historial, notificaciones internas, evaluación y devolución | Sin avisos por correo o notificaciones externas de soporte |
| Personal técnico | Identificar qué debe atender | Trabajos asignados, ubicación, programación, prioridad e inicio con pendientes propios | Sin vista de calendario para detectar traslapes de trabajo |
| Personal técnico | Registrar la intervención | Inicio, espera con motivo, diagnóstico, solución y tiempo activo | No hay un programa recurrente de mantenimiento preventivo |
| Administración | Organizar equipos y personas | Áreas configurables, permisos por persona y alcance por área, invitaciones y asignación de atención | La conexión y el flujo completo con cuentas reales de Firebase siguen pendientes de validación |
| Administración | Consultar inventario e historial | Identificadores únicos, datos por tipo, responsable, ubicación, dependencias, revisiones y estados de baja | Responsables y ubicaciones detalladas se capturan como texto; no constituyen catálogos jerárquicos completos |
| Administración | Revisar la operación | Analíticas por área y periodo, tiempos activos, cierres, evaluaciones y exportación del rendimiento | No mide disponibilidad histórica; necesita optimización y pruebas de volumen antes de crecer |

## Mejoras aplicadas

- El inicio del personal con permiso de atención y sin permiso de gestión muestra sus trabajos asignados pendientes. Su acceso principal conduce a Tareas asignadas. Las solicitudes entregadas a validación dejan de aparecer como trabajo por atender en ese inicio y en su agenda.
- El contador de reparaciones que la persona debe validar incluye únicamente sus propios reportes.
- La búsqueda del inventario admite ubicación, edificio, piso, puesto, responsable y nombre del área, además de los identificadores y características de identificación existentes.
- El inventario permite agrupar switches, routers, firewalls, puntos de acceso y cableado en Redes e infraestructura.
- Las fichas y la lista muestran la próxima revisión. Se puede filtrar por vencida, hoy, próximos siete días, programada, sin programar y no aplica. Los equipos dados de baja quedan fuera de las revisiones pendientes. Estas etiquetas se calculan con la fecha local; no son recordatorios automáticos ni órdenes de mantenimiento.
- Cuando faltan áreas, la indicación distingue entre quien puede configurarlas y quien debe pedir ayuda a administración.

## Siguientes prioridades

Antes de una prueba con usuarios reales, conectar y validar Firebase, comprobar el ciclo de invitación e inicio de sesión con los tres perfiles y verificar la recuperación de acceso. Definir y probar el procedimiento de respaldo y restauración de datos.

Durante el piloto, observar si un solicitante puede reportar y validar sin ayuda, si un técnico localiza su siguiente trabajo y documenta una intervención, y si administración configura accesos, asigna atención y encuentra revisiones vencidas. Registrar obstáculos, errores, tiempo empleado y comentarios de las personas; no sustituir estas observaciones por las pruebas automatizadas.

Priorizar después adjuntos para explicar fallas, recuperación de contraseña desde la pantalla de acceso, mantenimiento preventivo recurrente, avisos externos y catálogos de responsables o ubicaciones si el piloto demuestra que son necesarios. Para mayor volumen, reemplazar la lectura completa de colecciones por consultas paginadas y agregados específicos.

## Validación realizada

Pasaron las 33 pruebas de la suite existente con los nuevos recorridos de interfaz y una prueba adicional de fechas de revisión, incluidos los límites de mes y la exclusión de equipos dados de baja. La compilación de producción terminó correctamente. Estas comprobaciones cubren funcionamiento local y regresiones; no equivalen a una prueba remota de Firebase ni a una evaluación con personas reales.
