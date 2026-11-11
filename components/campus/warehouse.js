'use client';
import { useState } from 'react';
import { Package, MapPin, Clock3, CheckCircle2, Search, ArrowUpRight, SlidersHorizontal } from 'lucide-react';
import { has, canDecideRfc } from '../../lib/campus/catalog.js';
import { warehouseSummary, warehouseGroups } from '../../lib/campus/warehouse.js';
import { Button, Badge, Empty, SearchBox, IconButton, Modal, normalized, areaName, fmt } from './ui.js';

export function ComponentDetail({ component, db, onEdit, onClose }) {
  if (!component) return <Modal title="Componente no disponible" onClose={onClose}><p className="content-pad">El componente ya no está dentro de tu acceso.</p></Modal>;
  return <Modal title={component.name} subtitle={component.code} onClose={onClose}><section className="content-pad"><Badge value={component.status}/><dl className="data-grid">{[['Categoría',component.category],['Área',component.areaId?areaName(db,component.areaId):'Almacén general'],['Ubicación',component.location||'Sin ubicación asignada'],['Marca / modelo',[component.brand,component.model].filter(Boolean).join(' ')],['Serie',component.serial],['RFC asociado',component.usedInRfcCode]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||'Sin registrar'}</dd></div>)}</dl>{component.notes&&<p>{component.notes}</p>}{has(db.me,'components.write')&&<Button onClick={()=>onEdit(component)}>Editar componente</Button>}</section></Modal>;
}

export function WarehouseStats({ db }) {
  const list = db.components || [], summary = warehouseSummary(list), categories = warehouseGroups(list);
  return <>
    <div className="warehouse-metrics" aria-label="Estadísticas de componentes">
      {[[Package, 'Piezas registradas', summary.total], [CheckCircle2, 'Disponibles', summary.available], [Clock3, 'Reservadas en RFC', summary.reserved], [ArrowUpRight, 'Reemplazadas', summary.replaced]].map(([Icon, label, count]) => <article className="surface warehouse-metric" key={label}><span><Icon size={18}/>{label}</span><strong>{count}</strong><small>Un folio por pieza</small></article>)}
    </div>
    <div className="warehouse-panels"><section className="surface"><header className="section-heading"><div><h2>Existencias por categoría</h2><p>Disponibles, reservas y salidas del inventario registrado.</p></div></header>{categories.length ? <div className="table-scroll"><table><thead><tr><th>Categoría</th><th>Disponible</th><th>En RFC</th><th>Reemplazado</th><th>Baja</th></tr></thead><tbody>{categories.map(c => <tr key={c.key}><td>{c.label}</td><td>{c.available}</td><td>{c.reserved}</td><td>{c.replaced}</td><td>{c.retired}</td></tr>)}</tbody></table></div> : <Empty compact title="Sin componentes registrados" text="Las estadísticas aparecerán al registrar las primeras piezas."/>}</section>
      <section className="surface warehouse-stock-note"><h2>Control de existencias</h2><dl><div><dt>Piezas en almacén</dt><dd>{summary.available + summary.reserved}</dd></div><div><dt>Sin ubicación asignada</dt><dd>{summary.unlocated}</dd></div><div><dt>Dadas de baja</dt><dd>{summary.retired}</dd></div>{has(db.me, 'components.write') && <><div><dt>Costo registrado de las existencias</dt><dd>{new Intl.NumberFormat('es-MX', { maximumFractionDigits: 2 }).format(summary.stockValue)}</dd></div><div><dt>Existencias sin costo registrado</dt><dd>{summary.unpriced}</dd></div></>}</dl><p>El costo usa los importes capturados. Las piezas reemplazadas y dadas de baja se conservan en el historial y se excluyen de las existencias.</p></section></div>
  </>;
}

export function WarehouseLocations({ db, openForm }) {
  const [query, setQuery] = useState('');
  const stocked = (db.components || []).filter(c => ['Disponible', 'Reservado en RFC'].includes(c.status));
  const groups = warehouseGroups(stocked, 'location').filter(g => normalized(`${g.label} ${areaName(db, g.areaId)} ${g.components.map(c => `${c.code} ${c.name}`).join(' ')}`).includes(normalized(query)));
  return <><div className="warehouse-location-guide surface"><MapPin size={24}/><div><h2>Una ubicación para cada pieza</h2><p>Usa una referencia consistente: pasillo, estante y nivel (por ejemplo, A · E02 · N03). Separa las reservas RFC de las piezas disponibles y conserva visible el folio.</p></div></div><div className="collection-controls"><SearchBox value={query} onChange={setQuery} placeholder="Buscar ubicación, componente o folio…"/><span className="collection-count">{stocked.length} piezas en almacén</span></div>
    <div className="warehouse-locations">{groups.map(group => <section className="surface warehouse-location" key={group.key}><header><MapPin size={20}/><div><h2>{group.label}</h2><p>{group.areaId ? areaName(db, group.areaId) : 'Almacén general'} · {group.available} disponibles · {group.reserved} en RFC</p></div></header><ul>{group.components.map(c => <li key={c.id}><div><strong>{c.name}</strong><small>{c.code}</small><Badge value={c.status}/></div>{has(db.me, 'components.write') && <IconButton label={`Ubicar ${c.code}`} onClick={() => openForm('components', c)}><SlidersHorizontal size={17}/></IconButton>}</li>)}</ul></section>)}</div>{!groups.length && <section className="surface"><Empty icon={MapPin} title={stocked.length ? 'Sin coincidencias' : 'Todavía no hay existencias'} text="Las piezas disponibles y reservadas se agrupan por área y ubicación."/></section>}</>;
}

export function RfcRequests({ db, openTicket }) {
  const [status, setStatus] = useState('Pendiente de autorización'), [query, setQuery] = useState('');
  const requests = db.tickets.filter(t => t.rfc);
  const rows = requests.filter(t => (!status || t.rfc.status === status) && normalized(`${t.code} ${t.title} ${t.rfc.code} ${t.rfc.componentCode} ${t.rfc.componentName}`).includes(normalized(query)))
    .sort((a, b) => (a.rfc.createdAt || '').localeCompare(b.rfc.createdAt || ''));
  const pending = requests.filter(t => t.rfc.status === 'Pendiente de autorización').length;
  return <><div className="inventory-summary"><span><strong>{pending}</strong> RFC pendientes de decisión del jefe de taller</span></div><div className="collection-controls"><SearchBox value={query} onChange={setQuery} placeholder="Buscar RFC, componente o solicitud…"/><select className="filter-select" aria-label="Filtrar RFC por estado" value={status} onChange={e => setStatus(e.target.value)}>{[['Pendiente de autorización', 'Pendientes'], ['Autorizado', 'Autorizados'], ['Rechazado', 'Rechazados'], ['', 'Todos los RFC']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
    {rows.length ? <div className="warehouse-rfc-list">{rows.map(t => <article className="surface warehouse-rfc" key={t.id}><div><small>{t.rfc.code} · {t.code}</small><h2>{t.rfc.componentName}</h2><p>{t.rfc.componentCode} · {areaName(db, t.areaId)}</p><p>{t.rfc.reason}</p><small>Solicitado por {t.rfc.technicianName} · {fmt(t.rfc.createdAt, true)}</small></div><div><Badge value={t.rfc.status}/><Button variant={canDecideRfc(db.me, t) && t.rfc.status === 'Pendiente de autorización' ? 'primary' : 'secondary'} onClick={() => openTicket(t)}>{canDecideRfc(db.me, t) && t.rfc.status === 'Pendiente de autorización' ? 'Revisar y decidir RFC' : 'Ver solicitud'}</Button></div></article>)}</div> : <section className="surface"><Empty icon={Search} title="No hay RFC en esta vista" text="Cambia el estado o la búsqueda para consultar otras solicitudes de cambio."/></section>}</>;
}
