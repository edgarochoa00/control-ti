# Estructura actual de Control TI

El tipo de organización permanece abierto. Los términos de producto son equipos, áreas, personas, solicitudes y atención.

## Navegación

Toda la navegación principal se encuentra en el header: Dashboard, Equipos, Solicitudes, Analíticas, Áreas y Personas y permisos. Se muestran solo las secciones permitidas. El personal que atiende tiene «Tareas asignadas»; el solicitante tiene «Mis reportes». Administración gestiona desde Solicitudes.

La cuenta determina el rol. No existe un selector para alternar la identidad. La vista local de desarrollo queda fija en administración y está señalada como local.

## Flujo

1. Una persona registra la falla, su ubicación y equipo si lo identifica.
2. Administración establece prioridad, responsable, fecha y duración estimada.
3. El responsable inicia la atención, registra diagnóstico y resolución; puede indicar espera.
4. El solicitante revisa el resultado, acepta con evaluación o devuelve con comentario.
5. El historial conserva las intervenciones, devoluciones y evaluaciones. Administración recibe notificaciones dentro del panel.

## Datos y permisos

Usuarios vinculados al UID de Authentication; permisos por operación y alcance por área. Equipos con identificación, ubicación, estado, características por tipo y datos opcionales de adquisición/mantenimiento. Solicitudes con autor, responsable, programación, intervalos de trabajo, historial y evaluaciones.

El backend decide el acceso a cada acción. Ocultar un botón no sustituye la validación. Solo el solicitante puede evaluar su reporte, incluso frente a administración. El modo local no está habilitado en producción.

## Diseño

Interfaz oscura neutra, acento arena, tipografía Inter, Radix Themes para controles, formularios por pasos y resultados de búsqueda dentro del header. Se revisaron como referencias de calidad los proyectos locales Verde Maritime, Drag&drop, Casa del Agua y Mi Primer Atelier; no se modificaron esos proyectos.

Las analíticas diferencian el estado actual de los eventos del periodo y muestran estados vacíos cuando faltan registros. La sección de rendimiento presenta carga, cierres, atención registrada y satisfacción del personal.

## Pendientes para operación real

Configurar y comprobar Firebase remoto, crear cuentas reales, definir áreas y permisos finales, validar el modelo con usuarios y dimensionar consultas/índices según el volumen. No se han importado datos del reporte de referencia.
