'use client';
import { useState } from 'react';
import { BookOpen, Plus, Search } from 'lucide-react';
import { canInvestigate, matchingKnownErrors, problemStates } from '../../lib/campus/problems.js';
import { incidentCategories } from '../../lib/campus/support.js';
import { areaName, Badge, Button, Empty, ErrorMessage, Field, Modal, normalized, SearchBox } from './ui.js';

export function KnownErrorDetails({ problem }) {
  return <div className="known-error-details">
    <div><strong>Causa raíz</strong><p>{problem.rootCause || 'Por determinar'}</p></div>
    <div><strong>Solución</strong><p>{problem.solution || 'Por determinar'}</p></div>
  </div>;
}

export function KnownErrorComparison({ problems, ticket, category, selectedId, onSelect }) {
  const [query, setQuery] = useState('');
  const matches = matchingKnownErrors(problems, ticket, category, query);
  const selected = problems.find(problem => problem.id === selectedId && problem.areaId === ticket.areaId && problem.category === category && problem.status === 'Solución publicada');
  const options = selected && !matches.some(problem => problem.id === selected.id) ? [selected, ...matches] : matches;
  return <section className="span-2 problem-panel" aria-labelledby="known-error-comparison">
    <h4 id="known-error-comparison">Comparar con errores conocidos</h4>
    <p>Vincula una solución publicada si coincide con los síntomas. El técnico podrá consultarla al abrir la incidencia.</p>
    <Field label="Buscar soluciones publicadas" type="search" value={query} onChange={setQuery} placeholder="Error, síntoma o causa" />
    {options.length ? <Field label="Referencia para el técnico" value={selectedId} onChange={onSelect} options={[
      { value: '', label: 'Continuar sin vincular una solución' },
      ...options.map(problem => ({ value: problem.id, label: `${problem.code} · ${problem.title}` })),
    ]} /> : <p role="status">Sin coincidencias para esta área y clasificación. Puedes continuar con la asignación.</p>}
    {selected && <KnownErrorDetails problem={selected} />}
  </section>;
}

function ProblemEditor({ problem, db, onClose, save }) {
  const [values, setValues] = useState(() => problem ? {
    title: problem.title, category: problem.category, areaId: problem.areaId, status: problem.status,
    symptoms: problem.symptoms, rootCause: problem.rootCause, solution: problem.solution, ticketIds: problem.ticketIds, version: problem.version,
  } : { title: '', category: '', areaId: db.areas.length === 1 ? db.areas[0].id : '', status: 'En investigación', symptoms: '', rootCause: '', solution: '', ticketIds: [] });
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key, value) => setValues(previous => ({ ...previous, [key]: value }));
  const field = (key, label, props) => <Field label={label} value={values[key]} onChange={value => set(key, value)} disabled={busy} {...props} />;
  const areaTickets = (db.problemTickets || []).filter(ticket => ticket.areaId === values.areaId);
  const selected = new Set(values.ticketIds);
  const areaOptions = [{ value: '', label: 'Selecciona un área' }, ...db.areas.map(area => ({ value: area.id, label: area.name }))];
  const publishing = values.status === 'Solución publicada';
  const matches = areaTickets.filter(ticket => !selected.has(ticket.id) &&
    normalized(`${ticket.code} ${ticket.title} ${ticket.description}`).includes(normalized(query.trim())));
  const tickets = [...areaTickets.filter(ticket => selected.has(ticket.id)), ...matches.slice(0, 20)];
  const toggle = id => setValues(previous => ({ ...previous, ticketIds: previous.ticketIds.includes(id)
    ? previous.ticketIds.filter(ticketId => ticketId !== id) : [...previous.ticketIds, id] }));

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try { await save('problems', values, problem?.id); onClose(); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return <Modal title={problem ? `Editar ${problem.code}` : 'Investigar un problema'} onClose={onClose} busy={busy} wide>
    <form className="problem-form" onSubmit={submit}>
      <div className="form-grid">
        {field('title', 'Error o problema', { required: true, maxLength: 180, className: 'span-2' })}
        <Field label="Área" value={values.areaId} required options={areaOptions} disabled={busy || Boolean(problem)}
          onChange={value => { setValues(previous => ({ ...previous, areaId: value, ticketIds: [] })); setQuery(''); }} />
        {field('category', 'Clasificación', { required: true, options: [{ value: '', label: 'Selecciona una clasificación' }, ...incidentCategories] })}
        {field('symptoms', 'Síntomas en común', { required: true, type: 'textarea', className: 'span-2', maxLength: 4000 })}
        {field('rootCause', 'Causa raíz', { required: publishing, type: 'textarea', maxLength: 4000 })}
        {field('solution', 'Solución', { required: publishing, type: 'textarea', maxLength: 4000 })}
        {field('status', 'Estado', { options: problemStates, className: 'span-2', hint: 'Publicar hace que la solución aparezca al comparar incidencias antes de asignarlas.' })}
      </div>
      {values.areaId && <fieldset className="problem-panel">
        <legend>Incidencias relacionadas ({selected.size})</legend>
        <Field label="Buscar incidencias del área" type="search" value={query} onChange={setQuery} placeholder="Folio, título o síntoma" />
        {matches.length > 20 && <p role="status">Se muestran 20 resultados. Escribe un folio o un síntoma para acotar la búsqueda.</p>}
        {!tickets.length && <p role="status">No se encontraron incidencias para vincular.</p>}
        <ul className="problem-ticket-list">
          {tickets.map(ticket => <li key={ticket.id}>
            <label><input type="checkbox" checked={selected.has(ticket.id)}
              disabled={busy || (!selected.has(ticket.id) && selected.size >= 100)} onChange={() => toggle(ticket.id)} />
              <span><strong>{ticket.title}</strong><small>{ticket.code} · {ticket.status}</small></span>
            </label>
            <details><summary>Ver información técnica</summary><p>{ticket.description}</p>
              {(ticket.diagnosis || ticket.resolution) && <KnownErrorDetails problem={{ rootCause: ticket.diagnosis, solution: ticket.resolution }} />}
            </details>
          </li>)}
        </ul>
      </fieldset>}
      <ErrorMessage error={error} />
      <div className="problem-footer"><Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Cancelar</Button>
        <Button type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Guardar problema'}</Button></div>
    </form>
  </Modal>;
}

export function Problems({ db, save }) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [viewId, setViewId] = useState(null);
  const [editor, setEditor] = useState(null);
  const canEdit = canInvestigate(db.me);
  const problems = db.problems || [];
  const rows = problems.filter(problem => (!status || problem.status === status) && normalized(
    `${problem.code} ${problem.title} ${problem.symptoms} ${problem.category} ${areaName(db, problem.areaId)}`
  ).includes(normalized(query.trim()))).sort((a, b) => b.code.localeCompare(a.code, 'es', { numeric: true }));
  const view = problems.find(problem => problem.id === viewId);
  const closeView = () => setViewId(null);
  return <div className="problem-workspace">
    <div className="problem-toolbar">
      <SearchBox value={query} onChange={setQuery} label="Buscar problemas o errores conocidos" placeholder="Buscar por folio, síntoma o área" />
      {canEdit && <Field label="Estado" value={status} onChange={setStatus} options={[{ value: '', label: 'Todos los estados' }, ...problemStates]} />}
      {canEdit && <Button icon={Plus} disabled={!db.areas.length || db.meta?.stale} onClick={() => setEditor({})}>Investigar problema</Button>}
    </div>
    {rows.length ? <ul className="problem-list">
      {rows.map(problem => <li key={problem.id}>
        <div><small>{problem.code} · {areaName(db, problem.areaId)} · {problem.category}</small><h3>{problem.title}</h3>
          <p>{problem.symptoms}</p><Badge value={problem.status} />
          {canEdit && <small>{problem.investigatorName} · {problem.ticketIds.length} incidencias vinculadas</small>}
        </div>
        <Button type="button" variant="secondary" onClick={() => setViewId(problem.id)}>Ver problema</Button>
      </li>)}
    </ul> : <Empty icon={query ? Search : BookOpen}
      title={query || status ? 'Sin resultados' : canEdit ? 'Aún no hay problemas registrados' : 'Aún no hay errores conocidos'}
      text={query || status ? 'Prueba con otro término o estado.' : canEdit ? db.areas.length ? 'Crea una investigación y vincula las incidencias que comparten el mismo síntoma.' : 'Solicita acceso a un área para registrar problemas.' : 'Aquí aparecerán las soluciones publicadas para tus áreas.'} />}
    {view && !editor && <Modal title={view.title} subtitle={`${view.code} · ${areaName(db, view.areaId)} · ${view.category}`} onClose={closeView}>
      <div className="problem-panel"><Badge value={view.status} /><h3>Síntomas</h3><p>{view.symptoms}</p><KnownErrorDetails problem={view} />
        {canEdit && <><h3>Incidencias relacionadas</h3><ul>{db.problemTickets.filter(ticket => view.ticketIds.includes(ticket.id)).map(ticket =>
          <li key={ticket.id}>{ticket.code} · {ticket.title}</li>)}</ul>
          {!view.ticketIds.length && <p>Aún no hay incidencias vinculadas.</p>}
          <Button type="button" disabled={db.meta?.stale} onClick={() => setEditor({ problem: view })}>Editar investigación</Button></>}
      </div>
    </Modal>}
    {editor && canEdit && <ProblemEditor problem={editor.problem} db={db} save={save} onClose={() => setEditor(null)} />}
  </div>;
}
