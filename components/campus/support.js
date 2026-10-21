'use client';
import { useEffect, useRef, useState } from 'react';
import { Checkbox, Tabs } from '@radix-ui/themes';
import { Plus, Pencil, Check, Clock3, Settings2, CalendarDays, ChevronDown } from 'lucide-react';
import { priorities, isPending, has } from '../../lib/campus/catalog.js';
import { incidentCategories, supportSettings, slaStatus } from '../../lib/campus/support.js';
import { Button, Field, Modal, ErrorMessage, SearchBox, normalized, fmt } from './ui.js';

export function TechnicalProfileForm({ values, change }) {
  const schedule = values.availability;
  const update = (key, value) => change('availability', { ...schedule, [key]: value });
  return <section className="support-form-section"><h4>Perfil y disponibilidad técnica</h4><Field label="Experiencia y especialidad" type="textarea" value={values.technicalProfile} onChange={v => change('technicalProfile', v)} />
    <fieldset className="check-list"><legend>Clasificaciones que puede atender</legend>{incidentCategories.map(category => <label key={category}><Checkbox checked={(values.specialties || []).includes(category)} onCheckedChange={checked => change('specialties', checked ? [...(values.specialties || []), category] : (values.specialties || []).filter(s => s !== category))} />{category}</label>)}</fieldset>
    <p className="form-help">Sin especialidades seleccionadas, puede atender todas las clasificaciones.</p>
    <label className="support-check"><Checkbox checked={Boolean(schedule)} onCheckedChange={checked => change('availability', checked ? { days: [1, 2, 3, 4, 5], start: '08:00', end: '17:00', timeZone: 'America/Mazatlan' } : null)} />Definir horario de trabajo</label>
    {schedule && <><fieldset className="check-list"><legend>Días disponibles</legend>{['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'].map((day, i) => <label key={day}><Checkbox checked={schedule.days.includes(i)} onCheckedChange={checked => update('days', checked ? [...schedule.days, i] : schedule.days.filter(d => d !== i))} />{day}</label>)}</fieldset><div className="form-grid"><Field label="Inicio de jornada" type="time" required value={schedule.start} onChange={v => update('start', v)} /><Field label="Fin de jornada" type="time" required value={schedule.end} onChange={v => update('end', v)} /><Field label="Zona horaria del técnico" required value={schedule.timeZone} onChange={v => update('timeZone', v)} /></div></>}
  </section>;
}

export function SlaSummary({ ticket, now }) {
  const status = slaStatus(ticket, now);
  return <section className={`sla-summary ${status.label === 'Vencido' ? 'sla-overdue' : ''}`} aria-label="Plazos de atención"><strong><Clock3 size={16} />SLA · {status.label}</strong>{[['Primera respuesta', status.response], ['Resolución', status.resolution]].map(([label, metric]) => metric ? <p key={label}>{label}: {metric.limitMinutes} min · {metric.completed ? metric.breached ? 'Fuera de plazo' : 'Cumplido' : metric.breached ? `${Math.abs(metric.remainingMinutes)} min de retraso` : `${metric.remainingMinutes} min restantes`}</p> : <p key={label}>{label}: sin plazo definido</p>)}{ticket.slaPolicy?.provisional&&<small>Plazo provisional de prioridad {ticket.slaPolicy.provisionalPriority}; pendiente de clasificación.</small>}<small>Se cuenta desde el registro. {ticket.slaPolicy?.pauseResolutionOnWait ? 'Las esperas pausan el plazo de resolución.' : 'Se cuenta tiempo continuo.'}</small></section>;
}

export function DeadlineAlerts({ db, openTicket }) {
  const [now, setNow] = useState(() => new Date().toISOString());
  useEffect(() => { const timer = setInterval(() => setNow(new Date().toISOString()), 30000); return () => clearInterval(timer); }, []);
  // Supervisors see their area; a technician only the work assigned to them.
  const supervises = has(db.me, 'tickets.manage') || has(db.me, 'tickets.grade');
  const overdue = db.tickets.filter(t => isPending(t) && (supervises || t.assigneeId === db.me.id) && [slaStatus(t, now).response, slaStatus(t, now).resolution].some(m => m?.breached && !m.completed));
  if (!overdue.length) return null;
  return <section className="surface deadline-alerts" aria-label="Incidencias con plazo vencido"><strong><Clock3 size={18} />{overdue.length} {overdue.length === 1 ? 'incidencia necesita' : 'incidencias necesitan'} atención por plazo vencido</strong><div>{overdue.slice(0, 3).map(t => <Button key={t.id} variant="secondary" onClick={() => openTicket(t)}>{t.code} · {t.title}</Button>)}</div></section>;
}

export function Services({ db, save }) {
  const [query, setQuery] = useState(''), [editing, setEditing] = useState(null), [error, setError] = useState('');
  const admin = db.me.role === 'admin';
  const rows = (db.services || []).filter(s => normalized(`${s.name} ${s.category} ${s.group}`).includes(normalized(query)));
  return <><div className="collection-controls"><SearchBox value={query} onChange={setQuery} placeholder="Buscar actividad, clasificación o grupo…" />{admin && <Button icon={Plus} onClick={() => setEditing({})}>Agregar servicio</Button>}</div><ErrorMessage error={error} /><section className="surface"><div className="table-scroll"><table><thead><tr><th>Actividad</th><th>Clasificación / grupo</th><th>Duración estimada</th><th>Estado</th>{admin && <th />}</tr></thead><tbody>{rows.map(s => <tr key={s.id}><td><strong>{s.name}</strong><small>{s.description}</small></td><td>{s.category}{s.group && <small>{s.group}</small>}</td><td>{s.durationMinutes} min</td><td>{s.active ? 'Activo' : 'Archivado'}</td>{admin && <td><Button variant="secondary" icon={Pencil} onClick={() => { setError(''); setEditing(s); }}>Editar</Button></td>}</tr>)}</tbody></table>{!rows.length && <p className="content-pad">No hay servicios que coincidan.</p>}</div></section><p className="form-help">La duración del servicio es una estimación de trabajo. El SLA define el plazo de atención. Los servicios archivados conservan su historial y ya no se pueden seleccionar.</p>{editing && <ServiceForm record={editing} save={save} onClose={() => setEditing(null)} />}</>;
}
function ServiceForm({ record, save, onClose }) {
  const [values, setValues] = useState({ name: record.name || '', category: record.category || 'Hardware', group: record.group || '', durationMinutes: record.durationMinutes || 60, description: record.description || '', active: record.active ?? true });
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const change = (key, value) => setValues(v => ({ ...v, [key]: value }));
  const submit = async e => { e.preventDefault(); setBusy(true); setError(''); try { await save('services', { ...values, durationMinutes: Number(values.durationMinutes) }, record.id); onClose(); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  return <Modal className="service-dialog" title={record.id ? 'Editar servicio' : 'Agregar servicio'} onClose={onClose} busy={busy}>
    <form onSubmit={submit}>
      <fieldset className="service-form-content" disabled={busy}>
        <legend className="sr-only">Datos del servicio</legend>
        <div className="form-grid">
          <Field className="span-2" label="Actividad" required placeholder="Ej. Cambio de fuente de poder" value={values.name} onChange={v => change('name', v)} />
          <Field label="Clasificación" options={incidentCategories} value={values.category} onChange={v => change('category', v)} />
          <Field label="Duración estimada (minutos)" type="number" min={1} max={10080} required value={values.durationMinutes} onChange={v => change('durationMinutes', v)} />
          <Field label="Grupo (opcional)" placeholder="Ej. A, B o mantenimiento" value={values.group} onChange={v => change('group', v)} />
          <Field label="Estado" options={[{ value: 'active', label: 'Activo' }, { value: 'archived', label: 'Archivado' }]} value={values.active ? 'active' : 'archived'} onChange={v => change('active', v === 'active')} />
          <Field className="span-2" label="Descripción (opcional)" type="textarea" rows={3} placeholder="Describe brevemente en qué consiste el servicio." value={values.description} onChange={v => change('description', v)} />
        </div>
        <ErrorMessage error={error} />
      </fieldset>
      <footer className="service-form-footer">
        <Button variant="secondary" type="button" onClick={onClose} disabled={busy}>Cancelar</Button>
        <Button type="submit" icon={Check} disabled={busy}>{busy ? 'Guardando…' : 'Guardar servicio'}</Button>
      </footer>
    </form>
  </Modal>;
}

function configurationInput(values) {
  return {
    timeZone: values.timeZone, secondPeriodStart: Number(values.secondPeriodStart),
    pauseResolutionOnWait: values.pauseResolutionOnWait, initialPriority: values.initialPriority || 'Media',
    sla: Object.fromEntries(priorities.map(priority => [priority, {
      ...values.sla[priority], responseMinutes: Number(values.sla[priority].responseMinutes),
      resolutionMinutes: Number(values.sla[priority].resolutionMinutes),
    }])),
  };
}

export function SupportConfiguration({ db, save }) {
  const [baseline, setBaseline] = useState(() => configurationInput(supportSettings(db)));
  const [values, setValues] = useState(() => structuredClone(baseline)), [error, setError] = useState(''), [busy, setBusy] = useState(false), [saved, setSaved] = useState(false);
  const [selectedPriority, setSelectedPriority] = useState('Alta');
  const timingSection = useRef(null);
  const dirty = JSON.stringify(configurationInput(values)) !== JSON.stringify(baseline);
  const change = (key, value) => { setSaved(false); setValues(v => ({ ...v, [key]: value })); };
  const policy = (priority, key, value) => change('sla', { ...values.sla, [priority]: { ...values.sla[priority], [key]: value } });
  const discard = () => { setValues(structuredClone(baseline)); setSaved(false); setError(''); };
  const submit = async e => {
    e.preventDefault();
    const input = configurationInput(values);
    const invalid = priorities.find(priority => {
      const rule = input.sla[priority];
      return !Number.isInteger(rule.responseMinutes) || rule.responseMinutes < 1 || rule.responseMinutes > 10080
        || values.sla[priority].resolutionMinutes === '' || !Number.isInteger(rule.resolutionMinutes)
        || rule.resolutionMinutes < 0 || rule.resolutionMinutes > 10080 || !rule.criterion.trim();
    });
    if (invalid) {
      setSelectedPriority(invalid); timingSection.current.open = true;
      setError(`Revisa los tiempos y el criterio de prioridad ${invalid}.`); return;
    }
    setBusy(true); setError('');
    try { await save('settings', input, 'support'); setBaseline(structuredClone(input)); setSaved(true); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  return <form className="surface support-configuration" onSubmit={submit} onInvalidCapture={e => { const section = e.target.closest('details'); if (section) section.open = true; }}>
    <header className="configuration-heading"><h2>Configuración actual</h2><p>Abre una sección para ajustar sus valores.</p></header>
    <div className="configuration-sections">
      <details className="configuration-section">
        <summary><CalendarDays size={20} aria-hidden="true" /><span><strong>Periodos de registro</strong><small>Enero–junio · {Number(values.secondPeriodStart) === 7 ? 'Julio' : 'Agosto'}–diciembre</small></span><ChevronDown size={18} aria-hidden="true" /></summary>
        <fieldset className="configuration-fields" disabled={busy}>
          <legend className="sr-only">Periodos de registro</legend>
          <div className="form-grid">
            <Field label="Zona horaria de los periodos" required value={values.timeZone} onChange={v => change('timeZone', v)} />
            <Field label="Inicio del segundo periodo" options={[{ value: 8, label: 'Agosto' }, { value: 7, label: 'Julio' }]} value={values.secondPeriodStart} onChange={v => change('secondPeriodStart', v)} />
          </div>
          {Number(values.secondPeriodStart) === 8 && <p className="configuration-hint">Los reportes de julio se registran como interperiodo.</p>}
        </fieldset>
      </details>
      <details className="configuration-section" ref={timingSection}>
        <summary><Clock3 size={20} aria-hidden="true" /><span><strong>Tiempos de atención</strong><small>Primera respuesta por prioridad</small><span className="configuration-times" aria-label="Resumen de primera respuesta">{priorities.map(priority => <span key={priority}><b>{priority}</b>{values.sla[priority].responseMinutes || '—'} min</span>)}</span></span><ChevronDown size={18} aria-hidden="true" /></summary>
        <fieldset className="configuration-fields" disabled={busy}>
          <legend className="sr-only">Tiempos de atención</legend>
          <Tabs.Root value={selectedPriority} onValueChange={setSelectedPriority}>
            <Tabs.List aria-label="Prioridad a configurar">{priorities.map(priority => <Tabs.Trigger key={priority} value={priority} aria-label={priority}>{priority}</Tabs.Trigger>)}</Tabs.List>
            {priorities.map(priority => <Tabs.Content key={priority} value={priority}>
              <div className="form-grid">
                <Field label={`Primera respuesta ${priority} (minutos)`} type="number" required min={1} max={10080} value={values.sla[priority].responseMinutes} onChange={v => policy(priority, 'responseMinutes', v)} />
                <Field label={`Resolución ${priority} (minutos)`} type="number" required min={0} max={10080} value={values.sla[priority].resolutionMinutes} onChange={v => policy(priority, 'resolutionMinutes', v)} hint="0 = sin límite de resolución." />
                <Field className="span-2" label={`Criterio de prioridad ${priority}`} required value={values.sla[priority].criterion} onChange={v => policy(priority, 'criterion', v)} />
              </div>
            </Tabs.Content>)}
          </Tabs.Root>
          <details className="configuration-help"><summary>Cómo se cuentan los tiempos</summary><p>Se cuentan desde el registro del reporte. La primera respuesta ocurre al clasificar o asignar; la resolución, al entregar el trabajo para validación.</p></details>
        </fieldset>
      </details>
      <details className="configuration-section">
        <summary><Settings2 size={20} aria-hidden="true" /><span><strong>Opciones avanzadas</strong><small>Prioridad inicial {values.initialPriority} · Esperas {values.pauseResolutionOnWait ? 'en pausa' : 'sin pausa'}</small></span><ChevronDown size={18} aria-hidden="true" /></summary>
        <fieldset className="configuration-fields" disabled={busy}>
          <legend className="sr-only">Opciones avanzadas</legend>
          <Field label="Prioridad provisional de nuevos reportes" options={priorities} value={values.initialPriority} onChange={v => change('initialPriority', v)} hint="Se usa hasta que se clasifique el reporte." />
          <label className="support-check"><Checkbox checked={values.pauseResolutionOnWait} onCheckedChange={v => change('pauseResolutionOnWait', v === true)} />Pausar la resolución durante las esperas</label>
        </fieldset>
      </details>
    </div>
    <div className="configuration-notices"><ErrorMessage error={error} /><p className="configuration-hint">Los cambios se aplican a nuevos reportes y futuras clasificaciones.</p></div>
    <footer className="configuration-footer">
      <span role="status">{saved && !dirty ? 'Configuración guardada.' : dirty ? 'Cambios sin guardar' : 'Sin cambios pendientes'}</span>
      {dirty && <Button type="button" variant="secondary" disabled={busy} onClick={discard}>Descartar cambios</Button>}
      <Button type="submit" icon={Check} disabled={busy || !dirty}>{busy ? 'Guardando…' : 'Guardar configuración'}</Button>
    </footer>
  </form>;
}
