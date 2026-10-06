# Verificación de los requisitos de gestión de incidencias

Revisión del 6 de octubre de 2026. Referencias: las dos imágenes «WhatsApp Image 2026-10-05 at 10.54.31», proporcionadas por el usuario. Sus listas se usan como requisitos funcionales porque el usuario pidió comprobarlas e implementar lo faltante. Se mantiene la regla acordada: quien reportó contesta una encuesta descriptiva; el jefe de taller asigna la nota numérica.

## Resultado por punto

| N.º | Requisito de las imágenes | Situación encontrada y resultado | Dónde comprobarlo |
| --- | --- | --- | --- |
| 1 | Catálogo de usuarios | Ya existía. Administración da de alta cuentas, modifica perfil, permisos y alcance; se conserva su control exclusivo. | Personas y permisos. |
| 2 | Catálogo de CI | Ya existía. Se conserva inventario, búsqueda, estados y vínculos a áreas. Se añadieron vínculos a ubicación y cuenta responsable. | Equipos. |
| 3 | Información general de cada CI | Ya existía: inventario, tipo, marca, modelo, serie, estado, criticidad, ubicación, responsable, adquisición y revisiones. | Ficha del equipo → Información. |
| 4 | Información específica de cada CI | Ya existía y depende del tipo: CPU, RAM, almacenamiento, sistema operativo, datos de red, puertos, consumibles, lámpara y otros campos pertinentes. | Ficha del equipo → Características. |
| 5 | Catálogo de ubicaciones | Faltaba un catálogo independiente. Se incorporó alta, edición, archivo, búsqueda y reutilización por área, edificio y piso. Las modificaciones actualizan los CI vinculados y su bitácora. | Catálogos → Ubicaciones; registro del equipo → Ubícalo. |
| 6 | Catálogo de responsables de CI | Antes se guardaba principalmente un nombre libre. Ahora se elige una cuenta y el directorio muestra los CI a su cargo. Valida cuenta activa y acceso al área. | Catálogos → Responsables de CI; editar equipo → Responsable del CI. |
| 7 | Catálogo de técnicos | Existían perfiles técnicos en Personas. Se añadió una consulta operativa con especialidades, perfil, jornada y áreas, sin conceder edición de accesos ni mostrar correos. | Catálogos → Técnicos; administración conserva la edición en Personas y permisos. |
| 8 | Catálogo de servicios | Ya existía: actividad, clasificación, grupo opcional, duración, descripción y archivo. Se conserva una copia del servicio usado en cada atención. | Servicios; ficha de la incidencia. |
| 9 | Bitácora para CI | El historial anterior se centraba en inventario. Ahora reúne cambios del equipo, incidencias visibles, asignación, coordinación, trabajo activo, servicio, entrega, liberación, encuesta y nota. Respeta los permisos de cada expediente. | Ficha del equipo → Historial. |
| 10 | Reportes: enviadas, en proceso, terminadas, liberadas y calificadas | Había flujo y métricas generales, pero faltaban los cinco reportes explícitos. Se incorporaron tarjetas, filtros, listado, apertura del folio y exportación CSV. | Analíticas → Seguimiento por etapa. |
| 11 | Incidencias por departamento | Se amplió la distribución general a una tabla con las cinco etapas por departamento/área, dentro del alcance de quien consulta. | Analíticas → Incidencias por departamento. |
| 12 | Tabla por técnico: asignadas, proceso, terminadas, liberadas y calificadas | Se incorporaron las cinco columnas, consulta de los folios contados y conservación de autoría tras reasignaciones. | Analíticas → Resultados del personal técnico. |
| 13 | Mostrar la calificación del técnico | Se muestra la media de notas del jefe, cantidad de notas y detalle de cada atención calificada. No se convierte una puntuación antigua del solicitante en nota del jefe. | Tabla por técnico → Calificación del jefe; pulsar la media para consultar su evidencia. |
| 14 | Comunicación entre técnico y responsable del CI para acordar la hora | Faltaba el acuerdo entre ambas personas. Se añadió conversación interna, propuesta, confirmación o solicitud de otra hora y notificaciones dentro del sistema. Solo la confirmación válida modifica la programación. | Incidencia → Coordinar atención; responsable → Atención de mis CI. |
| 15 | Proceso que muestre la rotación de asignación de técnicos | La selección anterior usaba carga y orden alfabético. Ahora prioriza al técnico elegible que lleva más tiempo sin recibir asignación; desempata por carga, nombre e ID. Se muestra el orden y se registra la decisión real. | Asignar atención → Rotación automática; Seguimiento → Rotación de las asignaciones. |
| 16 | Interfaz gráfica del módulo de incidencias | Ya existían tablero y lista. Se integraron coordinación, nuevos reportes y acceso específico del responsable, con revisión visual en computadora y móvil. | Solicitudes, Tareas asignadas, Atención de mis CI y Analíticas, según permisos. |
| 17 | Gestión de configuraciones terminada antes de operar incidencias | Los catálogos y las fichas requeridos están implementados y conectados al módulo. Los datos reales deben registrarse en la instalación: áreas, ubicaciones, CI, cuentas y responsables. No se insertó información ficticia en la base del proyecto. | Personas y permisos → Áreas → Catálogos → Equipos → Servicios → Configuración. |

Los puntos 3 y 4 se separan para comprobar tanto información general como específica. El punto 10 comprende las cinco etapas pedidas; el 12 comprende las cinco columnas de la tabla técnica. La frase introductoria de la primera imagen se registra como punto 17, además de los requisitos funcionales de ambas capturas.

## Cómo usar lo incorporado

1. Administración registra las cuentas con su perfil y alcance. Configura especialidad y jornada del personal técnico cuando corresponda.
2. Registra las áreas y ubicaciones. Al crear o editar un CI, selecciona su ubicación y la cuenta que será responsable. Una misma persona puede hacerse cargo de varios CI.
3. Quien detecta la falla crea el reporte. Administración, el encargado o el jefe con permiso de gestión clasifican y asignan la atención. La selección automática respeta área, especialidad, jornada y cruces de horario.
4. El técnico asignado abre el expediente y propone una hora al responsable del CI. Este recibe el aviso en Notificaciones y puede entrar en Atención de mis CI, confirmar o pedir otra hora. También pueden registrar mensajes de coordinación.
5. El técnico registra su intervención y entrega la reparación. Quien reportó valida o devuelve el trabajo; después responde la encuesta. El responsable del CI no adquiere esas acciones por el hecho de confirmar el horario.
6. El jefe de taller revisa las respuestas y asigna una nota de 1 a 5 con motivo. No puede calificar una visita en la que participó. La nota y sus tiempos quedan vinculados a esa visita.
7. En Analíticas se consultan las etapas, departamento y técnico. Un conteo abre sus folios; la media de notas abre las atenciones calificadas. Los filtros también se aplican al CSV.

## Reglas de los reportes

**Estado actual:** el periodo selecciona los folios por fecha de envío y cada folio ocupa una sola etapa. Reportado corresponde a Enviadas; Asignado, En atención, En espera y Reabierto a En proceso; Pendiente de validación a Terminadas; Pendiente de evaluación o de calificación a Liberadas; Cerrado con nota real del jefe en la visita actual a Calificadas. Canceladas y cierres antiguos sin esa evidencia se consultan por separado.

En esta modalidad, Asignadas comprende los folios con técnico actual, aunque hayan avanzado o terminado. Las notas de visitas anteriores conservan al técnico de esa visita y pueden verse al pulsar la media. Por eso una visita fallida calificada puede contribuir a la media sin que el folio esté cerrado.

**Avances del periodo:** el periodo se aplica a la fecha real de cada asignación, inicio, entrega, liberación y nota. Un folio puede avanzar en varias etapas durante ese periodo. Se cuenta una vez por etapa y técnico, aunque se reanude o reasigne varias veces. La asignación conserva los técnicos que la recibieron; el trabajo y las notas conservan a sus autores. No se infieren entregas o liberaciones a partir de la fecha de cierre.

Las operaciones anteriores sin identificación suficiente del técnico se conservan en el total y por departamento, sin atribuirlas a una persona distinta. Las notas numéricas históricas sin autor y fecha de calificación del jefe no se usan como notas del jefe.

## Casos de roles y consistencia comprobados

- Responsable sin permiso de reportar: consulta exclusivamente incidencias de sus CI dentro de su área, recibe la propuesta y puede confirmar el horario. No obtiene el inventario completo, correos, catálogo de accesos, asignación, liberación ni calificación.
- Técnico ajeno, reportante que no es responsable, encargado y jefe: no pueden confirmar en nombre del responsable ni proponer en nombre del técnico asignado.
- Cuenta responsable inactiva o sin alcance sobre el área: no coordina ni obtiene acceso por esa relación. Un nombre escrito en un CI antiguo no concede acceso por coincidencia con otra cuenta.
- Propuesta vieja, reasignación, cambio de responsable o programación distinta: se rechaza la confirmación obsoleta. El historial permanece; el responsable anterior pierde el acceso que obtenía exclusivamente por el CI.
- Conflicto de agenda posterior a la propuesta: se comprueba de nuevo al confirmar, sin guardar una programación parcial. El responsable puede pedir otro horario.
- Ubicación archivada: conserva los equipos y el historial; se rechazan nuevos vínculos, incluso al intentar usar el mismo texto libre. Una ubicación vinculada no se traslada a otra área.
- Cierre, cancelación y reasignación: mantienen el turno de rotación y los nombres de la decisión. La recuperación de una asignación antigua usa el evento de su propio folio, no la fecha de otro trabajo del mismo técnico.
- Bitácora del CI: un técnico no recibe incidencias ajenas por tener permiso de inventario. La bitácora solo reúne incidencias que puede consultar.
- Encuesta, nota y reapertura: conservan el reparto de funciones acordado. Una respuesta negativa reabre; la nota del jefe no convierte esa visita fallida en un cierre exitoso.
- Vista del responsable: la propuesta válida muestra la acción de confirmación. No depende de recibir el directorio completo; solo se incluye la información mínima de las personas que coordinan ese expediente.

## Compatibilidad y alcance de la verificación

Las ubicaciones de equipos anteriores se agrupan mediante identificadores estables, preservando nombre, área, edificio y piso. Se muestran inmediatamente en el catálogo y se guardan con la siguiente escritura válida. Los nombres históricos de responsables se conservan como texto: administración debe seleccionar expresamente la cuenta responsable para habilitar coordinación. No se adivinan identidades ni se concede acceso por coincidencia de nombres.

La nueva colección es `campus_locations`. Los responsables y técnicos reutilizan las cuentas existentes; las propuestas y el historial de rotación se conservan en la incidencia. Se mantienen la persistencia local, las transacciones Firestore y las reglas que bloquean escrituras directas desde el cliente.

No se exige asociar un CI a una falla de infraestructura o de un área: esos reportes siguen permitidos. La coordinación con responsable del CI requiere un CI vinculado y una cuenta responsable activa. Confirmar la hora no constituye un bloqueo adicional para iniciar toda atención, pues las capturas piden mostrar el proceso de coordinación, pero no establecen esa restricción global.

## Evidencia de validación

- **117 pruebas aprobadas, 0 fallidas**, después de las correcciones finales. Incluyen dominio, API, persistencia local, permisos, navegación y flujo de la interfaz.
- **Compilación de producción aprobada** mediante `npm run build`.
- Revisión visual en computadora y en un marco móvil de **390 × 700**: catálogos, formulario de ubicación, cinco etapas y confirmación del horario desde la cuenta responsable.
- La prueba visual usa el código real y una base temporal con cuentas e incidencias ficticias. No modifica registros de la instalación ni envía comunicaciones externas.

Archivos de pruebas: [catálogos y bitácora](../tests/configuration.test.js), [coordinación y rotación](../tests/coordination.test.js), [analíticas y etapas](../tests/analytics.test.js), [rutas y persistencia](../tests/api.test.js), [interfaz](../tests/frontend.test.js) y [auditoría de roles](auditoria-roles.md).

Capturas de revisión: [catálogos](../output/requirements-review/catalogos.png), [etapas](../output/requirements-review/reportes-etapas.png), [tabla de técnicos](../output/requirements-review/tabla-tecnicos.png), [horario confirmado](../output/requirements-review/horario-confirmado.png), [historial de rotación](../output/requirements-review/rotacion.png) y [formulario móvil](../output/requirements-review/ubicacion-movil.png).

La ejecución contra Firebase remoto no forma parte de esta evidencia. La validación local confirma el comportamiento implementado; la configuración y conexión de la instalación real se deben comprobar en ese entorno.
