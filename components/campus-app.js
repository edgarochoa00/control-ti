'use client';
import Invitations from './campus/invitations.js';
import { Problems } from './campus/problems.js';
import { canInvestigate, canReadKnownErrors } from '../lib/campus/problems.js';
import { WarehouseStats, WarehouseLocations, RfcRequests, ComponentDetail } from './campus/warehouse.js';
import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Avatar, Spinner } from '@radix-ui/themes';
import { Layers, BarChart3, GraduationCap, LayoutDashboard, Monitor, ClipboardList, Wrench, Building2, Users, Bell, Plus, ArrowRight, Search, ChevronDown, X, Menu, LogOut, CheckCircle2, ShieldCheck, RefreshCw, Command, ArrowUpRight, CircleHelp, Settings2, Clock3, Package, BookOpen } from 'lucide-react';
import { roles, has, isSupportStaff } from '../lib/campus/catalog.js';
import { Button, IconButton, Modal, Field, ErrorMessage, SearchBox, EquipmentScene, normalized } from './campus/ui.js';
import { Home, Inventory, Tickets, Areas, People, Notifications, Components } from './campus/views.js';
import Analytics from './campus/analytics.js';
import { Grades } from './campus/feedback.js';
import { Services, SupportConfiguration, DeadlineAlerts } from './campus/support.js';
import { ConfigurationCatalogs } from './campus/configuration.js';
import { canReadConfiguration } from '../lib/campus/configuration.js';
import { canCoordinateAsResponsible } from '../lib/campus/coordination.js';
import { RecordForm, TicketDetail, EquipmentDetail } from './campus/forms.js';

const pageInfo={problems:['Gestión de problemas','Investiga fallas recurrentes y publica soluciones para reutilizarlas.'],'warehouse-stats':['Estadísticas de almacén','Disponibilidad, reservas y salidas de tus componentes.'],'warehouse-locations':['Ubicaciones de almacén','Organiza las existencias por área, estante y nivel.'],rfcs:['Cambios RFC','Reposiciones de componentes y decisiones del jefe de taller.'],coordination:['Atención de mis CI','Coordina con el técnico y confirma la hora de atención de los equipos a tu cargo.'],catalogs:['Catálogos de configuración','Ubicaciones, responsables de CI y personal técnico.'],grades:['Calificaciones del taller','Revisa las respuestas del solicitante y asigna la calificación de la atención.'],services:['Catálogo de servicios','Actividades, especialidades y tiempos de referencia.'],settings:['Configuración','Ajustes generales y tiempos de atención.'],analytics:['Rendimiento y analíticas','Resultados y seguimiento de la operación.'],equipment:['Equipos','Todo tu inventario. Cada equipo en su lugar.'],components:['Almacén de componentes','Componentes registrados con folio único para reposición mediante RFC.'],tickets:['Solicitudes','Del primer reporte a la última revisión.'],work:['Tareas asignadas','Lo que te corresponde atender, con todo el contexto.'],areas:['Áreas','Define los departamentos, sedes o espacios de tu organización. Aquí puedes agregar y editar tus áreas.'],users:['Tu equipo','Personas, responsabilidades y accesos claros.'],notifications:['Notificaciones','Lo que cambió y lo que necesita tu atención.']};
export default function CampusApp() {
  const [config,setConfig]=useState(null),[db,setDb]=useState(null),[session,setSession]=useState(null);
  const [page,setPage]=useState('dashboard');
  const [modal,setModal]=useState(null),[error,setError]=useState(''),[toast,setToast]=useState(''),[loading,setLoading]=useState(false),[offline,setOffline]=useState(false);
  const generation=useRef(0),dbRef=useRef(null),lastRefresh=useRef(0);
  useEffect(()=>{dbRef.current=db;},[db]);
  const api=useCallback(async(path,options={})=>{
    const headers={'Content-Type':'application/json'};
    if(session)headers.Authorization=`Bearer ${await session.getIdToken()}`;
    const response=await fetch(`/api/${path}`,{...options,headers,cache:'no-store'});
    const body=await response.json().catch(()=>({}));
    if(!response.ok){
      const message=body.error||'No se pudo conectar con el servidor. Revisa tu conexión e intenta de nuevo.';
      // Only an expired session or an account without access closes the workspace;
      // a rejected action keeps the screen and shows its reason where it happened.
      if(response.status===401||body.code==='NO_ACCESS'||(response.status===403&&path.startsWith('snapshot'))){generation.current++;setDb(null);setModal(null);setError(message);}
      throw new Error(message);
    }
    return body;
  },[config,session]);
  // Asks the server only for changes since the version on screen (one small read when nothing changed).
  const refresh=useCallback(async({silent=false,full=false}={})=>{
    const id=++generation.current;lastRefresh.current=Date.now();if(!silent)setLoading(true);
    try{
      const current=dbRef.current,since=!full&&Number.isFinite(current?.revision)?`?since=${current.revision}`:'';
      const data=await api(`snapshot${since}`);
      if(id===generation.current){if(!data.unchanged)setDb(data);setError('');setOffline(false);}
    }
    // A failed background check keeps the screen and marks the connection; a requested one shows why.
    catch(e){if(id===generation.current){if(silent&&dbRef.current)setOffline(true);else setError(e.message);}}finally{if(id===generation.current)setLoading(false);}
  },[api]);
  useEffect(()=>{fetch('/api/config').then(r=>{if(!r.ok)throw new Error();return r.json();}).then(setConfig).catch(()=>setError('No se pudo conectar con el servidor.'));},[]);
  useEffect(()=>{
    if(config?.mode!=='firebase')return;
    let unsubscribe,cancelled=false;
    import('../lib/campus/firebase-client').then(({clientAuth,onAuthStateChanged})=>{if(cancelled)return;unsubscribe=onAuthStateChanged(clientAuth(config.firebase),user=>{generation.current++;dbRef.current=null;setDb(null);setSession(user);setModal(null);});}).catch(()=>setError('Revisa la configuración de Firebase.'));
    return()=>{cancelled=true;unsubscribe?.();};
  },[config]);
  useEffect(()=>{if(config?.mode==='local'||session)refresh({full:true});},[config,session,refresh]);
  // Light polling keeps conversations and statuses current: every 15 s while a request is
  // open, every 60 s otherwise, and right away when the tab becomes visible again.
  const ready=Boolean(db),ticketOpen=modal?.kind==='ticket';
  useEffect(()=>{
    if(!ready)return;
    const visible=()=>document.visibilityState!=='hidden';
    const timer=setInterval(()=>{if(visible()&&Date.now()-lastRefresh.current>5000)refresh({silent:true});},ticketOpen?15000:60000);
    const wake=()=>{if(visible())refresh({silent:true});};
    document.addEventListener('visibilitychange',wake);window.addEventListener('focus',wake);
    return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',wake);window.removeEventListener('focus',wake);};
  },[ready,ticketOpen,refresh]);
  useEffect(()=>{if(!toast)return;const timer=setTimeout(()=>setToast(''),4500);return()=>clearTimeout(timer);},[toast]);
  useEffect(()=>{
    const change=()=>{const next=window.location.hash.slice(1);if(['dashboard',...Object.keys(pageInfo)].includes(next))setPage(next);};
    const keyboard=e=>{if((e.metaKey||e.ctrlKey)&&e.key==='k'){e.preventDefault();document.getElementById('workspace-search')?.focus();}};
    change();window.addEventListener('hashchange',change);window.addEventListener('keydown',keyboard);return()=>{window.removeEventListener('hashchange',change);window.removeEventListener('keydown',keyboard);};
  },[]);
  const navigate=next=>{setPage(next);window.location.hash=next;};
  // Writes return the updated view, so the screen changes right after the server confirms.
  const save=async(resource,input,id,{quiet=false}={})=>{
    const result=await api(`${resource}${id?`/${id}`:''}`,{method:id?'PATCH':'POST',body:JSON.stringify(input)});
    if(result.snapshot){generation.current++;dbRef.current=result.snapshot;setDb(result.snapshot);setLoading(false);}else await refresh({silent:true});
    if(!quiet)setToast(resource==='tickets'&&!id?'Reporte enviado. El jefe de taller recibirá el aviso.':'Cambios guardados');
    return result.data;
  };
  const markSeen=async ticketId=>{try{await save('notifications',{read:true,ticketId},'read-all',{quiet:true});}catch{}};
  const logout=async()=>{const {clientAuth,signOut}=await import('../lib/campus/firebase-client');await signOut(clientAuth(config.firebase));setDb(null);setSession(null);};
  if(!config)return <Loading error={error} retry={()=>window.location.reload()}/>;
  if(config.mode==='unconfigured'||(config.mode==='firebase'&&!session))return <Login config={config} globalError={error}/>;
  if(!db)return <Loading error={error} retry={()=>refresh({full:true})} logout={session?logout:null}/>;
  const user=db.me;
  const managesReports=has(user,'tickets.manage')||has(user,'tickets.grade');
  const newReportCount=db.tickets.filter(ticket=>ticket.status==='Reportado'&&(managesReports||ticket.requesterId===user.id)).length;
  const investigates=canInvestigate(user),staff=isSupportStaff(user),warehouse=user.role==='warehouse';
  const homePage=investigates?'problems':warehouse?'components':'dashboard';
  const nav=[['dashboard','Dashboard',LayoutDashboard,!warehouse&&!investigates],['problems',investigates?'Problemas':'Errores conocidos',BookOpen,canReadKnownErrors(user)],['equipment','Equipos',Monitor,has(user,'inventory.read')||has(user,'inventory.write')],['components','Almacén',Package,has(user,'components.write')||(has(user,'inventory.read')&&(user.role==='chief'||has(user,'tickets.grade')))||Boolean(db.components?.length&&(has(user,'tickets.work')||has(user,'tickets.grade')||has(user,'tickets.manage')))],['warehouse-stats','Estadísticas',BarChart3,warehouse&&has(user,'components.write')],['warehouse-locations','Ubicaciones',Building2,warehouse&&has(user,'components.write')],['rfcs','Cambios RFC',RefreshCw,has(user,'components.write')||(user.role==='chief'&&has(user,'tickets.grade'))],['tickets',(has(user,'tickets.manage')||has(user,'tickets.grade'))?'Solicitudes':'Mis reportes',ClipboardList,managesReports||has(user,'tickets.create')||db.tickets.some(ticket=>ticket.requesterId===user.id)],['work','Tareas asignadas',Wrench,has(user,'tickets.work')],['coordination','Atención de mis CI',Clock3,db.tickets.some(ticket=>canCoordinateAsResponsible(db,user,ticket))],['analytics','Analíticas',BarChart3,has(user,'analytics.read')],['areas','Áreas',Building2,has(user,'areas.write')&&user.scope==='all'],['users','Personas y permisos',Users,user.role==='admin'],['grades','Calificaciones',CheckCircle2,has(user,'tickets.grade')],['services','Servicios',Wrench,staff],['catalogs','Catálogos',Building2,canReadConfiguration(user)],['settings','Configuración',Settings2,user.role==='admin']].filter(n=>n[3]);
  const active=page==='notifications'||nav.some(n=>n[0]===page)?page:homePage;
  const openForm=(resource,record)=>setModal({kind:'form',resource,record});
  const openTicket=(record,tab)=>setModal({kind:'ticket',id:record.id,tab:tab||record.tab});
  const openEquipment=record=>setModal({kind:'equipment',id:record.id});
  const unread=db.notifications.filter(n=>!n.read).length;
  return <div className="campus-app"><header className="command-header"><div className="command-header-top"><a className="console-brand" href={`#${homePage}`} onClick={()=>navigate(homePage)}><span><Layers size={23}/></span><div>CONTROL<span>TI</span><small>GESTIÓN DE ACTIVOS Y SOPORTE</small></div></a>{!investigates&&<div className="header-search-wrap"><InlineSearch db={db} openEquipment={openEquipment} openTicket={openTicket} openComponent={record=>setModal({kind:'component',id:record.id})}/></div>}<div className="command-account"><span className={`connection-status ${offline||db.meta?.stale?'offline':''}`} role="status"><i/>{offline?'Sin conexión, reintentando':db.meta?.stale?'Solo lectura':config.mode==='firebase'?'Conectado':'Vista local'}</span><IconButton label="Actualizar datos" onClick={()=>refresh()} disabled={loading}><RefreshCw size={17} className={loading?'spin':''}/></IconButton><div className="bell-wrap"><IconButton label={`Notificaciones, ${unread} sin leer`} onClick={()=>navigate('notifications')}><Bell size={19}/></IconButton>{unread>0&&<b>{unread}</b>}</div><div className="account-divider"/><Avatar radius="full" size="2" fallback={user.name.slice(0,1)}/><div className="account-identity"><strong>{user.name}</strong><span>{roles[user.role]}</span></div>{config.mode==='firebase'&&<IconButton label="Cerrar sesión" onClick={logout}><LogOut size={17}/></IconButton>}</div></div><div className="command-header-bottom"><nav aria-label="Navegación principal">{nav.map(([key,label,Icon])=><a key={key} href={`#${key}`} onClick={()=>navigate(key)} aria-current={active===key?'page':undefined} className={active===key?'selected':''}><Icon size={17}/><span>{label}</span>{key==='tickets'&&newReportCount>0&&<b>{newReportCount}</b>}{key==='rfcs'&&db.tickets.some(t=>t.rfc?.status==='Pendiente de autorización')&&<b>{db.tickets.filter(t=>t.rfc?.status==='Pendiente de autorización').length}</b>}</a>)}</nav><button className="header-help" onClick={()=>setModal({kind:'help'})}><CircleHelp size={16}/><span>Guía de uso</span></button></div></header><div className="app-main">
    <main className="workspace">{!['dashboard','analytics'].includes(active)&&<header className="page-header"><div><span className="overline">{['areas','users'].includes(active)?'ORGANIZACIÓN':'ESPACIO DE TRABAJO'}</span><h1>{active==='tickets'&&!has(user,'tickets.manage')&&!has(user,'tickets.grade')?'Mis reportes':active==='problems'&&!investigates?'Errores conocidos':pageInfo[active][0]}</h1><p>{active==='problems'&&!investigates?'Consulta las causas y soluciones publicadas para tus áreas.':pageInfo[active][1]}</p></div>{active==='equipment'&&has(user,'inventory.write')&&<Button icon={Plus} onClick={()=>openForm('equipment')}>Registrar equipo</Button>}{active==='components'&&has(user,'components.write')&&<Button icon={Plus} onClick={()=>openForm('components')}>Registrar componente</Button>}{active==='tickets'&&has(user,'tickets.create')&&<Button icon={Plus} onClick={()=>openForm('tickets')}>Reportar falla</Button>}{active==='areas'&&<Button icon={Plus} onClick={()=>openForm('areas')}>Agregar área</Button>}{active==='users'&&<Button icon={Plus} onClick={()=>openForm('users')}>Agregar persona</Button>}</header>}<ErrorMessage error={error}/>
      {db.meta?.stale&&<div className="stale-banner" role="status"><CircleHelp size={18}/><p><strong>Sin conexión con la base de datos.</strong> Se alcanzó el límite diario de Firebase: ves la última información disponible y por ahora no se pueden guardar cambios. Se restablece a la medianoche, hora del Pacífico.</p></div>}
      {['dashboard','tickets','work'].includes(active)&&staff&&<DeadlineAlerts db={db} openTicket={openTicket}/>}
      {active==='dashboard'&&(has(user,'analytics.read')?<Analytics db={db} overview navigate={navigate} openForm={openForm} openTicket={openTicket}/>:<Home db={db} navigate={navigate} openForm={openForm} openTicket={openTicket}/>)}
      {active==='analytics'&&has(user,'analytics.read')&&<Analytics db={db} navigate={navigate} openForm={openForm} openTicket={openTicket}/>}
      {active==='equipment'&&<Inventory db={db} openForm={openForm} openEquipment={openEquipment}/>}
      {active==='components'&&<Components db={db} openForm={openForm}/>}
      {active==='warehouse-stats'&&warehouse&&<WarehouseStats db={db}/>}
      {active==='warehouse-locations'&&warehouse&&<WarehouseLocations db={db} openForm={openForm}/>}
      {active==='problems'&&canReadKnownErrors(user)&&<Problems db={db} save={save}/>}
      {active==='rfcs'&&<RfcRequests db={db} openTicket={openTicket}/>}
      {['tickets','work','coordination'].includes(active)&&<Tickets key={active} db={db} work={active==='work'} coordination={active==='coordination'} openTicket={openTicket} openForm={openForm}/>}
      {active==='areas'&&<Areas db={db} openForm={openForm}/>}
      {active==='grades'&&has(user,'tickets.grade')&&<Grades db={db} openTicket={openTicket}/>}
      {active==='services'&&<Services db={db} save={save}/>}
      {active==='catalogs'&&canReadConfiguration(user)&&<ConfigurationCatalogs db={db} save={save} onEditEquipment={record=>openForm('equipment',record)} openEquipment={openEquipment} navigate={navigate}/>}
      {active==='settings'&&user.role==='admin'&&<SupportConfiguration db={db} save={save}/>}
      {active==='users'&&<><Invitations api={api}/><People db={db} openForm={openForm}/></>}
      {active==='notifications'&&<Notifications db={db} onOpen={n=>openTicket({id:n.ticketId},n.kind==='conversation'?'conversation':undefined)} onReadAll={async()=>{try{await save('notifications',{read:true},'read-all',{quiet:true});}catch(e){setError(e.message);}}}/>}
      <footer className="workspace-footer"><span>Hecho para que tu espacio de trabajo siga funcionando.</span><span>Control TI <span className="footer-dot"/>Inventario & soporte</span></footer>
    </main></div>
    {modal?.kind==='form'&&<RecordForm resource={modal.resource} record={modal.record} db={db} save={save} onClose={()=>setModal(null)}/>}
    {modal?.kind==='ticket'&&<TicketDetail key={modal.id} ticket={db.tickets.find(t=>t.id===modal.id)} db={db} save={save} initialTab={modal.tab} onSeen={markSeen} onClose={()=>setModal(null)}/>}
    {modal?.kind==='component'&&<ComponentDetail component={db.components.find(c=>c.id===modal.id)} db={db} onEdit={record=>openForm('components',record)} onClose={()=>setModal(null)}/>}
    {modal?.kind==='equipment'&&<EquipmentDetail record={db.equipment.find(e=>e.id===modal.id)} db={db} onEdit={record=>openForm('equipment',record)} onReport={record=>{setModal(null);openForm('tickets',{areaId:record.areaId,equipmentId:record.id,location:record.location});}} onClose={()=>setModal(null)}/>}
    {modal?.kind==='help'&&warehouse&&<Modal title="Control de almacén" subtitle="Componentes, existencias y reservas." onClose={()=>setModal(null)}><ol className="help-steps">{[['Registra','Captura cada pieza con su categoría, serie y ubicación. Se genera un folio único.'],['Ubica','Usa pasillo, estante y nivel para encontrar cada pieza y mantener separado lo reservado.'],['Controla','Consulta existencias y estadísticas. Los componentes en RFC permanecen reservados hasta que decida el jefe de taller.'],['Da seguimiento','Revisa Cambios RFC y las notificaciones para conocer las autorizaciones y rechazos.']].map(([title,text],i)=><li key={title}><span>{i+1}</span><div><h3>{title}</h3><p>{text}</p></div></li>)}</ol></Modal>}
    {modal?.kind==='help'&&!warehouse&&<Modal title="Un proceso de principio a fin." subtitle="Cada persona tiene un siguiente paso claro." onClose={()=>setModal(null)}><ol className="help-steps">{[['Reporta','Quien encuentra una falla indica el equipo y la ubicación.'],['Asigna','El jefe de taller define la prioridad, el técnico y la fecha prevista.'],['Acuerda la visita','Quien reportó recibe la fecha y confirma que estará, o pide otro horario. Técnico y solicitante pueden escribirse en la conversación de la solicitud.'],['Atiende','Con la visita confirmada, el técnico inicia la atención en sitio y registra el diagnóstico y lo que reparó.'],['Confirma','Quien reportó revisa el equipo y libera el trabajo, o indica que la falla continúa.'],['Responde','Quien reportó contesta la evaluación de la atención.'],['Califica','El jefe de taller revisa las respuestas y asigna la calificación final.']].map(([title,text],i)=><li key={title}><span>{i+1}</span><div><h3>{title}</h3><p>{text}</p></div></li>)}</ol></Modal>}
    
    {/* Rendered on the page body so it stays above an open dialog and its dark overlay. */}
    {toast&&createPortal(<div className="app-toast" role="status"><CheckCircle2 size={19}/><span>{toast}</span><button aria-label="Cerrar aviso" onClick={()=>setToast('')}><X size={17}/></button></div>,document.body)}
  </div>;
}
function InlineSearch({db,openEquipment,openTicket,openComponent}) {
  const [query,setQuery]=useState(''),[open,setOpen]=useState(false);
  const warehouse=db.me.role==='warehouse';
  const matches=[...(warehouse?(db.components||[]).map(c=>({...c,kind:'components',label:c.name,sub:c.code})):db.equipment.map(e=>({...e,kind:'equipment',label:e.name,sub:e.inventory}))),...db.tickets.map(t=>({...t,kind:'tickets',label:t.title,sub:t.code}))].filter(r=>query.trim()&&normalized(`${r.label} ${r.sub} ${r.location||''} ${r.rfc?.code||''} ${r.serial||''}`).includes(normalized(query))).slice(0,8);
  const choose=r=>{setQuery('');setOpen(false);r.kind==='components'?openComponent(r):r.kind==='equipment'?openEquipment(r):openTicket(r);};
  return <div className="inline-search" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false);}}><label><Search size={17}/><input id="workspace-search" aria-label={warehouse?'Buscar componentes o RFC':'Buscar equipos o solicitudes'} aria-controls="search-matches" aria-expanded={open&&!!query.trim()} placeholder={warehouse?'Buscar componente, folio o RFC…':'Buscar equipo, folio o ubicación…'} value={query} onFocus={()=>setOpen(true)} onChange={e=>{setQuery(e.target.value);setOpen(true);}} onKeyDown={e=>{if(e.key==='Escape')setOpen(false);if(e.key==='ArrowDown'){e.preventDefault();document.querySelector('#search-matches button')?.focus();}}}/><kbd>⌘ K</kbd></label>{open&&query.trim()&&<div id="search-matches" className="inline-search-results"><header>{matches.length} resultados en tu acceso</header>{matches.map(r=><button key={r.id} onClick={()=>choose(r)}>{r.kind==='components'?<Package size={18}/>:r.kind==='equipment'?<Monitor size={18}/>:<ClipboardList size={18}/>}<span><strong>{r.label}</strong><small>{r.sub} · {r.kind==='components'?'Componente':r.kind==='equipment'?'Equipo':'Solicitud'}</small></span><ArrowUpRight size={16}/></button>)}{!matches.length&&<p>No hay coincidencias para «{query}».</p>}</div>}</div>;
}
function Loading({error,retry,logout}) {return <div className="loading-screen"><span className="brand-mark"><Layers size={30}/></span><h1>control<span>ti</span></h1>{error?<><ErrorMessage error={error}/><Button onClick={retry}>Reintentar</Button>{logout&&<Button variant="secondary" onClick={logout}>Cerrar sesión</Button>}</>:<><Spinner size="3"/><p>Preparando tu espacio…</p></>}</div>;}
function Login({config,globalError}) {
  const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const submit=async e=>{e.preventDefault();setBusy(true);setError('');try{const {login}=await import('../lib/campus/firebase-client');await login(config.firebase,email,password);}catch(e){setError(e.code==='auth/too-many-requests'?'Demasiados intentos. Espera un momento e intenta de nuevo.':'Revisa tu correo y contraseña e intenta de nuevo.');}finally{setBusy(false);}};
  return <div className="login-layout"><section className="login-story"><a className="app-brand" href="/"><span className="brand-mark"><Layers size={29}/></span><div>control<span>ti</span><small>ACTIVOS Y SOPORTE</small></div></a><div className="login-story-copy"><span className="overline">EQUIPOS. PERSONAS. SOLUCIONES.</span><h1>Tu espacio de trabajo<br/>en buenas manos.</h1><p>Un lugar para cuidar cada equipo y resolver cada falla, juntos.</p><EquipmentScene/></div><footer><ShieldCheck size={16}/>El acceso correcto, para cada persona.</footer></section><section className="login-entry"><div><span className="login-welcome"><Layers size={25}/></span><span className="overline">BIENVENIDO A CONTROL TI</span><h2>{config.mode==='unconfigured'?'Casi estamos listos.':'Entra a tu espacio.'}</h2><p>{config.mode==='unconfigured'?'Falta conectar Firebase para habilitar el acceso de tu espacio de trabajo.':'Usa la cuenta que te asignó la administración.'}</p>{config.mode!=='unconfigured'&&<form onSubmit={submit}><Field label="Correo electrónico" type="email" required value={email} onChange={setEmail} autoComplete="username" placeholder="usuario@dominio.com"/><Field label="Contraseña" type="password" required value={password} onChange={setPassword} autoComplete="current-password"/><ErrorMessage error={error||globalError}/><Button type="submit" disabled={busy} icon={ArrowRight}>{busy?'Iniciando sesión…':'Iniciar sesión'}</Button></form>}<div className="login-help"><CircleHelp size={17}/><span>¿Necesitas una cuenta? Contacta a la administración de tu espacio de trabajo.</span></div></div><footer>Control TI · Inventario y soporte general</footer></section></div>;
}
