import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import { build } from 'esbuild';
import React from 'react';
const temporary=await mkdtemp(path.join(tmpdir(),'campus-design-test-'));
process.env.CAMPUS_DATA_DIR=temporary;process.env.CAMPUS_LOCAL_MODE='true';delete process.env.FIREBASE_PROJECT_ID;
const dom=new JSDOM('<!doctype html><html><body></body></html>',{url:'http://localhost:3000',pretendToBeVisual:true});
for(const key of ['window','document','Element','HTMLElement','HTMLInputElement','HTMLSelectElement','Node','NodeFilter','MutationObserver','CustomEvent','Event','MouseEvent','KeyboardEvent','getComputedStyle','requestAnimationFrame','cancelAnimationFrame','location','history'])globalThis[key]=dom.window[key];
Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
globalThis.ResizeObserver=class{observe(){}unobserve(){}disconnect(){}};
dom.window.HTMLElement.prototype.hasPointerCapture=()=>false;dom.window.HTMLElement.prototype.setPointerCapture=()=>{};dom.window.HTMLElement.prototype.releasePointerCapture=()=>{};dom.window.HTMLElement.prototype.scrollIntoView=()=>{};
const {render,screen,within,waitFor,cleanup,fireEvent,act:reactAct}=await import('@testing-library/react');
const {default:userEvent}=await import('@testing-library/user-event');
const collection=await import('../app/api/[resource]/route.js'),individual=await import('../app/api/[resource]/[id]/route.js');
const originalFetch=globalThis.fetch;
globalThis.fetch=async(url,options={})=>{const parsed=new URL(url,'http://localhost:3000');if(parsed.pathname==='/api/config')return Response.json({mode:'local'});const[,,resource,id]=parsed.pathname.split('/');return(id?individual:collection)[options.method||'GET'](new Request(parsed,options),{params:Promise.resolve({resource,id})});};
const artifact=path.join(process.cwd(),'tests',`.generated-design-${process.pid}.mjs`);
const bundle=await build({stdin:{contents:"export { default } from './components/campus-app.js'; export { Home, Inventory } from './components/campus/views.js'; export { Grades } from './components/campus/feedback.js'; export { RecordForm, TicketDetail } from './components/campus/forms.js'; export { Services, SupportConfiguration } from './components/campus/support.js'; export { ConfigurationCatalogs } from './components/campus/configuration.js'; export { default as Analytics } from './components/campus/analytics.js';",resolveDir:process.cwd(),loader:'jsx'},bundle:true,write:false,format:'esm',platform:'node',jsx:'automatic',loader:{'.js':'jsx'},external:['react','react-dom','react/jsx-runtime','lucide-react','@radix-ui/themes','firebase/*']});
await writeFile(artifact,bundle.outputFiles[0].text);const {default:CampusApp,Home,Inventory,Grades,RecordForm,TicketDetail,Services,SupportConfiguration,ConfigurationCatalogs,Analytics}=await import(pathToFileURL(artifact).href);const {Theme}=await import('@radix-ui/themes');
after(async()=>{cleanup();globalThis.fetch=originalFetch;dom.window.close();await rm(temporary,{recursive:true,force:true});await rm(artifact,{force:true});});

test('rediseño: navegación, alta guiada, búsqueda y reporte sin datos de empresa', {timeout:40000},async t=>{
  const user=userEvent.setup({document:dom.window.document});render(React.createElement(Theme,null,React.createElement(CampusApp)));
  await screen.findByRole('heading',{name:/Centro de control/});
  await t.test('inicio vacío con una acción de configuración clara',async()=>{
    assert.ok(screen.getByRole('button',{name:'Agregar área'}));
    assert.equal(screen.queryByText(/AgroInnova/),null);
    await user.click(screen.getByRole('button',{name:'Agregar área'}));
    const modal=within(screen.getByRole('dialog'));
    await user.type(modal.getByLabelText(/Nombre del área/),'Área UI de prueba');await user.type(modal.getByLabelText(/Edificio o ubicación/),'Edificio UI');
    await user.click(modal.getByRole('button',{name:'Guardar'}));await waitFor(()=>assert.equal(Boolean(screen.queryByRole('dialog')),false));
  });
  await t.test('el registro de equipo divide la captura en tres pasos',async()=>{
    await user.click(screen.getByRole('link',{name:'Equipos'}));
    await user.click(screen.getByRole('button',{name:'Registrar equipo'}));let modal=within(screen.getByRole('dialog'));
    assert.equal(modal.queryByLabelText(/^Área/),null);
    await user.type(modal.getByLabelText(/Nombre del equipo/),'Computadora UI de prueba');await user.type(modal.getByLabelText(/Número de inventario/),'UI-001');
    await user.click(modal.getByRole('button',{name:'Continuar'}));
    assert.ok(modal.getByRole('heading',{name:'Ubícalo'}));
    const area=modal.getByLabelText(/^Área/);await user.selectOptions(area,area.options[1].value);await user.type(modal.getByLabelText(/Ubicación exacta/),'Aula UI');await user.selectOptions(modal.getByLabelText(/^Responsable del CI/),'local-requester');await user.click(modal.getByRole('button',{name:'Continuar'}));
    await user.type(modal.getByLabelText('Memoria RAM'),'16 GB');
    await user.type(modal.getByLabelText('Software instalado'),'Office 2024\nAutoCAD 2026');
    await user.type(modal.getByLabelText('Configuración para trabajar con el software'),'Plantillas de diseño del laboratorio');
    await user.click(modal.getByRole('button',{name:'Guardar'}));await waitFor(()=>assert.equal(Boolean(screen.queryByRole('dialog')),false));
    await screen.findByRole('heading',{name:'Computadora UI de prueba'});
  });
  await t.test('fichas y pestañas muestran la información guardada',async()=>{
    const search=screen.getByRole('textbox',{name:'Buscar equipos o solicitudes'});await user.type(search,'UI-001');assert.equal(document.activeElement,search);
    const results=within(document.getElementById('search-matches'));await user.click(results.getByRole('button',{name:/Computadora UI.*UI-001/}));
    const modal=within(screen.getByRole('dialog'));await user.click(modal.getByRole('tab',{name:/Características/}));assert.ok(modal.getByText('16 GB'));
    assert.equal(modal.getByText(/Office 2024/).textContent,'Office 2024\nAutoCAD 2026');
    assert.ok(modal.getByText('Plantillas de diseño del laboratorio'));
    await user.click(modal.getByRole('button',{name:'Editar ficha'}));
    const edit=within(screen.getByRole('dialog'));
    await user.click(edit.getByRole('button',{name:'Continuar'}));await user.click(edit.getByRole('button',{name:'Continuar'}));
    assert.equal(edit.getByLabelText('Software instalado').value,'Office 2024\nAutoCAD 2026');
    assert.equal(edit.getByLabelText('Configuración para trabajar con el software').value,'Plantillas de diseño del laboratorio');
    await user.type(edit.getByLabelText('Software instalado'),'\nVisual Studio Code');
    await user.click(edit.getByRole('button',{name:'Guardar'}));await waitFor(()=>assert.equal(Boolean(screen.queryByRole('dialog')),false));
    await user.type(screen.getByRole('textbox',{name:'Buscar equipos o solicitudes'}),'UI-001');
    await user.click(within(document.getElementById('search-matches')).getByRole('button',{name:/Computadora UI.*UI-001/}));
    const updated=within(screen.getByRole('dialog'));await user.click(updated.getByRole('tab',{name:/Características/}));
    assert.equal(updated.getByText(/Office 2024/).textContent,'Office 2024\nAutoCAD 2026\nVisual Studio Code');
    await user.click(updated.getByRole('button',{name:'Cerrar ventana'}));
  });
  await t.test('reporta una falla con ubicación y descripción en pasos separados',async()=>{
    await user.click(screen.getByRole('link',{name:'Solicitudes'}));await user.click(screen.getByRole('button',{name:'Reportar falla'}));const modal=within(screen.getByRole('dialog'));
    const area=modal.getByLabelText(/En qué área/);await user.selectOptions(area,area.options[1].value);const equipment=modal.getByLabelText(/Qué equipo falla/);await user.selectOptions(equipment,equipment.options[1].value);await user.click(modal.getByRole('button',{name:'Continuar'}));await user.type(modal.getByLabelText(/Qué está fallando/),'La computadora no enciende');await user.type(modal.getByLabelText(/Describe lo que sucede/),'No responde al botón de encendido.');await user.click(modal.getByRole('button',{name:'Enviar reporte'}));await waitFor(()=>assert.equal(Boolean(screen.queryByRole('dialog')),false));await screen.findByRole('heading',{name:'La computadora no enciende'});
    await user.click(screen.getByRole('button',{name:/SOL-.*0001.*La computadora no enciende/}));const detail=within(screen.getByRole('dialog'));assert.ok(detail.getByRole('button',{name:'Asignar atención'}));await user.click(detail.getByRole('button',{name:'Cerrar ventana'}));
  });
  await t.test('administración captura cuenta y contraseña dentro del sistema',async()=>{
    await user.click(screen.getByRole('link',{name:'Personas y permisos'}));
    await user.click(screen.getByRole('button',{name:'Agregar persona'}));
    const modal=within(screen.getByRole('dialog'));
    await user.type(modal.getByLabelText(/Nombre completo/),'Persona nueva');
    await user.type(modal.getByLabelText(/Correo de la cuenta/),'nueva@example.com');
    const password=modal.getByLabelText(/Contraseña inicial/);assert.equal(password.type,'password');
    await user.type(password,'Inicial-segura-2026');
    await user.click(modal.getByRole('button',{name:'Continuar'}));
    await user.selectOptions(modal.getByLabelText('Alcance'),'all');
    await user.click(modal.getByRole('button',{name:'Guardar'}));
    await waitFor(()=>assert.equal(Boolean(screen.queryByRole('dialog')),false));
    assert.ok(screen.getByText('nueva@example.com'));
  });
  await t.test('administración genera y cancela una invitación desde personas',async()=>{
    await user.type(screen.getByLabelText('Correo de la persona (opcional)'),'invitacion@example.com');
    await user.click(screen.getByRole('button',{name:'Generar liga'}));
    const link=await screen.findByLabelText('Liga de registro');
    assert.match(link.value,/\/registro#[a-f0-9]{64}$/);
    assert.ok(screen.getByText('Invitación lista para compartir'));
    await user.click(screen.getByText(/Invitaciones generadas/));
    await user.click(await screen.findByRole('button',{name:'Cancelar'}));
    await screen.findByText('Cancelada');
    assert.equal(screen.queryByLabelText('Liga de registro'),null);
  });
});


test('soporte: catálogo, configuración, asignación, hoja de trabajo, liberación y evaluación desde la interfaz', {timeout:40000}, async()=>{
  cleanup();
  const { emptyDatabase, mutateDatabase, visibleDatabase } = await import('../lib/campus/domain.js');
  const db = emptyDatabase(true), user = userEvent.setup({document:dom.window.document});
  const act = (uid,resource,id,input) => mutateDatabase(db,uid,resource,id,input,'2026-10-02T15:00:00Z');
  act('local-admin','users',null,{uid:'local-chief',email:'chief@example.com',name:'Jefe de taller',role:'chief',active:true,scope:'all'});
  const area = act('local-admin','areas',null,{name:'Taller de prueba',building:'A'});
  const ticket = act('local-requester','tickets',null,{title:'Fuente dañada',description:'El equipo no enciende',areaId:area.id,location:'Mesa 2'});
  function Workflow({uid,view='ticket'}) {
    const [,update] = React.useState(0);
    const snapshot = visibleDatabase(db,uid,'local');
    const save = async(resource,input,id) => {const result=act(uid,resource,id,input);update(n=>n+1);return result;};
    return React.createElement(view==='services'?Services:view==='settings'?SupportConfiguration:TicketDetail,{db:snapshot,save,ticket:snapshot.tickets.find(t=>t.id===ticket.id),onClose:()=>{}});
  }
  const mounted = render(React.createElement(Theme,null,React.createElement(Workflow,{uid:'local-admin',view:'services'})));
  await user.click(screen.getByRole('button',{name:'Agregar servicio'}));
  let modal = within(screen.getByRole('dialog'));
  await user.type(modal.getByLabelText(/^Actividad/),'Prueba de alimentación');
  await user.click(modal.getByRole('button',{name:'Guardar servicio'}));
  await waitFor(()=>assert.equal(Boolean(screen.queryByRole('dialog')),false));
  assert.ok(screen.getByText('Prueba de alimentación'));
  mounted.rerender(React.createElement(Theme,null,React.createElement(Workflow,{uid:'local-admin',view:'settings'})));
  await user.click(screen.getByText('Tiempos de atención', { selector: 'strong' }));
  const limit = screen.getByRole('spinbutton',{name:/Primera respuesta Alta/});await user.clear(limit);await user.type(limit,'45');
  await user.click(screen.getByRole('button',{name:'Guardar configuración'}));await screen.findByText('Configuración guardada.');
  assert.equal(db.settings[0].sla.Alta.responseMinutes,45);
  mounted.rerender(React.createElement(Theme,null,React.createElement(Workflow,{uid:'local-admin'})));
  modal=within(screen.getByRole('dialog'));
  await user.click(modal.getByRole('button',{name:'Asignar atención'}));
  await user.selectOptions(modal.getByLabelText(/^Prioridad/),'Alta');
  await user.selectOptions(modal.getByLabelText(/^Persona que atenderá/),'local-technician');
  fireEvent.change(modal.getByLabelText(/^Fecha y hora/),{target:{value:'2026-10-02T09:00'}});
  await user.selectOptions(modal.getByLabelText('Servicio previsto'),'power-supply');
  await user.click(modal.getByRole('button',{name:'Confirmar'}));
  await waitFor(()=>assert.equal(db.tickets[0].status,'Asignado'));assert.equal(db.tickets[0].category,'Hardware');
  mounted.rerender(React.createElement(Theme,null,React.createElement(Workflow,{key:'technician',uid:'local-technician'})));
  modal=within(screen.getByRole('dialog'));await user.click(modal.getByRole('button',{name:'Iniciar atención en sitio'}));
  // Without a confirmed visit the technician records how the requester confirmed.
  assert.ok(modal.getByText(/todavía no confirma la visita en el sistema/));
  await user.click(modal.getByRole('button',{name:'Confirmar'}));assert.equal(db.tickets[0].status,'Asignado');
  await user.type(modal.getByLabelText(/^¿Cómo confirmaste que Solicitante de prueba te recibiría\?/),'Me confirmó por teléfono');await user.click(modal.getByRole('button',{name:'Confirmar'}));
  await waitFor(()=>assert.equal(db.tickets[0].status,'En atención'));assert.equal(db.tickets[0].contactLog.at(-1).kind,'start-note');
  await user.click(modal.getByRole('button',{name:'Completar hoja de trabajo'}));
  await user.type(modal.getByLabelText('Diagnóstico de la hoja'),'Fuente defectuosa');
  await user.click(modal.getByRole('button',{name:'Agregar comprobación'}));await user.type(modal.getByLabelText(/^Comprobación 1/),'Prueba de encendido');
  await user.click(modal.getByRole('checkbox',{name:'Completada: Prueba de encendido'}));
  await user.click(modal.getByRole('button',{name:'Confirmar'}));
  await user.click(modal.getByRole('button',{name:'Entregar a revisión'}));
  assert.equal(modal.getByLabelText(/Qué causaba el problema/).value,'Fuente defectuosa');
  await user.type(modal.getByLabelText(/Qué hiciste para resolverlo/),'Se cambió la fuente y se probó el equipo');await user.click(modal.getByRole('button',{name:'Confirmar'}));
  await waitFor(()=>assert.equal(db.tickets[0].status,'Pendiente de validación'));
  mounted.rerender(React.createElement(Theme,null,React.createElement(Workflow,{key:'requester',uid:'local-requester'})));
  modal=within(screen.getByRole('dialog'));await user.click(modal.getByRole('button',{name:'Confirmar y liberar'}));
  await user.type(modal.getByLabelText(/^Confirmación del funcionamiento/),'El equipo funciona');await user.click(modal.getByRole('button',{name:'Confirmar'}));
  assert.equal(modal.queryByLabelText(/Calificación del jefe/),null);
  for(const[label,value]of [[/Llegó en tiempo/,'yes'],[/Resolvió el problema/,'yes'],[/actitud del técnico/,'respectful'],[/Tardó más/,'no'],[/Explicó el diagnóstico/,'clear'],[/Cuidó el equipo/,'yes']])await user.selectOptions(modal.getByLabelText(label),value);
  await user.type(modal.getByLabelText(/Comentarios sobre la atención/),'Buena atención');await user.click(modal.getByRole('button',{name:'Confirmar'}));
  await waitFor(()=>assert.equal(db.tickets[0].status,'Pendiente de calificación'));assert.equal(db.tickets[0].evaluations[0].rating,null);
  mounted.rerender(React.createElement(Theme,null,React.createElement(Workflow,{key:'chief',uid:'local-chief'})));
  modal=within(screen.getByRole('dialog'));await user.click(modal.getByRole('button',{name:'Asignar calificación'}));
  assert.ok(modal.getByText('Amable y respetuosa'));
  await user.selectOptions(modal.getByLabelText(/Calificación del jefe de taller/),'4');await user.type(modal.getByLabelText(/Motivo de la calificación/),'Revisé la encuesta y los tiempos');await user.click(modal.getByRole('button',{name:'Confirmar'}));
  await waitFor(()=>assert.equal(db.tickets[0].evaluations[0].rating,4));
  assert.equal(db.tickets[0].status,'Cerrado');assert.equal(db.tickets[0].evaluations[0].gradedBy,'local-chief');assert.equal(modal.queryByRole('button',{name:'Asignar calificación'}),null);
});

test('configuración conserva cambios entre prioridades, permite corregir errores ocultos y descartar el borrador', async()=>{
  cleanup();
  const { emptyDatabase, mutateDatabase } = await import('../lib/campus/domain.js');
  const db = emptyDatabase(true), user = userEvent.setup({document:dom.window.document});
  let rejectSave = true, attempts = 0;
  const save = async(resource,input,id) => {
    attempts++;
    if (rejectSave) throw new Error('No se pudo guardar. Intenta de nuevo.');
    return mutateDatabase(db,'local-admin',resource,id,input,'2026-10-02T15:00:00Z');
  };
  render(React.createElement(Theme,null,React.createElement(SupportConfiguration,{db,save})));
  assert.equal(document.querySelectorAll('.configuration-section[open]').length,0);
  assert.equal(screen.getByRole('button',{name:'Guardar configuración'}).disabled,true);
  await user.click(screen.getByText('Tiempos de atención',{selector:'strong'}));
  const edit = async(priority,value) => {
    await user.click(screen.getByRole('tab',{name:priority}));
    const input=screen.getByRole('spinbutton',{name:new RegExp(`Primera respuesta ${priority}`)});
    await user.clear(input); if(value) await user.type(input,value);
  };
  await edit('Alta','45'); await edit('Urgente','20');
  await user.click(screen.getByRole('button',{name:'Guardar configuración'}));
  assert.ok(await screen.findByRole('alert'));
  await user.click(screen.getByRole('tab',{name:'Alta'}));
  assert.equal(screen.getByRole('spinbutton',{name:/Primera respuesta Alta/}).value,'45');
  rejectSave=false;
  await user.click(screen.getByRole('button',{name:'Guardar configuración'}));
  await screen.findByText('Configuración guardada.');
  assert.equal(db.settings[0].sla.Alta.responseMinutes,45);
  assert.equal(db.settings[0].sla.Urgente.responseMinutes,20);
  assert.equal(db.settings[0].sla.Media.responseMinutes,240);
  assert.equal(screen.getByRole('button',{name:'Guardar configuración'}).disabled,true);
  await edit('Alta',''); await user.click(screen.getByRole('tab',{name:'Baja'}));
  await user.click(screen.getByText('Tiempos de atención',{selector:'strong'}));
  await user.click(screen.getByRole('button',{name:'Guardar configuración'}));
  assert.equal(attempts,2);
  assert.equal(screen.getByRole('tab',{name:'Alta'}).getAttribute('aria-selected'),'true');
  assert.equal(document.querySelector('.configuration-section:has(.rt-TabsRoot)').open,true);
  assert.match(screen.getByRole('alert').textContent,/prioridad Alta/);
  await user.click(screen.getByRole('button',{name:'Descartar cambios'}));
  assert.equal(screen.getByRole('spinbutton',{name:/Primera respuesta Alta/}).value,'45');
  assert.equal(screen.queryByRole('alert'),null);
  assert.equal(screen.getByRole('button',{name:'Guardar configuración'}).disabled,true);
  cleanup();
});

test('el inicio del técnico prioriza trabajo asignado y solo cuenta sus propias validaciones', async()=>{
  cleanup();
  const user=userEvent.setup({document:dom.window.document});
  const me={id:'worker',active:true,role:'technician',permissions:['tickets.work','tickets.create'],scope:'all'};
  const ticket=(id,requesterId,assigneeId,status)=>({id,title:id,code:id,requesterId,assigneeId,status,evaluations:[],priority:'Media',areaId:'a'});
  const db={me,areas:[{id:'a',name:'Área de prueba'}],equipment:[],events:[],tickets:[
    ticket('Trabajo asignado','other','worker','Asignado'),
    ticket('Reporte propio','worker','another','Asignado'),
    ticket('Revisión ajena','other','worker','Pendiente de validación'),
    ticket('Validación propia','worker','another','Pendiente de validación'),
  ]};
  let destination;
  render(React.createElement(Theme,null,React.createElement(Home,{db,navigate:page=>destination=page,openForm:()=>{},openTicket:()=>{}})));
  assert.ok(screen.getByRole('heading',{name:'Tus trabajos pendientes'}));
  assert.ok(screen.getByRole('button',{name:/Trabajo asignado/}));
  assert.equal(screen.queryByRole('button',{name:/Reporte propio/}),null);
  assert.equal(screen.queryByRole('button',{name:/Revisión ajena/}),null);
  assert.match(screen.getByRole('button',{name:/Reparaciones que debes validar/}).textContent,/1$/);
  await user.click(screen.getByRole('button',{name:'Ver mis trabajos'}));
  assert.equal(destination,'work');
  cleanup();
});

test('el inventario encuentra infraestructura, responsables y revisiones pendientes', async()=>{
  cleanup();
  const user=userEvent.setup({document:dom.window.document});
  const db={me:{active:true,role:'admin'},areas:[{id:'a',name:'Área de prueba'}],equipment:[
    {id:'r',name:'Router de prueba',inventory:'R-1',type:'Router',areaId:'a',location:'Sala norte',responsible:'Persona responsable',nextReview:'2000-01-01',status:'En uso'},
    {id:'ap',name:'Acceso de prueba',inventory:'AP-1',type:'Punto de acceso',areaId:'a',status:'En uso'},
    {id:'pc',name:'Computadora de prueba',inventory:'PC-1',type:'Computadora',areaId:'a',status:'En uso'},
    {id:'old',name:'Equipo retirado',inventory:'R-2',type:'Router',areaId:'a',nextReview:'2000-01-01',status:'Dado de baja'},
  ]};
  render(React.createElement(Theme,null,React.createElement(Inventory,{db,openEquipment:()=>{},openForm:()=>{}})));
  await user.click(screen.getByRole('button',{name:'Filtros'}));
  await user.selectOptions(screen.getByLabelText('Filtrar por tipo'),'network');
  assert.ok(screen.getByRole('heading',{name:'Router de prueba'}));
  assert.ok(screen.getByRole('heading',{name:'Acceso de prueba'}));
  assert.equal(screen.queryByRole('heading',{name:'Computadora de prueba'}),null);
  await user.selectOptions(screen.getByLabelText('Filtrar por próxima revisión'),'Vencida');
  assert.ok(screen.getByRole('heading',{name:'Router de prueba'}));
  assert.equal(screen.queryByRole('heading',{name:'Acceso de prueba'}),null);
  assert.equal(screen.queryByRole('heading',{name:'Equipo retirado'}),null);
  await user.click(screen.getByRole('button',{name:'Limpiar'}));
  const search=screen.getByRole('textbox',{name:'Buscar en los registros'});
  await user.type(search,'persona responsable');
  assert.ok(screen.getByRole('heading',{name:'Router de prueba'}));
  assert.equal(screen.queryByRole('heading',{name:'Computadora de prueba'}),null);
  await user.clear(search);await user.type(search,'sala norte');
  assert.ok(screen.getByRole('heading',{name:'Router de prueba'}));
  cleanup();
});

test('sin áreas el solicitante recibe una indicación que corresponde a su acceso',()=>{
  cleanup();
  const db={me:{active:true,role:'requester',permissions:['tickets.create'],scope:'all'},areas:[],equipmentOptions:[]};
  render(React.createElement(Theme,null,React.createElement(RecordForm,{resource:'tickets',db,save:()=>{},onClose:()=>{}})));
  assert.ok(screen.getByText(/Pide a administración que configure un área/));
  assert.equal(screen.getByRole('button',{name:'Continuar'}).disabled,true);
  cleanup();
});

test('roles UI01 navegación y rutas manuales respetan cada perfil',async()=>{
  const {emptyDatabase,mutateDatabase,visibleDatabase}=await import('../lib/campus/domain.js');
  const previousFetch=globalThis.fetch;
  try {
    for(const role of ['requester','technician','warehouse','manager','chief','admin','problem_manager']){
      cleanup();window.location.hash='';const db=emptyDatabase(true);
      const a=mutateDatabase(db,'local-admin','areas',null,{name:'Área UI roles',building:'A'});
      const profile=role==='admin'?db.users[0]:mutateDatabase(db,'local-admin','users',null,{uid:`ui-${role}`,name:`Persona ${role}`,email:`${role}@example.com`,role,active:true,scope:'areas',areaIds:[a.id]});
      globalThis.fetch=async url=>new URL(url,'http://localhost').pathname==='/api/config'?Response.json({mode:'local'}):new URL(url,'http://localhost').pathname==='/api/invitations'?Response.json({data:[]}):Response.json(visibleDatabase(db,profile.id,'local'));
      render(React.createElement(Theme,null,React.createElement(CampusApp)));
      const nav=await screen.findByRole('navigation',{name:'Navegación principal'});
      assert.equal(Boolean(within(nav).queryByRole('link',{name:'Personas y permisos'})),role==='admin');
      assert.equal(Boolean(within(nav).queryByRole('link',{name:'Configuración'})),role==='admin');
      assert.equal(Boolean(within(nav).queryByRole('link',{name:'Calificaciones'})),role==='chief');
      assert.equal(Boolean(within(nav).queryByRole('link',{name:'Tareas asignadas'})),role==='technician');
      assert.equal(Boolean(within(nav).queryByRole('link',{name:'Analíticas'})),['manager','chief','admin'].includes(role));
      assert.equal(Boolean(within(nav).queryByRole('link',{name:'Almacén'})),['warehouse','chief'].includes(role));
      assert.equal(Boolean(within(nav).queryByRole('link',{name:'Problemas'})),role==='problem_manager');
      assert.equal(Boolean(within(nav).queryByRole('link',{name:'Errores conocidos'})),['admin','chief','manager','technician'].includes(role));
      if(role==='problem_manager'){
        await screen.findByRole('heading',{name:'Gestión de problemas'});
        assert.ok(screen.getByRole('button',{name:'Investigar problema'}));
        assert.equal(within(nav).queryByRole('link',{name:'Solicitudes'}),null);
      }
      if(role==='warehouse'){
        assert.equal(within(nav).queryByRole('link',{name:'Dashboard'}),null);
        assert.equal(within(nav).queryByRole('link',{name:'Equipos'}),null);
        assert.equal(within(nav).queryByRole('link',{name:'Catálogos'}),null);
        await screen.findByRole('heading',{name:'Almacén de componentes'});
        await userEvent.setup({document}).click(within(nav).getByRole('link',{name:'Estadísticas'}));
        await screen.findByRole('heading',{name:'Estadísticas de almacén'});
        for(const blocked of ['dashboard','equipment','catalogs']){window.location.hash=blocked;fireEvent(window,new window.HashChangeEvent('hashchange'));await screen.findByRole('heading',{name:'Almacén de componentes'});}
      }
      if(role==='chief'){
        window.location.hash='equipment';fireEvent(window,new window.HashChangeEvent('hashchange'));
        await screen.findByRole('heading',{name:'Equipos'});
        assert.equal(screen.queryByRole('button',{name:'Registrar equipo'}),null);
        assert.equal(screen.queryByRole('button',{name:'Registrar primer equipo'}),null);
        window.location.hash='components';fireEvent(window,new window.HashChangeEvent('hashchange'));
        await screen.findByRole('heading',{name:'Almacén de componentes'});
        assert.equal(screen.queryByRole('button',{name:'Registrar componente'}),null);
        assert.equal(screen.queryByRole('button',{name:'Registrar primer componente'}),null);
      }
      if(role!=='admin'){
        fireEvent(window,new window.HashChangeEvent('hashchange'));window.location.hash='users';fireEvent(window,new window.HashChangeEvent('hashchange'));
        await waitFor(()=>assert.equal(screen.queryByRole('heading',{name:'Tu equipo'}),null));
        assert.equal(screen.queryByRole('button',{name:'Agregar persona'}),null);
        window.location.hash='settings';fireEvent(window,new window.HashChangeEvent('hashchange'));
        await waitFor(()=>assert.equal(screen.queryByRole('heading',{name:'Configuración'}),null));
        assert.equal(screen.queryByRole('button',{name:'Guardar configuración'}),null);
      }
    }
  }finally{cleanup();window.location.hash='';globalThis.fetch=previousFetch;}
});

test('roles UI02 respuestas 401 y 403 eliminan pantalla y modal con datos previos',async()=>{
  const {emptyDatabase,mutateDatabase,visibleDatabase}=await import('../lib/campus/domain.js');const previousFetch=globalThis.fetch;
  try{
    for(const status of [401,403]){
      cleanup();window.location.hash='users';const db=emptyDatabase(true);mutateDatabase(db,'local-admin','areas',null,{name:'Área',building:'A'});
      let blocked=false;globalThis.fetch=async url=>new URL(url,'http://localhost').pathname==='/api/config'?Response.json({mode:'local'}):new URL(url,'http://localhost').pathname==='/api/invitations'?Response.json({data:[]}):blocked?Response.json({error:'Acceso retirado en servidor'},{status}):Response.json(visibleDatabase(db,'local-admin','local'));
      render(React.createElement(Theme,null,React.createElement(CampusApp)));await screen.findByRole('heading',{name:'Tu equipo'});
      fireEvent.click(screen.getByRole('button',{name:'Agregar persona'}));assert.ok(screen.getByRole('dialog'));
      blocked=true;fireEvent(window,new window.Event('focus'));
      await screen.findByText('Acceso retirado en servidor');
      assert.equal(screen.queryByRole('navigation'),null);assert.equal(screen.queryByRole('dialog'),null);assert.equal(screen.queryByText('Administración de prueba'),null);
    }
  }finally{cleanup();window.location.hash='';globalThis.fetch=previousFetch;}
});

test('roles UI03 una respuesta antigua no restaura los datos tras rechazar el acceso',async()=>{
  const {emptyDatabase,visibleDatabase}=await import('../lib/campus/domain.js');const previousFetch=globalThis.fetch;
  try{
    cleanup();window.location.hash='';const db=emptyDatabase(true);const snapshot=visibleDatabase(db,'local-admin','local');let queued=false;const pending=[];
    globalThis.fetch=async url=>{if(new URL(url,'http://localhost').pathname==='/api/config')return Response.json({mode:'local'});if(!queued)return Response.json(snapshot);return new Promise(resolve=>pending.push(resolve));};
    render(React.createElement(Theme,null,React.createElement(CampusApp)));await screen.findByRole('navigation');queued=true;
    fireEvent(window,new window.Event('focus'));fireEvent(window,new window.Event('focus'));assert.equal(pending.length,2);
    pending[1](Response.json({error:'Acceso revocado'},{status:403}));await screen.findByText('Acceso revocado');
    await reactAct(async()=>{pending[0](Response.json(snapshot));});assert.equal(screen.queryByRole('navigation'),null);
  }finally{cleanup();globalThis.fetch=previousFetch;}
});

test('roles UI04 la cola de calificación excluye participación propia y área ajena',()=>{
  cleanup();const me={id:'chief',role:'chief',active:true,permissions:['tickets.grade'],scope:'areas',areaIds:['a']};
  const evaluation={id:'one',survey:{},rating:null,technicianId:'tech',technicianName:'Técnico',requesterName:'Solicitante',accepted:true,createdAt:'2026-10-02T15:00:00Z'};
  const tickets=[{id:'own-work',areaId:'a',code:'CASO-PROPIO',evaluations:[{...evaluation,id:'e1',contributorIds:['chief','tech']}]},{id:'outside',areaId:'b',code:'CASO-AJENO',evaluations:[{...evaluation,id:'e2'}]},{id:'valid',areaId:'a',code:'CASO-VALIDO',evaluations:[{...evaluation,id:'e3'}]}];
  render(React.createElement(Theme,null,React.createElement(Grades,{db:{me,tickets},openTicket:()=>{}})));
  assert.equal(screen.queryByText('CASO-PROPIO'),null);assert.equal(screen.queryByText('CASO-AJENO'),null);assert.ok(screen.getByText('CASO-VALIDO'));
  assert.equal(screen.getAllByRole('button',{name:'Revisar y calificar'}).length,1);cleanup();
});

test('catálogos: alta, archivo, responsables vinculados y directorio técnico con consulta restringida', {timeout:30000},async()=>{
  cleanup();
  const {emptyDatabase,mutateDatabase,visibleDatabase}=await import('../lib/campus/domain.js');
  const db=emptyDatabase(true),user=userEvent.setup({document:dom.window.document});
  const mutate=(uid,resource,id,input)=>mutateDatabase(db,uid,resource,id,input,'2026-10-06T15:00:00Z');
  const area=mutate('local-admin','areas',null,{name:'Laboratorio UI',building:'A'});
  function Catalog({uid='local-admin'}) {
    const [,update]=React.useState(0);
    return React.createElement(ConfigurationCatalogs,{db:visibleDatabase(db,uid,'local'),save:async(resource,input,id)=>{const result=mutate(uid,resource,id,input);update(n=>n+1);return result;},navigate:()=>{},onEditEquipment:()=>{},openEquipment:()=>{}});
  }
  const view=render(React.createElement(Theme,null,React.createElement(Catalog)));
  await user.click(screen.getByRole('button',{name:'Agregar ubicación'}));
  const modal=within(screen.getByRole('dialog'));
  await user.type(modal.getByLabelText(/^Nombre de la ubicación/),'Mesa UI');
  await user.selectOptions(modal.getByLabelText(/^Departamento \/ área/),area.id);
  await user.click(modal.getByRole('button',{name:'Guardar ubicación'}));
  await waitFor(()=>assert.equal(screen.queryByRole('dialog'),null));
  mutate('local-admin','equipment',null,{name:'CI UI vinculado',inventory:'CAT-UI',type:'Computadora',areaId:area.id,locationId:db.locations[0].id,responsibleId:'local-requester'});
  view.rerender(React.createElement(Theme,null,React.createElement(Catalog)));
  await user.click(screen.getByRole('button',{name:'Editar ubicación'}));
  await user.selectOptions(within(screen.getByRole('dialog')).getByLabelText('Estado de la ubicación'),'archived');
  await user.click(screen.getByRole('button',{name:'Guardar ubicación'}));
  await screen.findByText('Archivada');
  await user.click(screen.getByRole('tab',{name:'Responsables de CI'}));
  assert.ok(screen.getByText('Solicitante de prueba'));assert.ok(screen.getByRole('button',{name:'CAT-UI · CI UI vinculado'}));
  await user.click(screen.getByRole('tab',{name:'Técnicos'}));
  assert.ok(screen.getByText('Técnico de prueba'));assert.equal(screen.queryByText('Administración de prueba'),null);
  view.rerender(React.createElement(Theme,null,React.createElement(Catalog,{key:'read',uid:'local-technician'})));
  assert.ok(screen.getByText('Mesa UI'));assert.equal(screen.queryByRole('button',{name:'Agregar ubicación'}),null);
  assert.equal(screen.queryByRole('button',{name:'Editar ubicación'}),null);cleanup();
});

test('responsable sin permiso de reportar tiene vista de sus CI y no acciones de liberación o calificación',async()=>{
  cleanup();window.location.hash='';
  const {emptyDatabase,mutateDatabase,visibleDatabase}=await import('../lib/campus/domain.js');
  const db=emptyDatabase(true),previousFetch=globalThis.fetch,user=userEvent.setup({document:dom.window.document});
  const mutate=(uid,resource,id,input)=>mutateDatabase(db,uid,resource,id,input,'2026-10-06T15:00:00Z');
  const area=mutate('local-admin','areas',null,{name:'CI propios UI',building:'A'});
  const responsible=mutate('local-admin','users',null,{uid:'responsible-ui',name:'Responsable UI',email:'resp@example.com',role:'requester',scope:'areas',areaIds:[area.id],active:true,permissions:[]});
  const equipment=mutate('local-admin','equipment',null,{name:'Equipo a cargo UI',inventory:'RESP-UI',type:'Computadora',areaId:area.id,location:'Mesa 1',responsibleId:responsible.id});
  const ticket=mutate('local-requester','tickets',null,{title:'Atención del CI UI',description:'Necesita revisión',areaId:area.id,equipmentId:equipment.id});
  // Visit times ahead of the real clock, which is what the screen compares against.
  const later=hours=>new Date(Math.ceil((Date.now()+hours*3600000)/60000)*60000).toISOString();
  mutate('local-admin','tickets',ticket.id,{action:'assign',category:'Hardware',priority:'Media',assigneeId:'local-technician',scheduledAt:later(48),estimatedMinutes:60});
  mutate('local-technician','tickets',ticket.id,{action:'propose-time',scheduledAt:later(50),message:'¿Puedes recibirnos a esa hora?'});
  try {
    globalThis.fetch=async url=>new URL(url,'http://localhost').pathname==='/api/config'?Response.json({mode:'local'}):Response.json(visibleDatabase(db,responsible.id,'local'));
    render(React.createElement(Theme,null,React.createElement(CampusApp)));
    const nav=await screen.findByRole('navigation',{name:'Navegación principal'});
    assert.equal(within(nav).queryByRole('link',{name:'Catálogos'}),null);
    assert.equal(within(nav).queryByRole('link',{name:'Mis reportes'}),null);
    assert.equal(screen.queryByRole('button',{name:'Reportar una falla'}),null);
    await user.click(screen.getByRole('button',{name:'Coordinar atención'}));
    await screen.findByRole('heading',{name:'Atención de mis CI'});
    await user.click(screen.getByRole('button',{name:/SOL-.*Atención del CI UI/}));
    const detail=within(screen.getByRole('dialog'));
    // The CI responsible follows the visit and joins the conversation; the reporter confirms.
    assert.ok(detail.getByText(/Falta que Solicitante de prueba confirme que estará/));
    for(const name of ['Confirmo, estaré ahí','Asignar atención','Iniciar atención en sitio','Confirmar y liberar','Asignar calificación']) assert.equal(detail.queryByRole('button',{name}),null);
    await user.click(detail.getByRole('tab',{name:'Conversación'}));
    assert.ok(detail.getByLabelText('Escribe un mensaje'));assert.ok(detail.getByText(/propuso la visita para el/));
  } finally {cleanup();window.location.hash='';globalThis.fetch=previousFetch;}
});

test('reportes por etapas: conteos, departamento, técnico y calificaciones abren su evidencia',async()=>{
  cleanup();
  const {emptyDatabase,mutateDatabase,visibleDatabase}=await import('../lib/campus/domain.js');
  const db=emptyDatabase(true),user=userEvent.setup({document:dom.window.document});
  const mutate=(uid,resource,id,input)=>mutateDatabase(db,uid,resource,id,input,new Date().toISOString());
  const area=mutate('local-admin','areas',null,{name:'Departamento de reportes UI',building:'A'});
  const chief=mutate('local-admin','users',null,{uid:'chief-ui-reports',name:'Jefe UI',email:'jefe-ui@example.com',role:'chief',active:true,scope:'all'});
  const sent=mutate('local-requester','tickets',null,{title:'Reporte enviado UI',description:'Nuevo',areaId:area.id,location:'A'});
  const graded=mutate('local-requester','tickets',null,{title:'Reporte calificado UI',description:'Finalizado',areaId:area.id,location:'A'});
  mutate('local-admin','tickets',graded.id,{action:'assign',category:'Hardware',priority:'Media',assigneeId:'local-technician',scheduledAt:new Date(Date.now()+3600000).toISOString(),estimatedMinutes:60});
  mutate('local-technician','tickets',graded.id,{action:'start',presenceNote:'Confirmado por teléfono'});
  mutate('local-technician','tickets',graded.id,{action:'resolve',diagnosis:'Fuente',resolution:'Se corrigió'});
  const evaluated=mutate('local-requester','tickets',graded.id,{action:'accept',comment:'Funciona',survey:{punctuality:'yes',problemSolved:'yes',attitude:'respectful',exceededTime:'no',communication:'clear',care:'yes'}});
  mutate(chief.id,'tickets',graded.id,{action:'grade',evaluationId:evaluated.evaluations[0].id,rating:4,comment:'Atención verificada'});
  let opened;
  render(React.createElement(Theme,null,React.createElement(Analytics,{db:visibleDatabase(db,'local-admin','local'),openTicket:ticket=>{opened=ticket.id;},navigate:()=>{},openForm:()=>{}})));
  await user.selectOptions(screen.getByLabelText('Periodo de analíticas'),'all');
  const reports=within(screen.getByRole('region',{name:'Reportes de incidencias'}));
  await user.click(reports.getByRole('button',{name:/^Enviadas 1/}));
  assert.ok(reports.getByText('Reporte enviado UI'));assert.equal(reports.queryByText('Reporte calificado UI'),null);
  await user.click(reports.getByRole('button',{name:`Abrir incidencia ${sent.code}`}));assert.equal(opened,sent.id);
  await user.click(reports.getByRole('button',{name:/Consultar 1 calificaciones del jefe para Técnico de prueba/}));
  assert.equal(reports.queryByText('Reporte enviado UI'),null);assert.ok(reports.getByText('4 / 5 · Jefe UI'));
  await user.click(reports.getByRole('button',{name:`Abrir incidencia ${graded.code}`}));assert.equal(opened,graded.id);
  await user.click(reports.getByRole('radio',{name:'Avances del periodo'}));
  await user.selectOptions(reports.getByLabelText('Etapa del reporte'),'released');
  assert.ok(reports.getByText('Reporte calificado UI'));assert.equal(reports.queryByText('Reporte enviado UI'),null);cleanup();
});

test('jefe decide RFC desde la lista con botones visibles al inicio de la ficha', {timeout:30000},async()=>{
  cleanup();
  const {emptyDatabase,mutateDatabase,visibleDatabase}=await import('../lib/campus/domain.js');
  const oldFetch=globalThis.fetch,user=userEvent.setup({document});
  try {
    for(const decision of ['Autorizar RFC','Rechazar RFC']){
      cleanup();window.location.hash='';
      const db=emptyDatabase(true),act=(uid,resource,id,input)=>mutateDatabase(db,uid,resource,id,input,'2026-11-11T18:00:00Z');
      act('local-admin','users',null,{uid:'chief',name:'Jefe',email:'chief@example.com',role:'chief',active:true,scope:'all'});
      act('local-admin','users',null,{uid:'warehouse',name:'Almacén',email:'warehouse@example.com',role:'warehouse',active:true,scope:'all'});
      const area=act('local-admin','areas',null,{name:'Área RFC',building:'A'});
      const component=act('warehouse','components',null,{name:'Fuente de prueba',areaId:area.id,location:'A · E02 · N03'});
      const ticket=act('local-requester','tickets',null,{title:'Falla con cambio de pieza',description:'No enciende',areaId:area.id,location:'Sala A'});
      act('chief','tickets',ticket.id,{action:'assign',assigneeId:'local-technician',scheduledAt:'2026-11-11T19:00:00Z',estimatedMinutes:60,category:'Hardware',priority:'Media'});
      act('local-technician','tickets',ticket.id,{action:'start',presenceNote:'Confirmado presencialmente'});
      act('local-technician','tickets',ticket.id,{action:'request-rfc',componentId:component.id,reason:'Fuente dañada',diagnosis:'Sin voltaje'});
      globalThis.fetch=async(url,options={})=>{
        const parsed=new URL(url,'http://localhost');
        if(parsed.pathname==='/api/config')return Response.json({mode:'local'});
        if(options.method==='PATCH'){
          const [,,resource,id]=parsed.pathname.split('/');
          const data=act('chief',resource,id,JSON.parse(options.body));
          return Response.json({data,snapshot:visibleDatabase(db,'chief','local')});
        }
        return Response.json(visibleDatabase(db,'chief','local'));
      };
      render(React.createElement(Theme,null,React.createElement(CampusApp)));
      const nav=await screen.findByRole('navigation',{name:'Navegación principal'});
      await user.click(within(nav).getByRole('link',{name:/Cambios RFC/}));
      await user.click(await screen.findByRole('button',{name:'Revisar y decidir RFC'}));
      const modal=screen.getByRole('dialog'),card=within(modal).getByRole('region',{name:'Decisión del RFC'});
      assert.equal(modal.querySelector('.dialog-body').firstElementChild,card);
      assert.equal(within(modal).getAllByRole('button',{name:decision}).length,1);
      await user.click(within(card).getByRole('button',{name:decision}));
      await user.type(within(modal).getByLabelText(/Motivo de la decisión/),'Diagnóstico y pieza revisados');
      await user.click(within(modal).getByRole('button',{name:'Confirmar',exact:true}));
      await waitFor(()=>assert.equal(db.tickets.find(t=>t.id===ticket.id).rfc.status,decision==='Autorizar RFC'?'Autorizado':'Rechazado'));
      assert.equal(db.components.find(c=>c.id===component.id).status,decision==='Autorizar RFC'?'Reemplazado':'Disponible');
      assert.equal(db.tickets.find(t=>t.id===ticket.id).closedByRfc,true);
      await waitFor(()=>assert.equal(screen.queryByRole('button',{name:'Autorizar RFC'}),null));
    }
  }finally{cleanup();globalThis.fetch=oldFetch;}
});
