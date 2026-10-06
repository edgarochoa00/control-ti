# Gestión de incidencias: requisitos de los pizarrones

Implementación basada en IMG_1095 e IMG_1096. Las anotaciones ambiguas se resuelven con reglas explícitas y configurables; no se interpretan las marcas ✓ como funciones ya terminadas.

## Cobertura

| Punto | Implementación |
| --- | --- |
| Registro | Reporte con solicitante autenticado, fecha, ubicación, equipo opcional, impacto, contacto y evidencias descriptivas o referencias. |
| Clasificación HW / SW / redes | Hardware, Software, Redes y Otro, administradas mediante «Clasificar y priorizar» o durante la asignación. |
| Prioridad | Baja, Media, Alta y la prioridad Urgente que el proyecto ya tenía. Criterios editables y motivo de decisión registrado. |
| Asignación | Manual o automática entre personas con permiso y alcance de área. Comprueba especialidad, jornada completa y conflictos. La automática usa rotación: prioriza la última asignación más antigua, luego la menor carga estimada pendiente, nombre e ID; administración entra en esa selección solo si tiene un perfil técnico, especialidades u horario configurados. |
| Proceso | Reportado, Asignado, En atención, En espera, Pendiente de validación, Pendiente de evaluación, Pendiente de calificación, Reabierto, Cerrado y Cancelado. |
| Diagnóstico / hoja de trabajo | Diagnóstico, comprobaciones, materiales, repuestos y evidencias. Solo la persona asignada puede editar durante la atención o espera. Las comprobaciones pendientes impiden entregar. |
| Solución / catálogo | Selección de servicio previsto o realizado, trabajo efectuado, tiempo estimado y tiempo activo medido. Se conserva una copia del servicio aplicado. |
| Terminación | El técnico entrega a revisión con diagnóstico y solución obligatorios. |
| Liberación | Quien reportó confirma el funcionamiento o devuelve el trabajo. Después de confirmar, se solicita la encuesta. Administración no puede suplantar esa confirmación. |
| Evaluación y calificación | El solicitante responde una encuesta descriptiva obligatoria. Solo el perfil Jefe de taller con permiso de calificación asigna la nota de 1 a 5 y justifica su decisión. El reporte se cierra después de esa calificación si el problema quedó resuelto. Se conserva `accept` como operación combinada de confirmación y encuesta; ya no recibe una nota del usuario. |
| Histórico | Bitácora de cambios, evaluaciones y filtros por periodo, clasificación, estado y resultado del SLA. La ficha del CI reúne sus cambios y las intervenciones de incidencias que el usuario puede consultar. |
| Coordinación de atención | El técnico asignado propone una hora y se comunica con el responsable del CI. Este confirma o pide otra hora. Solo una confirmación vigente actualiza la programación; se comprueban de nuevo jornada y conflictos. |
| Rotación visible | Al asignar se muestra el orden propuesto; Seguimiento conserva la selección real, orden de candidatos, turno y si fue automática o manual. Cerrar un reporte no borra el turno. |
| Reportes por etapa | Analíticas: Enviadas, En proceso, Terminadas, Liberadas y Calificadas; tablas por departamento y técnico, notas del jefe, listados filtrados, apertura de folios y CSV. Dos modalidades: estado actual y avances del periodo. |
| Usuarios / configuración | Administración configura accesos, especialidades, descripción técnica, días, jornada y zona horaria. «Configuración» administra criterios, SLA y periodos. |
| ID / folio | ID único interno independiente del folio; contador por año y periodo. Los folios anteriores se conservan. |
| Ubicación, datos, equipo y responsable | Ubicaciones en catálogo por área; cuenta vinculada como responsable del CI, independiente del técnico y del reportante. Catálogos también muestra responsables con sus CI y directorio técnico. |
| Asignadas, proceso y terminadas | Tablero por etapa, lista y tareas asignadas según permisos. |
| Catálogo: actividad y duración | «Servicios» permite consultar, crear, editar y archivar actividades. Cambio de fuente de poder: 60 minutos como referencia inicial de la fotografía. |
| A / B / C | Grupo opcional de texto en los servicios; no se inventa una jerarquía o significado obligatorio. |
| Consulta: jefe del taller y técnicos | Todos los usuarios activos consultan servicios activos; solo administración edita y consulta los archivados. |

## Decisiones sobre tiempos

- Primera respuesta: primera clasificación o asignación. Se mide desde el registro; Alta 30 min, Media 240 min y Baja 480 min. Se usan los límites superiores de los intervalos 2–4 y 4–8 horas. Urgente conserva un nivel adicional con 15 min.
- Un nuevo reporte sin clasificar recibe un plazo provisional de prioridad Media, configurable. Permite alertar por falta de primera respuesta antes de que se clasifique, sin permitir al solicitante fijar su propia prioridad. Al clasificar se aplica la prioridad elegida desde el registro original.
- Resolución: entrega para validación desde el registro. Su plazo inicial es 0 (sin límite), porque las fotografías no permiten deducirlo. Puede configurarse por prioridad, de forma independiente de la duración del servicio.
- Las esperas pueden pausar exclusivamente el tiempo de resolución. Siempre se excluyen del tiempo de atención activa.
- Cambiar la configuración no modifica plazos ya asignados. Cambiar la prioridad aplica su política actual, conserva el inicio original y registra el cambio. Reasignar con la misma prioridad conserva la política.
- Devolver el trabajo reabre la incidencia, invalida su terminación anterior y reinicia las comprobaciones. El SLA retoma el plazo desde el registro original, sin borrar la primera respuesta ni las esperas; el intervalo de validación cuenta al reabrir.
- Se muestran los estados Por definir, En plazo, En pausa, Cumplido y Vencido. Los plazos se actualizan en pantalla cada 30 segundos. Las alertas del inicio muestran límites vencidos que aún requieren respuesta o resolución.
- Los otros tiempos sueltos del pizarrón no se convierten en actividades inventadas. Se pueden registrar duraciones de 1 a 10080 minutos en el catálogo, incluyendo 1, 15, 30 y 600 minutos.

## Encuesta del solicitante y calificación del jefe de taller

El solicitante responde puntualidad, solución completa o parcial, actitud del técnico, duración mayor de lo esperado, claridad de la explicación y cuidado del equipo/espacio, además de un comentario. Son respuestas descriptivas, sin estrellas ni nota numérica; no se preseleccionan respuestas favorables. Puntualidad, duración, explicación y cuidado permiten «No aplica» cuando no se pueden juzgar.

Las respuestas incompletas se rechazan. Una respuesta de solución parcial o de falla persistente reabre la incidencia y reinicia sus comprobaciones. La encuesta se conserva y también puede recibir una calificación del jefe de taller, sin cerrar el trabajo que sigue pendiente.

Administración puede asignar el nuevo perfil «Jefe de taller» desde Personas y permisos. Solo ese perfil, con `tickets.grade` y alcance sobre el área, accede a Calificaciones y asigna la nota de 1 a 5 con motivo obligatorio. Solicitantes, técnicos y administradores no pueden poner esa nota. El jefe tampoco puede calificar una visita en la que participó, aunque otro técnico haya terminado el trabajo; la restricción considera todos los participantes de esa visita.

La encuesta registra quién respondió y una copia del técnico, programación, inicio, duración estimada y tiempo activo de esa visita. La calificación registra por separado jefe, fecha y motivo; no modifica las respuestas del solicitante. Cada entrega tiene una versión para impedir respuestas y calificaciones duplicadas sin impedir una nueva encuesta tras otra reparación. Las analíticas incluyen las notas de las atenciones fallidas y exitosas; filtran encuestas por fecha de respuesta y notas por fecha de calificación. Las evaluaciones históricas anteriores se conservan sin inventar respuestas o atribuirlas a un jefe.

## Periodos y compatibilidad

El primer periodo es enero–junio. El segundo empieza en agosto por defecto, como en la fotografía. Julio usa interperiodo (`SOL-2026-IP07-0001`) para que no se pierdan reportes. Administración puede cambiar el segundo periodo a julio–diciembre.

Ejemplo del segundo periodo: `SOL-2026-S2-0001`. El contador reinicia por periodo y año; la zona inicial es America/Mazatlan. El cambio no renumera incidencias existentes. Los folios anteriores aparecen en el filtro «Folios anteriores» y pueden continuar su flujo. Al reclasificar un reporte anterior, la bitácora permite recuperar la primera asignación o inicio de atención como primera respuesta.

Las colecciones incorporadas son `campus_services`, `campus_settings` y `campus_locations`. Las ubicaciones antiguas se normalizan con identificadores estables; los nombres históricos de responsables requieren vinculación explícita a una cuenta para conceder acceso a coordinación. La persistencia local sigue usando `campus-v2.json`; las escrituras Firestore conservan la transacción y el documento de revisión. Las reglas existentes bloquean accesos directos a todas las colecciones. No se requieren nuevas credenciales ni una migración destructiva.

## Validación y límites

`tests/support.test.js` cubre periodos y zona horaria, SLA, pausas y reapertura, especialidad y disponibilidad, rotación automática y carga, archivo de servicios, comprobaciones, encuesta obligatoria y calificación con permisos. Las pruebas de API y de interfaz cubren los nuevos recursos y el flujo completo entre administración, técnico, solicitante y jefe de taller.

Las evidencias son descripciones o referencias; no se añade almacenamiento de archivos adjuntos. Las alertas se muestran al consultar la aplicación; no son correos ni avisos externos en segundo plano. La conexión con Firebase remoto sigue dependiendo de la configuración del proyecto y debe verificarse contra ese entorno antes de usarla en producción.

La [auditoría de roles](auditoria-roles.md) cubre cambios de perfil, revocación de permisos, suspensión después de entregar, inventario sin concesión de lectura, aislamiento por área y peticiones concurrentes de calificación. Al cambiar un rol sin una lista explícita se aplican los permisos iniciales del nuevo rol. Los permisos adicionales siguen requiriendo una concesión administrativa; `tickets.grade` se reserva al jefe. El solicitante activo conserva la validación y encuesta de sus reportes anteriores al cambiar de área. La consulta por asignación técnica exige el área vigente, y la ficha completa del equipo exige permiso de inventario.

La [verificación de los requisitos de las dos capturas de octubre](verificacion-requisitos-incidencias.md) amplía esta cobertura con catálogos, coordinación de horario, bitácora de CI y reportes por etapa. Incluye las pruebas de aislamiento del responsable del CI y la compatibilidad de datos anteriores.
