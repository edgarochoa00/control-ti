# Control TI

Inventario y seguimiento de soporte, sin fijar el tipo de organización. Next.js App Router, React, Radix Themes, Inter y Firebase.

## Desarrollo

```sh
npm install
npm run dev
```

La configuración local usa `CAMPUS_LOCAL_MODE=true` en `.env.local`. La vista de desarrollo tiene una identidad administrativa fija seleccionada por el servidor; no hay selector de perfiles ni inicio de sesión real en este modo. Se deshabilita en producción. El servidor escucha en `127.0.0.1`.

El inventario, las áreas y las solicitudes empiezan vacíos. Hay tres perfiles ficticios de desarrollo, identificados como pruebas. Las escrituras locales usan `data/campus-v2.json`; no se migran los datos anteriores de `data/campus.json` ni los del reporte de referencia. Las pruebas usan carpetas temporales separadas.

## Interfaz y alcance

- Header con navegación horizontal, búsqueda de equipos por nombre, identificador o ubicación, y solicitudes por título o folio. Los resultados abren la ficha dentro de la aplicación.
- Dashboard operativo, inventario en tarjetas o tabla, solicitudes y seguimiento, áreas, personas y permisos, notificaciones.
- Roles y permisos asignados por administración a cada cuenta, con alcance por área. «Tareas asignadas» aparece para personal con permiso de atención, no en la navegación del administrador.
- Captura guiada de equipos y características por tipo, con software instalado, versiones y configuración de trabajo para computadoras, laptops y servidores; formularios de reporte, asignación, programación, atención, espera, resolución, devolución y evaluación.
- Inventario con búsqueda por ubicación y responsable, filtro conjunto de redes e infraestructura y próximas revisiones visibles en fichas y lista. Las revisiones se clasifican según la fecha local; los equipos dados de baja muestran «No aplica».
- Inicio del personal técnico centrado en sus trabajos asignados pendientes y contador de validaciones propias.
- «Catálogos» reúne ubicaciones reutilizables por área, responsables vinculados a cuentas y directorio técnico. Las ubicaciones se editan o archivan sin borrar los vínculos anteriores. La ficha del CI reúne cambios de inventario e intervenciones de incidencias accesibles.
- «Atención de mis CI» permite al responsable del equipo confirmar o pedir otro horario al técnico, incluso sin permiso de reportar. La propuesta, conversación y confirmación quedan registradas; una reasignación o cambio de responsable invalida las propuestas anteriores.
- Analíticas por periodo y área: reportes, cierres, tiempos activos, tiempo hasta cierre, satisfacción, estados del inventario, carga del personal y exportación CSV del rendimiento técnico.
- Clasificación de incidencias, catálogo de servicios, hoja de trabajo con comprobaciones y liberación seguida de encuesta del solicitante. Solo el perfil Jefe de taller asigna la calificación numérica, con motivo; tiene una sección de Calificaciones pendientes. Folios por periodo, SLA configurables y asignación manual o automática por rotación, con especialidad, horario y conflictos de agenda. La automática prioriza a quien lleva más tiempo sin recibir una asignación y desempata por carga; la decisión y candidatos quedan en Seguimiento. Consulta la [cobertura y reglas de gestión de incidencias](docs/gestion-incidencias.md).

«Analíticas» incorpora las cinco etapas solicitadas: Enviadas, En proceso, Terminadas, Liberadas y Calificadas; tablas por departamento y técnico; calificaciones del jefe con su evidencia; filtros, apertura del folio y exportación CSV. Permite distinguir estado actual de avances durante el periodo. La [verificación punto por punto de las fotografías](docs/verificacion-requisitos-incidencias.md) detalla cobertura, casos y compatibilidad.

Los pendientes y el inventario reflejan el estado actual. Reportes, cierres, intervenciones y evaluaciones se filtran por sus respectivas fechas. Las esperas no cuentan como atención activa. No se inventan porcentajes, comparaciones ni disponibilidad histórica.

## Firebase

Los adaptadores de Firebase Authentication y Firestore están implementados. **Esta revisión se validó con almacenamiento local aislado**; no comprueba la conexión ni las operaciones contra Firebase remoto.

1. Completar las variables de `.env.example` en `.env.local`. Las variables públicas y `FIREBASE_PROJECT_ID` deben apuntar al mismo proyecto. Mantener la clave privada exclusivamente en servidor.
2. Habilitar correo/contraseña en Firebase Authentication y crear la cuenta inicial.
3. Aplicar las reglas de `firestore.rules`, que bloquean acceso directo desde clientes. Las operaciones pasan por la API Next.js, que verifica el token y los permisos.
4. Ejecutar `npm run admin:bootstrap -- usuario@dominio.com` para vincular la primera cuenta administrativa. El script rechaza crear otro administrador inicial si ya existe uno activo.
5. Iniciar sesión y asignar los demás accesos desde «Personas y permisos». Para una cuenta nueva, indicar una contraseña inicial de 12 a 128 caracteres; el servidor crea la cuenta en Authentication y registra sus permisos. Si el correo ya existe, conserva su contraseña. La contraseña no se guarda en Firestore ni en la bitácora. Si falla el guardado de permisos, se puede repetir el alta: la cuenta por sí sola no concede acceso al sistema.

Colecciones: `campus_users`, `campus_areas`, `campus_locations`, `campus_equipment`, `campus_tickets`, `campus_events`, `campus_notifications`, `campus_invitations`, `campus_services`, `campus_settings` y `campus_meta`.

El adaptador inicial lee las colecciones en transacción para mantener las invariantes y serializa las escrituras mediante un documento de revisión. Antes de operar con grandes volúmenes debe sustituirse por consultas paginadas, agregados e índices específicos. No incluye adjuntos, correo externo, notificaciones push ni despliegue.

## Validación y estructura

```sh
npm test
npm run build
```

- `components/campus-app.js`: sesión, navegación y búsqueda global.
- `components/campus/`: vistas, formularios, componentes y gráficas.
- `lib/campus/domain.js`: permisos, validaciones, transiciones y bitácora.
- `lib/campus/repository.js`: persistencia local / Firestore.
- `lib/campus/analytics.js` y `reporting.js`: métricas, etapas y exportación.
- `lib/campus/configuration.js` y `coordination.js`: directorios, bitácora CI y acuerdo de atención.
- `app/api/`: rutas del backend. `/api/config` es público; las rutas de datos verifican identidad.
- `tests/`: API, aislamiento, flujo de atención, interfaz y analíticas.
- `docs/legacy/`: respaldo del diseño anterior.

El reporte Agrinova se usa exclusivamente como referencia estructural. No hay importación automática ni autorización para cargar sus registros.

La [evaluación de experiencia y alcance](docs/evaluacion-experiencia.md) detalla la cobertura por perfil, las mejoras aplicadas y las verificaciones pendientes antes de un piloto real.

La [auditoría de roles y casos de uso](docs/auditoria-roles.md) documenta las correcciones de permisos, alcance por área, participación técnica en calificaciones y pérdida de acceso en pantalla. Incluye 38 casos nuevos y la evidencia de la revisión local; la comprobación con Firebase remoto sigue pendiente.

## Registro por invitación

En «Personas y permisos», administración puede generar una liga de solicitante, copiarla y compartirla. Cada liga vence en 24 horas, se usa una sola vez y puede cancelarse. Un correo opcional restringe quién puede usarla. Las invitaciones pendientes aparecen en el historial; las ligas completas solo se muestran al generarlas.

La persona abre `/registro`, crea una cuenta o inicia sesión con una existente, verifica su correo mediante el mensaje de Firebase y pulsa «Activar acceso». El servidor comprueba la cuenta y consume la invitación en la misma transacción que registra al solicitante. Solo concede `tickets.create`, con alcance a todas las áreas para ubicar la falla; no concede inventario ni acceso a reportes ajenos. Una invitación no modifica ni reactiva cuentas ya registradas.

Se guardan hashes de las ligas en `campus_invitations`, cubierta por las mismas reglas de bloqueo de acceso directo. El secreto viaja en el fragmento de la liga, no en la ruta ni en parámetros de consulta. Las consultas públicas de registro leen solo la invitación y las identidades necesarias. Las invitaciones de un administrador desactivado o que perdió su rol dejan de permitir registros. La vista local permite crear/cancelar invitaciones, pero la activación requiere Firebase y correo verificado.
