# Auditoría de roles y casos de uso de Control TI

## 1 Resultado y alcance de la revisión

Revisamos los cinco perfiles de Control TI y corregimos nueve problemas de autorización, exposición de información o continuidad del proceso. La regla solicitada queda aplicada: la persona que hizo el reporte responde la encuesta de atención y el jefe de taller asigna la calificación numérica. El administrador conserva la gestión de accesos, pero su perfil no le permite sustituir al solicitante ni calificar las atenciones. El resultado corresponde al código local revisado el 2 de octubre de 2026.

La revisión abarca la consulta de datos, los permisos personalizados, el alcance por área, los cambios de perfil, la suspensión de cuentas, la asignación de técnicos, las acciones del reporte, la evaluación, la calificación y las invitaciones. Comprobamos reglas en el dominio, peticiones a los manejadores HTTP de Next.js y comportamiento de componentes React. También examinamos la persistencia y las reglas de Firestore que acompañan al proyecto. Todas las cuentas y equipos utilizados en las pruebas son ficticios y se guardaron en bases temporales aisladas.

Añadimos 29 casos de dominio identificados como RA01 a RA29, cinco casos HTTP01 a HTTP05 y cuatro casos de interfaz UI01 a UI04. Algunas pruebas contienen varias comprobaciones: UI01 compara los cinco perfiles y UI02 verifica tanto 401 como 403. Estos identificadores permiten encontrar cada escenario en los archivos de pruebas y repetirlo. Los casos nuevos complementan las pruebas previas del proyecto, en lugar de reemplazarlas.

La revisión encontró siete fallos en la primera ejecución de 25 casos. Después se reprodujo otro fallo relacionado con cierres históricos y se corrigió la conservación de datos en pantalla ante la pérdida de acceso. Las pruebas verifican los resultados concretos descritos en este informe; no demuestran que cualquier combinación futura de datos esté libre de errores. La conexión real a Firebase, los tokens emitidos por ese servicio y las reglas desplegadas siguen pendientes de una prueba en el entorno remoto.

Este documento está dirigido a la persona responsable del proyecto y al jefe de taller. Explica qué puede hacer cada perfil, por qué se rechazan ciertos intentos y cómo resolver los casos en los que una cuenta cambia de responsabilidad. Las últimas secciones reúnen la evidencia de ejecución y las condiciones para probar el sistema con usuarios reales.

## 2 Modelo de autorización y matriz de perfiles

Una acción depende de la cuenta activa, sus permisos, el área del registro y su relación con la incidencia. Cada perfil establece los permisos iniciales y un conjunto máximo de capacidades (`roleCapabilities`). Administración puede modificar permisos dentro de ese conjunto; cualquier permiso guardado fuera del perfil se ignora. Un solicitante no puede recibir facultades de gestión por una concesión adicional. La calificación es la excepción: exige simultáneamente perfil de jefe de taller, permiso tickets.grade, alcance sobre el área y ausencia de participación técnica en la visita evaluada.

| Facultad predeterminada | Admin | Solicitante | Técnico | Encargado | Almacén | Jefe de taller |
| --- | --- | --- | --- | --- | --- | --- |
| Registrar fallas | Sí | Sí | No | Sí | No | Sí |
| Consultar inventario de equipos de su alcance | Sí | No | Sí | Sí | No | Sí |
| Consultar componentes de almacén de su alcance | Sí | No | Sí | Sí | Sí | Sí |
| Editar inventario de equipos | Sí | No | No | No | No | No |
| Registrar y editar componentes de almacén | No | No | No | No | Sí | No |
| Clasificar y asignar | Sí | No | No | Sí | No | Sí |
| Atender como persona asignada | No | No | Sí | No | No | No |
| Consultar analíticas visibles | Sí | No | No | Sí | No | Sí |
| Asignar nota de atención y decidir RFC | No | No | No | No | No | Sí |
| Gestionar cuentas e invitaciones | Sí | No | No | No | No | No |
| Configurar catálogo y soporte | Sí | No | No | No | No | No |

Al 11 de noviembre de 2026, almacén dispone de inventario de componentes, estadísticas, ubicaciones y seguimiento de RFC; no tiene Dashboard, Equipos ni Catálogos. El jefe de taller revisa y decide los cambios en «Cambios RFC».

La matriz representa los valores predeterminados. En los permisos ordinarios, el administrador tiene una excepción de acceso general y alcance global. Su perfil no permite atender trabajos técnicos ni asignar la nota del taller. UI01 comprueba que el administrador no tiene la sección Calificaciones y sí conserva Personas y permisos.

Validar una reparación no aparece como facultad general en la matriz porque depende de quién creó el reporte. Cualquier perfil puede ser solicitante de una incidencia propia. En ese caso, solo esa cuenta confirma, devuelve y responde la encuesta de su reporte. Un jefe que reporta una falla también actúa como solicitante para ese expediente, sin poder responder por otras personas.

Tener permiso para consultar analíticas tampoco amplía el conjunto de incidencias devuelto por el servidor. Los cálculos reciben únicamente el inventario y los reportes visibles para la cuenta. Del mismo modo, el permiso de atención exige que la cuenta sea la asignada. Esta combinación evita que un técnico atienda cualquier reporte por el solo hecho de conservar su perfil.

## 3 Método y evidencia de los hallazgos

Examinamos primero el catálogo de perfiles y la función que interpreta permisos. Después seguimos cada petición desde la identificación de la cuenta hasta la selección de registros visibles y la validación de acciones. Contrastamos esos controles con los botones, menús y formularios. Finalmente ejecutamos casos que intentan cruzar el límite de un área, sustituir a otra persona, reutilizar una evaluación o conservar facultades después de cambiar de perfil.

| ID | Problema observado | Corrección aplicada |
| --- | --- | --- |
| H01 | Cambio de rol conserva permisos anteriores | Restablecer permisos iniciales si no hay concesión explícita |
| H02 | Nota incluida en perfiles que no son jefes | Rechazar esa concesión y quitarla del perfil administrador |
| H03 | Técnico consulta historia de un área retirada | Exigir alcance actual también para asignaciones históricas |
| H04 | Cuenta sin reportar recibe selector de equipos | Enviar el selector únicamente con tickets.create |
| H05 | Asignación expone inventario completo sin permiso | Exigir lectura o escritura de inventario para esa colección |
| H06 | Entrega pendiente impide suspender al técnico | Distinguir trabajo operativo de revisión del solicitante o jefe |
| H07 | Participante parcial puede calificar la visita | Registrar participantes por visita y bloquear su calificación |
| H08 | Encuesta nueva altera un cierre histórico calificado | Rechazar evaluación cuando ya existe aceptación con nota |
| H09 | Pantalla conserva datos al rechazar acceso | Descartar datos y formularios ante 401 o 403 |

H01 a H07 se reprodujeron con la primera batería: 18 casos aprobaron y siete fallaron. H02 describe una inconsistencia de configuración, no una calificación indebida consumada: el servidor ya exigía que el perfil fuera jefe, pero permitía almacenar un permiso que no tenía efecto en otros perfiles. La corrección evita presentar una facultad inexistente y evita que quede latente para un cambio posterior de perfil.

H08 se reprodujo al construir un expediente cerrado con una aceptación y nota anteriores al nuevo cuestionario. H09 surgió de la lectura del estado del cliente y quedó cubierto mediante pruebas de rechazo de acceso y respuestas fuera de orden. También alineamos la cola de calificaciones con el alcance por área y la participación técnica; esta mejora acompaña H03 y H07.

No equiparamos un código de rechazo con un fallo del sistema. Una petición ajena puede recibir 404 para no confirmar la existencia de un registro; una cuenta conocida sin facultad recibe 403; una acción incompatible con el estado recibe 409; y un dato inválido recibe 422. En cada escenario se revisa además que el rechazo no modifique el expediente.

## 4 Cambios de perfil y permisos personalizados

RA01 reproduce el cambio de encargado de área a solicitante mediante una actualización que contiene solamente el nuevo rol. Antes de la corrección, la cuenta conservaba lectura de inventario, gestión de incidencias y analíticas porque el registro anterior aportaba su arreglo de permisos. El formulario visual ya reiniciaba esos valores al elegir otro perfil, pero una petición HTTP podía omitirlos. La autorización debía tener el mismo resultado con cualquiera de esas entradas.

Ahora, si cambia el rol y no se envía una lista explícita, el servidor aplica los permisos predeterminados del nuevo perfil. RA01 comprueba que el antiguo encargado conserva únicamente tickets.create. HTTP04 realiza el mismo cambio mediante PATCH, crea un reporte propio con esa cuenta y comprueba que intentar clasificarlo obtiene 403. La lectura posterior de su perfil devuelve únicamente el permiso para reportar.

La administración todavía puede conceder una combinación especial. RA02 modifica una cuenta de observación para darle tickets.manage y comprueba que puede clasificar un reporte del área autorizada. Ese resultado es deliberado: los perfiles son plantillas de acceso y las concesiones expresas forman parte del producto. El cambio queda en el evento Permisos actualizados, con los valores anteriores y nuevos. Para interpretar un acceso especial deben revisarse tanto el rol como esa lista.

La nota del jefe tiene una condición adicional. Una petición que concede tickets.grade a un técnico se rechaza con 422. El perfil administrador tampoco incluye ese permiso entre sus valores iniciales. La función de autorización sigue negando la nota a cualquier perfil distinto de chief, aunque una base anterior contenga el permiso. Cuando se edita un registro anterior sin pedir esa concesión, se elimina el valor incompatible del conjunto ordinario conservado.

RA21 comprueba que administración no puede modificar su propio acceso. Esto evita que un ajuste accidental deje a la misma cuenta sin facultad para corregirlo. Otra cuenta administradora activa puede realizar el cambio. RA22 prueba que solicitantes, técnicos, encargados y jefes no administran usuarios, catálogo ni configuración general por el hecho de tener facultades operativas.

Estas reglas no cambian por sí solas el alcance del antiguo encargado: si ya tenía todas las áreas, conserva ese alcance hasta que administración lo modifique. Los permisos y las áreas son dimensiones diferentes. El registro de auditoría permite verificar qué se cambió y cuál de esas dimensiones permaneció vigente.

## 5 Alcance por área y consulta de incidencias

RA03 comprueba una retirada de área después de cerrar una atención. El técnico había trabajado en el área A y después administración limitó su cuenta al área B. Antes del ajuste, la relación histórica de persona asignada bastaba para conservar acceso al reporte de A. Aunque ya no podía actuar sobre él, recibía su contenido, encuestas, contacto e historial. La regla de consulta estaba menos restringida que la regla de trabajo.

Corregimos esa diferencia: para ver un expediente por asignación técnica se requiere tickets.work y alcance actual sobre su área. Después de retirar A, RA03 verifica que el técnico no recibe el reporte ni sus eventos. Tampoco recibe equipos de esa área. El expediente permanece en la base y sigue disponible para el solicitante original y para las cuentas de gestión o calificación que tengan alcance sobre A.

RA11 cubre a dos solicitantes de áreas distintas. La cuenta B no recibe el reporte de la cuenta A y no puede confirmarlo. El intento de liberación devuelve 404. RA12 hace la misma comprobación con un encargado limitado a A y un reporte de B: no aparece en su consulta y no puede clasificarlo. Conocer el identificador del reporte no amplía la autorización.

Existe una excepción de propiedad deliberada. RA04 cambia de área al solicitante original y le retira incluso el permiso de crear nuevas fallas. La cuenta activa conserva su reporte anterior, puede confirmar el trabajo entregado y responder la encuesta pendiente. Esa continuidad se basa en requesterId, no en una concesión de gestión. Así se evita perder la evaluación de una reparación que la persona sí solicitó antes de cambiar de responsabilidad.

RA10 combina esa excepción con el perfil jefe de taller. Un jefe que reportó en A puede seguir consultando su propio expediente cuando pasa a B. Sin embargo, su relación como solicitante no le concede la facultad de calificar un trabajo de A. El intento devuelve 403. La cola de calificaciones utiliza la misma regla de área y no ofrece ese expediente para poner una nota.

La política adoptada permite al reportante activo terminar sus asuntos propios, pero limita la consulta obtenida por una asignación técnica al alcance vigente. Este comportamiento es distinto para cada relación y está cubierto por pruebas separadas. Si la organización decide retirar también el acceso a reportes propios, deberá definir cómo recuperará las evaluaciones pendientes antes de cambiar esa política.

## 6 Inventario y mínima información para reportar

El inventario incluye información que no se necesita para responder una encuesta: costos, proveedor, especificaciones, mantenimiento y cambios anteriores. Revisamos por separado la consulta completa de equipos y el selector mínimo que aparece al crear un reporte. Reducir lo que muestra una ficha visual no basta si la respuesta del servidor todavía contiene todos esos campos.

RA05 usa una cuenta activa sin tickets.create ni permisos de inventario. Antes recibía nombres, números de inventario, ubicación e identificadores en equipmentOptions por tener un área asignada. Después de la corrección, ese selector se entrega únicamente cuando la cuenta tiene permiso para crear fallas. La prueba verifica que no recibe ni el selector ni la colección completa de equipos. Puede conservar acceso a sus reportes propios anteriores si los tiene.

RA06 limita al técnico a tickets.work y le asigna un reporte. Antes, esa asignación habilitaba la entrega del equipo completo aunque se hubiera retirado inventory.read. La nueva selección de datos exige inventory.read o inventory.write y alcance actual para devolver equipos. El técnico puede seguir trabajando el reporte y consultar su diagnóstico, ubicación y bitácora, pero no recibe los datos de compras ni los eventos del equipo.

Para mantener el contexto del expediente, los nuevos reportes conservan equipmentName al crearse. Ese nombre identifica el equipo sin devolver su ficha completa. La pantalla lo usa cuando la cuenta no tiene acceso al inventario. El nombre es una referencia histórica del reporte y puede diferir del nombre actual si después cambia el activo. Un expediente anterior que no guarde ese campo puede mostrar que el equipo no está identificado dentro de ese acceso.

HTTP01 prueba estas restricciones a través de los manejadores reales de consulta. La colección de equipos devuelve una lista vacía y consultar un identificador concreto devuelve 404; el reporte asignado continúa visible con su nombre de equipo. Así se comprueba que la protección no depende de ocultar la navegación Equipos en el cliente.

Los técnicos, encargados y jefes con permisos predeterminados sí conservan lectura de inventario dentro de su alcance. No se creó una separación adicional entre campos técnicos y financieros para esos perfiles: inventory.read permite la ficha disponible en el producto. Si se necesita que ciertos lectores vean solo características técnicas, será necesario definir otro permiso o una proyección específica. La corrección de esta revisión evita la consulta completa cuando no existe ningún permiso de inventario.

## 7 Asignación y responsabilidad de la atención

RA13 demuestra que tickets.work no autoriza a atender reportes de otras personas asignadas. Creamos un segundo técnico dentro de la misma área, mantuvimos la asignación en el primero e intentamos iniciar desde el segundo. La operación recibió 404 porque el expediente no era visible por esa relación. Un encargado que sí podía consultar el reporte recibió 403 al intentar iniciarlo, porque no era la persona asignada ni tenía el permiso técnico correspondiente.

Para asignar, el sistema comprueba permiso de gestión, área del reporte, cuenta activa de quien atenderá, permiso de trabajo, alcance del técnico, especialidad, jornada y ausencia de cruces. La clasificación y la duración previstas se validan en el servidor. No se acepta que el cliente declare simplemente que alguien está disponible. Las pruebas previas de soporte cubren la especialidad incompatible, el día fuera de jornada, el final fuera del horario y la elección automática de una persona compatible.

RA25 comprueba un caso de visibilidad parcial. Un técnico compartido atiende las áreas A y B. El encargado de A no puede ver el expediente de B, pero intenta asignar a esa misma persona durante su horario ya ocupado en B. La comprobación usa la base completa dentro de la operación y rechaza el cruce. No se devuelve el reporte ajeno para justificar el bloqueo; se indica que el técnico ya tiene trabajo en ese horario.

La revisión también confirma que asignar requiere un estado compatible. Se puede cambiar una solicitud reportada, asignada, en espera o reabierta. Durante la atención y las revisiones se bloquea una reasignación ordinaria. Esta regla conserva la relación entre quien trabaja, los intervalos registrados y el resultado enviado. Un técnico puede poner la atención en espera con motivo para que gestión reorganice el trabajo sin borrar el tiempo anterior.

La persona asignada puede completar la hoja de trabajo en atención o espera. Entregar requiere diagnóstico, trabajo realizado y comprobaciones terminadas. El solicitante no puede editar esa hoja y un administrador que solo gestiona no puede registrar atención en nombre del técnico. Los nombres y las fechas de bitácora se obtienen de la cuenta y del servidor.

La asignación automática utiliza especialidad, horario y carga de trabajos que todavía requieren intervención. Los expedientes pendientes de validación, encuesta o nota no ocupan un intervalo técnico nuevo. Permanecen visibles para seguimiento, pero se excluyen de la comparación de cruces. Esa distinción permite atender nuevas incidencias mientras el solicitante y el jefe terminan las etapas administrativas de la visita entregada.

## 8 Suspensión y cambios de alcance con trabajo pendiente

H06 era un bloqueo de continuidad: una reparación entregada seguía contándose como trabajo técnico activo para impedir cambios de acceso. Administración no podía suspender a la persona asignada ni retirar su permiso de trabajo mientras el solicitante validaba o el jefe calificaba. Sin embargo, esa persona ya no tenía una acción técnica pendiente en esa etapa y las operaciones posteriores correspondían a otras cuentas.

RA07 entrega una reparación, suspende al técnico y verifica que su consulta obtiene 403. La persona que reportó puede confirmar y responder la encuesta; el jefe puede asignar la nota y cerrar el expediente. La evaluación conserva el identificador del técnico suspendido. No se reemplaza por el nombre de otra persona ni se eliminan los tiempos registrados, porque la suspensión cambia el acceso futuro y no la autoría histórica.

HTTP05 verifica el rechazo mediante peticiones posteriores a la suspensión. Tanto snapshot como la consulta individual del reporte y el intento de iniciar atención reciben 403. La cuenta sigue existiendo en la base para conservar atribución, pero actorFor no la acepta como una identidad activa. La verificación se hace en cada operación, no solamente al abrir la sesión.

RA29 cubre una reparación entregada por una persona que después fue suspendida y que el solicitante devuelve por falla persistente. El reporte cambia a Reabierto y gestión lo asigna a un segundo técnico activo. Se conserva la bitácora del primero y cambia la responsabilidad de la nueva intervención. Una persona inactiva no reaparece como candidata válida en la asignación.

RA08 conserva la protección para trabajo que todavía requiere intervención. Si el técnico tiene una solicitud asignada u operativa, retirar su acceso, permiso de trabajo o área se rechaza con 422 hasta reorganizar ese trabajo. Esto evita dejar un responsable imposible de usar en una incidencia operativa. Cuando el reporte está en atención, la reasignación ordinaria requiere ponerlo antes en espera; si es necesario cancelarlo, gestión debe explicar el motivo y la historia permanece registrada.

Ese último comportamiento es una condición operativa vigente, no una demostración de suspensión urgente. El producto no incorpora una acción específica que suspenda inmediatamente una cuenta y redistribuya todos sus trabajos en curso. Debe definirse ese procedimiento antes de una operación que requiera revocación de emergencia, especialmente si el técnico no está disponible. La revisión automatizada comprobó suspensión después de entrega y bloqueo de cambios que dejarían asignaciones operativas inconsistentes.

## 9 Validación reservada a quien hizo el reporte

RA14 establece una separación entre gestión del sistema y confirmación de la reparación. El administrador puede consultar y organizar el expediente, pero al intentar liberarlo recibe 403 cuando no es el reportante. También recibe 403 al intentar responder la encuesta ajena. Después de que el solicitante responde, el administrador vuelve a recibir 403 si intenta colocar la nota. La gestión general no sustituye a las personas que deben aportar evidencia de la atención.

Una entrega técnica deja el reporte en Pendiente de validación. Quien reportó puede confirmar el funcionamiento con un comentario o devolver la incidencia porque la falla continúa. Confirmar registra quién liberó el trabajo, cuándo lo hizo y qué comentó; después pasa a Pendiente de evaluación. Devolver conserva un registro de rechazo y reabre la atención, de modo que el técnico pueda revisar nuevamente el problema.

La validación no es una facultad que pueda concederse a cualquiera mediante un permiso genérico. Se compara la cuenta autenticada con requesterId del expediente. Tampoco se confía en requesterId o requesterName enviados por el cliente: crear un reporte establece esos valores a partir de la identidad activa. Las pruebas previas de API intentan manipular prioridad, estado y solicitante al registrar la falla y verifican su rechazo.

RA11 prueba que conocer una incidencia ajena no habilita su confirmación. RA04 comprueba la continuidad de la validación propia tras un cambio de área o la retirada del permiso de crear nuevos reportes. La cuenta debe seguir activa; una persona suspendida no puede completar el proceso. De ese modo se separa perder la facultad de crear reportes de perder completamente el acceso al sistema.

El comando compatible accept confirma y responde la encuesta en la misma petición, pero sigue exigiendo las seis respuestas válidas. No acepta una nota numérica como sustituto. La acción release conserva la separación visible entre confirmar y contestar. Ambas rutas terminan con la misma regla de calificación independiente cuando la encuesta indica que el problema se resolvió.

El sistema no tiene una sustitución automática del reportante cuando esa persona deja la organización o queda inactiva. Los casos ensayados no atribuyen una confirmación a otra cuenta para cerrar más rápido. Si ese caso operativo se presenta, la organización deberá definir una delegación de validación con motivo y autoría propia; hasta entonces el expediente seguirá pendiente o podrá cancelarse con explicación por una cuenta de gestión autorizada.

## 10 Encuesta descriptiva y control de respuestas

La encuesta contiene seis preguntas obligatorias: puntualidad, solución del problema, actitud del técnico, duración mayor de lo esperado, claridad de la explicación y cuidado del equipo o espacio. Se responde con opciones descriptivas. Las preguntas que permiten no aplicar incluyen esa alternativa de manera expresa. No se seleccionan respuestas favorables automáticamente y el comentario del solicitante es obligatorio.

RA17 envía la encuesta correcta junto con rating: 5 para intentar introducir una nota desde el solicitante. El servidor rechaza la petición con 422 porque ese campo no pertenece a la acción evaluate. La prueba también intenta añadir gradedBy al comando de calificación; ese campo se rechaza, ya que la identidad del jefe se toma de la sesión. Después del rechazo la encuesta guardada conserva rating nulo.

Las pruebas de soporte intentan enviar una respuesta numérica para actitud, omitir una pregunta y evaluar antes de liberar. Esos casos se rechazan. Tener un comentario favorable no compensa una encuesta incompleta. Al recibirla, el sistema conserva una copia del resultado técnico, programación, comienzo, estimación y tiempo activo de la visita. Esas referencias permiten al jefe comparar lo declarado con el trabajo registrado.

La respuesta problemSolved determina el siguiente paso. Si indica solución completa, el reporte pasa a Pendiente de calificación y todavía no tiene fecha de cierre. Si indica solución parcial o que la falla continúa, se reabre la atención. Se conserva la encuesta negativa para que también sea revisada por el jefe; no se borra para mejorar artificialmente los resultados del técnico.

RA16 califica una visita negativa después de que el trabajo ya fue asignado nuevamente. La nota se incorpora a esa evaluación, pero el reporte sigue Asignado y closedAt permanece nulo. Una calificación anterior no puede cerrar una intervención nueva que todavía requiere trabajo. Las pruebas previas verifican además que cada visita conserva sus propios minutos y que ambas notas participan en las analíticas.

RA18 intenta responder otra vez y reemplazar una nota ya registrada. Ambos intentos reciben 409 y una comparación completa de la base confirma que no cambió el estado, la encuesta ni la historia. El control usa la versión de resolución de cada entrega, por lo que una visita nueva permite otra encuesta sin habilitar duplicaciones de la visita anterior. La separación entre respuestas y nota permite identificar con claridad quién afirmó cada cosa.

## 11 Calificación exclusiva del jefe y conflictos de interés

RA15 prueba dos restricciones independientes. Un jefe con alcance sobre el área pero sin tickets.grade no puede colocar una nota y recibe 403. Un jefe de otra área no puede acceder al expediente y obtiene 404. El perfil por sí solo no basta para calificar. Administración debe conceder la facultad y el área correspondiente, y la cuenta debe seguir activa cuando envía la petición.

H07 mostraba un conflicto cuando había varios participantes. La protección anterior impedía al jefe calificar si era el último técnico asignado, pero no si había trabajado parte de la visita y luego se cambiaba la asignación. RA09 reproduce esa secuencia: el jefe inicia, pone el trabajo en espera, un técnico distinto continúa y entrega, y el solicitante responde. Antes, el jefe podía poner una nota sobre una visita en la que había intervenido.

Ahora el sistema registra cycleContributorIds durante la atención y conserva contributorIds en la encuesta. La comprobación de calificación considera a todos esos participantes, además de la persona asignada al entregar. RA09 verifica que el jefe participante recibe 403 y que un segundo jefe independiente puede calificar. El motivo de nota es obligatorio, el valor es entero entre uno y cinco y los datos de autoría se obtienen de la cuenta activa.

RA27 comprueba que la restricción se aplica a cada visita. Un jefe participó en una intervención que no resolvió el problema; otro técnico realizó la siguiente y obtuvo una nueva encuesta favorable. El jefe puede calificar esa segunda visita independiente y cerrar la atención correspondiente, pero continúa sin poder poner nota sobre su visita propia. Reiniciar la lista al reabrir evita bloquear por siempre un expediente en el que trabajó alguna vez.

RA28 cubre encuestas anteriores que no tienen la lista nueva de participantes. La comprobación usa las bitácoras disponibles hasta la fecha de la encuesta y desde el comienzo guardado de la visita. Cuando no existe un comienzo, utiliza la evidencia histórica disponible de manera conservadora. No inventa participantes ni atribuciones para registros que carezcan completamente de evidencia; esa limitación debe considerarse al revisar datos antiguos.

La interfaz usa el mismo criterio para el botón, el selector y la cola de calificaciones. UI04 muestra un expediente de participación propia, otro fuera del área y uno válido; solo el válido aparece para calificar. Esta coincidencia evita ofrecer una acción que el servidor rechazará y conserva el rechazo de servidor para cualquier petición enviada directamente.

## 12 Cierres históricos y revisiones posteriores

H08 se relacionaba con la compatibilidad del nuevo cuestionario. El servidor permitía evaluar ciertos expedientes Cerrados para que un registro anterior sin encuesta pudiera completar el proceso. Sin embargo, esa condición también aceptaba una encuesta nueva en un cierre histórico que ya tenía una aceptación y nota numérica guardadas. Si la nueva respuesta decía que la falla continuaba, el expediente cerrado se reabría y alteraba un resultado ya registrado.

RA26 construye ese registro anterior con estado Cerrado, fecha de cierre y una aceptación con nota cuatro. La cuenta del solicitante intenta enviar una encuesta negativa. Antes de la corrección, la operación era aceptada. Después obtiene 409 y la comparación de la base demuestra que la fecha, el estado y la nota anterior permanecen iguales. La protección del servidor coincide ahora con la condición que ya ocultaba esa opción en la interfaz.

Se conserva una ruta limitada para un expediente histórico Cerrado que todavía no tenga aceptación con nota. Ese registro puede recibir la encuesta descriptiva de su solicitante original y pasar a la revisión del jefe, o reabrirse si el problema persiste. El control de versión sigue impidiendo otra encuesta sobre la misma entrega. La compatibilidad no atribuye una nota antigua a un jefe ni crea respuestas retrospectivas que nadie proporcionó.

Los registros nuevos terminan por la secuencia explícita de entrega, confirmación, encuesta y nota. La nota cierra únicamente cuando pertenece a la versión actual, la encuesta indica solución y el estado es Pendiente de calificación. Si la evaluación corresponde a una visita anterior fallida, se conserva como parte de la historia y no modifica la responsabilidad de la intervención vigente.

HTTP02 comprueba dos intentos concurrentes de nota sobre la misma evaluación. Uno recibe 200 y el otro 409. La lectura posterior contiene una sola evaluación calificada y un solo evento de nota. La prueba se realiza con la cola de persistencia local; confirma que ese adaptador no permite sobrescribir la primera nota mediante peticiones simultáneas. La transacción remota requiere su propia verificación en Firebase.

No añadimos una acción de editar calificaciones ya emitidas ni una anulación administrativa silenciosa. Una solicitud de rectificación necesitaría registrar el motivo, la nueva decisión y la autoría, conservando la anterior. Tampoco se incluye un comando genérico para reabrir cierres nuevos ya calificados. Esa decisión de producto debe distinguirse del rechazo de una reparación todavía pendiente, que sí forma parte del flujo actual y está comprobado.

## 13 Inventario editable áreas y recursos compartidos

RA19 revisa que un permiso de escritura no permita trasladar equipos cruzando un área ajena. Una cuenta con inventory.write en A intenta mover un equipo de A hacia B y recibe 403. Después intenta traer a A un equipo cuyo origen es B y también obtiene 403. Se necesita alcance sobre el registro anterior y sobre el área de destino; controlar solamente uno de esos extremos dejaría una vía para modificar información de otra unidad.

El mismo permiso sí permite consultar la ficha dentro del alcance aunque no se haya marcado inventory.read por separado. Esto es deliberado: editar requiere conocer el registro disponible. La prueba verifica que la cuenta recibe solo el equipo de A. Los reportes activos impiden trasladar un equipo de área hasta resolver las solicitudes relacionadas, de modo que la ubicación operativa no cambie por debajo de una atención pendiente.

RA20 examina areas.write. La cuenta tiene ese permiso, pero un alcance limitado a A: intentar crear otra área recibe 403. Después administración le otorga alcance global y la creación funciona. La gestión de áreas requiere ambos elementos porque crear una nueva unidad modificaría el conjunto sobre el que trabajan otras cuentas. No se presupone que el nombre de solicitante impida una concesión explícita de esa facultad.

Las dependencias de un equipo se validan como activos existentes, distintos del propio registro y accesibles dentro del alcance de quien edita. Los números de inventario y de serie no pueden duplicarse con otro equipo. Estos controles pertenecen al registro del activo y se ejecutan después de validar el permiso; no convierten una relación con un equipo en permiso para consultar todas sus incidencias.

RA22 confirma que las facultades de gestión de tickets del encargado y del jefe no dan edición del catálogo de servicios ni de la política de soporte. Esos recursos requieren perfil administrador. Se puede consultar un servicio activo para orientar la atención, pero cambiar su duración o archivarlo es una acción diferente. Las pruebas previas comprueban que archivar un servicio no cambia la copia histórica guardada en un reporte.

Las áreas visibles también sirven para interpretar reportes propios anteriores. Una cuenta puede recibir el nombre del área de uno de esos expedientes aunque ya no pueda crear ahí una falla. Ese contexto no habilita edición ni consulta general de equipos. La autorización de cada recurso se aplica por separado, lo que permite conservar una historia comprensible sin conceder acceso operativo adicional a una unidad retirada.

## 14 Directorio notificaciones y registro por invitación

RA23 comprueba que un solicitante recibe únicamente su propio registro de usuario en el directorio visible. No se devuelve su correo en esa proyección ni la lista completa de cuentas de la organización. Las cuentas con gestión sí reciben perfiles técnicos activos relacionados con su alcance para asignar trabajos; administración conserva el directorio completo necesario para administrar accesos. La lista de personas y la lista de reportes se filtran por reglas distintas.

Las notificaciones se limitan a userId de la cuenta activa y a reportes que todavía puede consultar. RA23 intenta marcar como leída una notificación destinada al técnico desde el solicitante y obtiene 404. Un evento de ticket puede consultarse únicamente cuando el ticket es visible. Al retirar el área del técnico, RA03 verifica también la desaparición de los eventos de ese reporte en su respuesta.

RA24 confirma que generar o listar invitaciones requiere administración. Un jefe de taller no puede crear una liga por sus facultades de taller. El registro por invitación concede exclusivamente el rol solicitante, alcance global y tickets.create. No acepta que una persona invitada elija convertirse en técnico, encargado o administrador; las concesiones posteriores corresponden a una cuenta administradora activa.

Las invitaciones utilizan tokens aleatorios, guardan el hash y vencen en 24 horas. La consulta pública informa si el correo está restringido y la expiración, sin devolver el correo reservado ni el inventario. El canje exige cuenta con correo verificado y, cuando la invitación indica un destinatario, coincidencia de correo. Una liga cancelada, vencida, utilizada o emitida por un administrador que perdió acceso deja de funcionar.

Las pruebas previas cubren el canje duplicado, las invitaciones canceladas y los dos intentos simultáneos sobre la misma liga en persistencia local. También verifican que un error de correo o verificación no consume la invitación. El registro público no reactiva ni cambia permisos de una cuenta ya registrada. La emisión de ligas desde la interfaz se probó sin enviarlas a personas reales.

La creación administrativa de cuentas mantiene separadas las credenciales de los permisos de aplicación. La contraseña inicial no se guarda en el expediente ni se devuelve en respuestas. Si la preparación de Authentication termina y después falla la escritura del perfil, esa cuenta todavía carece de acceso a Control TI. El reintento puede vincularla sin cambiar su contraseña. Esa ruta tiene pruebas con un proveedor simulado y queda pendiente de validación contra Firebase real.

## 15 Identificación y protección de las peticiones HTTP

La API obtiene la identidad en el servidor y después busca una cuenta activa en la base del proyecto. En Firebase, el código verifica el token de Authentication con comprobación de revocación. El identificador resultante no proviene de un campo del reporte. El acceso de aplicación depende además de la cuenta local de permisos: un token válido no concede facultades de taller si esa cuenta está suspendida o ya perdió el permiso.

En vista local, fuera de las pruebas, el servidor elige local-admin y rechaza una cabecera que intente cambiar la identidad. Ese modo solo se acepta en direcciones de equipo local y no se activa en producción. Las cabeceras especiales usadas por esta batería necesitan NODE_ENV de prueba y CAMPUS_TEST_IDENTITIES. Las pruebas existentes verifican que deshabilitar esa excepción impide suplantar al técnico mediante la cabecera.

HTTP03 retira tickets.grade del jefe y luego intenta calificar usando la misma identidad de sesión. El servidor recibe la petición, lee el perfil vigente y devuelve 403. La nota permanece nula. Este resultado comprueba la reevaluación del permiso de aplicación en la siguiente operación; no depende de que la persona haya cerrado y abierto sesión. HTTP04 verifica el mismo principio al cambiar un perfil de gestión por uno de solicitante.

Las rutas de escritura exigen JSON, limitan el tamaño del cuerpo y rechazan propiedades no permitidas por cada acción. Se verifica que el origen coincida con el servidor y se rechaza sec-fetch-site con valor cross-site. Las pruebas previas intentan escribir desde un origen externo, enviar JSON roto, crear eventos manualmente y usar recursos desconocidos. Esos intentos son rechazados con códigos acordes al tipo de problema.

Consultar por identificador pasa por el mismo conjunto visible que listar o buscar. HTTP01 prueba que el técnico sin inventario no recupera el equipo mediante una consulta individual. Los filtros de búsqueda se aplican después de limitar la respuesta a la cuenta. Las rutas no implementan borrado de expedientes y una petición DELETE obtiene 405.

Esta revisión no hizo una prueba de penetración completa del despliegue ni midió intentos masivos de acceso. Los controles descritos son hechos del código y de las pruebas locales. La política de límites de tráfico, las cookies del entorno, los encabezados del alojamiento y los permisos del servicio de Firebase requieren comprobarse donde vaya a operar la aplicación. No se revisaron secretos ni se publicaron credenciales en los registros de prueba.

## 16 Menús formularios y pérdida de acceso en pantalla

UI01 compara la navegación de solicitante, técnico, encargado, jefe y administrador. Verifica que Personas y permisos solo aparezca para administración, Calificaciones para el jefe y Tareas asignadas para el técnico con sus permisos iniciales. Analíticas aparece para los perfiles que la tienen. También intenta llegar a Personas y permisos cambiando manualmente el hash desde los perfiles no administradores y comprueba que no aparece el formulario de alta.

La navegación es una ayuda de uso; el servidor conserva los controles aunque alguien prepare una petición fuera de los botones. RA14, RA17 y HTTP03 prueban precisamente acciones directas que no deberían estar disponibles para esa persona. La protección no depende de que el usuario respete el menú ni de que conserve intacto el código del cliente.

H09 se encontró al revisar la actualización de snapshot. Antes, si una cuenta perdía acceso y el servidor rechazaba la consulta, la pantalla conservaba la base anterior y solo mostraba un error. Eso mantenía abiertos datos y formularios que la cuenta ya no podía recuperar. Corregimos la función común de peticiones para descartar la base y cerrar el modal al recibir 401 o 403, además de presentar el motivo recibido.

UI02 carga una pantalla con datos, abre un formulario y después simula la pérdida de acceso. Prueba 401 y 403 por separado. En ambos casos desaparecen navegación, formulario y nombre de la cuenta anterior. La persona puede reintentar o cerrar sesión cuando corresponde, pero no sigue usando la pantalla anterior como si todavía tuviera acceso.

UI03 comprueba el orden de respuestas. Envía dos actualizaciones, hace que una respuesta rechace el acceso y después entrega otra respuesta antigua que contiene datos válidos de antes. Un contador de generación impide que esa respuesta antigua restaure la información descartada. El ensayo termina sin navegación ni datos de la cuenta anterior. Volver a enfocar la ventana solicita una actualización para consultar el acceso vigente.

Esta mejora actúa cuando llega un rechazo o una actualización de permisos. No puede retirar capturas, archivos descargados ni información que una persona ya haya visto. Tampoco promete una notificación inmediata mientras la ventana permanece abierta e inactiva: el sistema comprueba permisos en cada petición y vuelve a consultar al recuperar foco o actualizar. UI04 completa la revisión visual de acciones al excluir de la cola las encuestas de participación técnica propia y las áreas ajenas.

## 17 Ejecución reproducible y relación con los casos

La ejecución final de npm test terminó con 84 pruebas aprobadas, cero fallos, cero cancelaciones y cero pruebas omitidas. La duración registrada fue aproximadamente 8.5 segundos. El conteo incluye subpruebas del conjunto anterior, por lo que no debe confundirse con 84 escenarios nuevos de autorización. Esta revisión añadió 38 casos identificados: 29 de dominio, cinco HTTP y cuatro de interfaz.

| Evidencia | Resultado | Archivo o comando |
| --- | --- | --- |
| Primera batería de 25 casos | 18 aprobados y 7 fallos reproducidos | tests/roles-audit.test.js en su primera ejecución |
| Caso histórico adicional | Fallo reproducido antes del ajuste | RA26 y registro temporal correspondiente |
| Casos de dominio finales | 29 aprobados | tests/roles-audit.test.js |
| Casos HTTP finales | 5 aprobados | tests/roles-api.test.js |
| Casos nuevos de interfaz | 4 aprobados | tests/frontend.test.js identificadores UI01 a UI04 |
| Regresión completa | 84 aprobados sin fallos | npm test |
| Compilación de producción | Correcta | npm run build |
| Espacios y conflictos de diff | Sin errores | git diff --check |

RA01 y HTTP04 protegen cambios de perfil; RA03, RA04 y RA10 a RA12 delimitan consulta por área y propiedad; RA05, RA06, RA19 y HTTP01 controlan inventario; RA07, RA08, RA29 y HTTP05 cubren suspensión y continuidad. RA09, RA15, RA27 y RA28 comprueban exclusividad y participación al calificar. RA16 a RA18 y RA26 protegen respuestas, notas y versiones. RA20 a RA25 examinan áreas, administración, notificaciones, invitaciones y cruces de horario.

Las pruebas HTTP llaman los manejadores de rutas reales con objetos Request y Response y usan el adaptador local. No levantan una conexión externa ni emiten tokens de Firebase reales. Las pruebas visuales montan componentes React en JSDOM y ejercitan la navegación, formularios y estados de carga. La compilación verifica que las rutas y los componentes puedan generar el producto de producción, pero no demuestra por sí sola que un despliegue remoto esté configurado correctamente.

La evidencia temporal de esta revisión está en tmp/roles-audit. El informe y los archivos de pruebas permiten repetir la ejecución sin usar cuentas reales. El repositorio se encontraba con cambios de desarrollo previos sin confirmar; la referencia de HEAD al revisar fue 9770d99. Las correcciones de este informe se aplicaron sobre ese trabajo local y no implican que ya exista una versión publicada con ellas.

Antes de repetir los casos debe mantenerse aislada la base de pruebas. Los archivos crean directorios temporales y los eliminan al terminar. Las identidades de prueba solo se habilitan en sus procesos de ejecución. Para interpretar un resultado nuevo hay que revisar el resumen final y el código de salida del comando, no solamente buscar mensajes de aprobación en partes del registro.

## 18 Límites pendientes y preparación del piloto

La revisión local comprueba los escenarios documentados y elimina los nueve problemas descritos. El siguiente paso operativo es verificar esos controles con cuentas reales del entorno de prueba de Firebase. Deben existir perfiles separados para solicitante, técnico, encargado, jefe y administrador, con al menos dos áreas y un técnico compartido. No corresponde probar concesiones elevadas sobre cuentas personales de producción ni usar reportes reales como datos desechables.

El piloto debe repetir una atención completa, una devolución por solución parcial, una nota sobre una visita anterior y una segunda visita con otro técnico. Hay que comprobar que las respuestas sigan perteneciendo al solicitante y la nota al jefe independiente; después retirar el permiso del jefe y confirmar el rechazo de la siguiente petición. También debe comprobarse una cuenta suspendida y una consulta de inventario fuera de área desde la misma sesión que antes tenía acceso.

Firestore tiene reglas locales que deniegan lectura y escritura directas desde clientes para todas las colecciones. El servidor utiliza Firebase Admin y aplica los controles del dominio. Revisar ese archivo no acredita que las mismas reglas estén desplegadas. La política transaccional usa un documento de revisión para serializar invariantes entre colecciones; los dos intentos concurrentes de calificación y canje deben repetirse en el entorno remoto para confirmar su comportamiento real.

Quedan decisiones de operación que no se resolvieron atribuyendo facultades nuevas. La suspensión urgente con trabajos en atención necesita un procedimiento de redistribución o intervención administrativa. La baja del solicitante necesita una regla de sustitución si se exige terminar sus evaluaciones. La corrección de una nota requiere conservar la nota anterior y la explicación del cambio. Si solo existe un jefe y este también trabaja como técnico, sus visitas necesitan otro jefe independiente para recibir calificación.

Los permisos personalizados deben revisarse con su motivo y área: una cuenta llamada solicitante puede tener gestión si administración se la concedió expresamente. El alcance all incluye áreas actuales y futuras. Una invitación concede reportar en todas las áreas según la política existente; una organización que necesite altas limitadas por área debe definir ese cambio antes del piloto. El cuestionario registra percepción del usuario y la bitácora registra intervalos de actividad, sin demostrar presencia física o calidad técnica por sí solos.

El criterio propuesto para aceptar el piloto es observar los resultados esperados de los casos repetidos, sin filtraciones de reportes ajenos, sin autocalificación y sin sustitución de identidad. Si un caso falla, debe conservarse la respuesta recibida y el estado del expediente antes de modificarlo. La evidencia local está disponible y las correcciones forman parte del proyecto; la autorización para usarlo con datos reales debe basarse además en las comprobaciones del entorno donde vaya a operar.

## Ampliación del 6 de octubre de 2026

La [verificación de requisitos de las capturas de octubre](verificacion-requisitos-incidencias.md) añade pruebas para ubicaciones, responsables de CI, directorio técnico, coordinación de atención, rotación y reportes por etapa. La suite actual tiene 117 pruebas aprobadas. El responsable puede consultar las incidencias de sus CI dentro de su área y confirmar horarios sin permiso de reportar, liberar o calificar. Los participantes de coordinación se muestran con información mínima en el expediente; los correos permanecen fuera de los directorios no administrativos. Los resultados y números de las secciones anteriores corresponden a la revisión original.
