'use client';
import { useState } from 'react';
import { Tabs } from '@radix-ui/themes';
import { Plus, Pencil, MapPin, Users, Wrench, Check, ArrowUpRight } from 'lucide-react';
import { has, inArea } from '../../lib/campus/catalog.js';
import { Button, Field, Modal, SearchBox, ErrorMessage, normalized, areaName } from './ui.js';

export function ConfigurationCatalogs({ db, save, onEditEquipment, openEquipment, navigate }) {
  const [tab, setTab] = useState('locations'), [query, setQuery] = useState(''), [editing, setEditing] = useState(null);
  const writable = has(db.me, 'inventory.write');
  const matches = value => normalized(value).includes(normalized(query));
  return <>
    <Tabs.Root value={tab} onValueChange={value => { setTab(value); setQuery(''); }} className="configuration-catalogs">
      <Tabs.List aria-label="Catálogos de configuración">
        <Tabs.Trigger value="locations" aria-label="Ubicaciones"><MapPin size={16} />Ubicaciones</Tabs.Trigger>
        <Tabs.Trigger value="responsibles" aria-label="Responsables de CI"><Users size={16} />Responsables de CI</Tabs.Trigger>
        <Tabs.Trigger value="technicians" aria-label="Técnicos"><Wrench size={16} />Técnicos</Tabs.Trigger>
      </Tabs.List>
      <div className="collection-controls catalog-controls"><SearchBox value={query} onChange={setQuery} placeholder={`Buscar en ${tab === 'locations' ? 'ubicaciones' : tab === 'responsibles' ? 'responsables' : 'técnicos'}…`} />
        {tab === 'locations' && writable && <Button icon={Plus} onClick={() => setEditing({})}>Agregar ubicación</Button>}
        {tab !== 'locations' && db.me.role === 'admin' && <Button variant="secondary" onClick={() => navigate('users')}>Administrar personas</Button>}
      </div>
      <Tabs.Content value="locations"><section className="surface"><div className="table-scroll"><table><thead><tr><th>Ubicación</th><th>Departamento / área</th><th>Edificio / piso</th><th>CI vinculados</th><th>Estado</th>{writable && <th />}</tr></thead><tbody>{(db.locations || []).filter(location => matches(`${location.name} ${location.building} ${location.floor} ${areaName(db, location.areaId)}`)).map(location => <tr key={location.id}><td><strong>{location.name}</strong><small>{location.notes}</small></td><td>{areaName(db, location.areaId)}</td><td>{[location.building, location.floor].filter(Boolean).join(' / ') || 'Sin detalle adicional'}</td><td>{db.equipment.filter(item => item.locationId === location.id).length}</td><td>{location.active ? 'Activa' : 'Archivada'}</td>{writable && <td><Button variant="secondary" icon={Pencil} onClick={() => setEditing(location)}>Editar ubicación</Button></td>}</tr>)}</tbody></table></div>{!db.locations?.length && <p className="content-pad">Registra una ubicación aquí o al dar de alta un CI.</p>}</section><p className="form-help">Las ubicaciones pertenecen a un área y pueden reutilizarse en varios equipos. Archivar una ubicación conserva su historial.</p></Tabs.Content>
      <Tabs.Content value="responsibles"><section className="surface"><div className="table-scroll"><table><thead><tr><th>Responsable</th><th>CI a su cargo</th><th>Departamento / área</th><th>Acceso</th></tr></thead><tbody>{(db.responsibles || []).filter(person => matches(`${person.name} ${person.equipmentIds.map(id => db.equipment.find(item => item.id === id)?.name || '').join(' ')}`)).map(person => <tr key={person.id}><td><strong>{person.name}</strong></td><td><div className="catalog-equipment-links">{person.equipmentIds.map(id => { const equipment = db.equipment.find(item => item.id === id); return equipment && <button key={id} className="inline-link" onClick={() => openEquipment(equipment)}>{equipment.inventory} · {equipment.name}<ArrowUpRight size={14} /></button>; })}</div></td><td>{[...new Set(person.equipmentIds.map(id => db.equipment.find(item => item.id === id)?.areaId))].filter(Boolean).map(id => areaName(db, id)).join(', ')}</td><td>{person.active ? 'Activo' : 'Desactivado'}</td></tr>)}</tbody></table></div>{!db.responsibles?.length && <p className="content-pad">Vincula una cuenta como responsable al registrar o editar un CI.</p>}</section>{writable && <div className="catalog-assignment"><p>Selecciona un equipo para vincular o cambiar a su responsable.</p><div>{db.equipment.map(item => <Button variant="secondary" key={item.id} aria-label={`Cambiar responsable de ${item.inventory} · ${item.name}`} onClick={() => onEditEquipment(item)}>{item.inventory} · {item.name}</Button>)}</div></div>}<p className="form-help">El responsable del CI confirma la hora propuesta por el técnico. Quien reportó conserva la validación y la encuesta de la atención.</p></Tabs.Content>
      <Tabs.Content value="technicians"><section className="surface"><div className="table-scroll"><table><thead><tr><th>Técnico</th><th>Especialidades</th><th>Perfil técnico</th><th>Horario</th><th>Áreas de atención</th></tr></thead><tbody>{(db.technicians || []).filter(person => matches(`${person.name} ${person.technicalProfile} ${person.specialties.join(' ')}`)).map(person => <tr key={person.id}><td><strong>{person.name}</strong></td><td>{person.specialties.length ? person.specialties.join(' · ') : 'Todas las clasificaciones'}</td><td>{person.technicalProfile || 'Sin descripción adicional'}</td><td>{person.availability ? `${person.availability.days.map(day => ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'][day]).join(', ')} · ${person.availability.start}–${person.availability.end}` : 'Sin restricción configurada'}</td><td>{person.scope === 'all' ? 'Todas las áreas permitidas' : person.areaIds.filter(id => inArea(db.me, id)).map(id => areaName(db, id)).join(', ')}</td></tr>)}</tbody></table></div>{!db.technicians?.length && <p className="content-pad">No hay técnicos activos en las áreas de tu alcance.</p>}</section></Tabs.Content>
    </Tabs.Root>
    {editing && <LocationForm record={editing} db={db} save={save} onClose={() => setEditing(null)} />}
  </>;
}

function LocationForm({ record, db, save, onClose }) {
  const [values, setValues] = useState({ name: record.name || '', areaId: record.areaId || '', building: record.building || '', floor: record.floor || '', notes: record.notes || '', active: record.active ?? true });
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const change = (key, value) => setValues(current => ({ ...current, [key]: value }));
  const submit = async event => { event.preventDefault(); setBusy(true); setError(''); try { await save('locations', values, record.id); onClose(); } catch (error) { setError(error.message); } finally { setBusy(false); } };
  return <Modal title={record.id ? 'Editar ubicación' : 'Agregar ubicación'} className="catalog-dialog" onClose={onClose} busy={busy}><form onSubmit={submit}><fieldset className="service-form-content" disabled={busy}><legend className="sr-only">Datos de la ubicación</legend><div className="form-grid">
    <Field label="Nombre de la ubicación" required className="span-2" value={values.name} onChange={value => change('name', value)} />
    <Field label="Departamento / área" required className="span-2" value={values.areaId} options={[{ value: '', label: 'Selecciona un área' }, ...db.areas.filter(area => inArea(db.me, area.id)).map(area => ({ value: area.id, label: area.name }))]} onChange={value => change('areaId', value)} />
    <Field label="Edificio" value={values.building} onChange={value => change('building', value)} /><Field label="Piso" value={values.floor} onChange={value => change('floor', value)} />
    <Field label="Estado de la ubicación" options={[{ value: 'active', label: 'Activa' }, { value: 'archived', label: 'Archivada' }]} value={values.active ? 'active' : 'archived'} onChange={value => change('active', value === 'active')} />
    <Field label="Observaciones (opcional)" type="textarea" className="span-2" value={values.notes} onChange={value => change('notes', value)} />
  </div><ErrorMessage error={error} /></fieldset><footer className="service-form-footer"><Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancelar</Button><Button type="submit" icon={Check} disabled={busy}>{busy ? 'Guardando…' : 'Guardar ubicación'}</Button></footer></form></Modal>;
}
