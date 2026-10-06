import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults } from '../lib/campus/catalog.js';
import { applyCoordination, canCoordinateAsResponsible, isCoordinationCurrent, invalidateCoordination, responsibleForTicket } from '../lib/campus/coordination.js';
import { assignmentCandidates, assignmentIssue, assignmentLoad, assignmentRotation, lastAssignmentAt, recordAssignmentRotation } from '../lib/campus/support.js';

const now = '2026-10-06T15:00:00Z', proposedAt = '2026-10-06T16:00:00Z';
const person = (id, role, extra = {}) => ({ id, name: id, role, active: true, scope: 'all', areaIds: [], permissions: [...defaults[role]], ...extra });
function setup() {
  const users = [person('tech-a', 'technician'), person('tech-b', 'technician'), person('responsible', 'requester', { permissions: [] }), person('reporter', 'requester'), person('manager', 'manager'), person('chief', 'chief')];
  const ticket = { id: 'ticket', areaId: 'area-a', equipmentId: 'ci-a', requesterId: 'reporter', assigneeId: 'tech-a', assigneeName: 'tech-a', category: 'Hardware', status: 'Asignado', scheduledAt: now, estimatedMinutes: 60, evaluations: [], createdAt: now };
  const db = { users, equipment: [{ id: 'ci-a', areaId: 'area-a', responsibleId: 'responsible', responsible: 'Nombre histórico' }], tickets: [ticket], events: [] };
  const act = (id, command, input, at = now) => applyCoordination(db, users.find(user => user.id === id), ticket, command, input, at);
  const propose = (input = {}) => act('tech-a', 'propose-time', { scheduledAt: proposedAt, message: '¿Puedes recibirnos para revisar la fuente?', ...input });
  return { db, ticket, act, propose };
}

test('técnico y responsable del CI coordinan una hora sin necesitar permiso para reportar ni asignar una nota', () => {
  const { db, ticket, act, propose } = setup();
  const responsible = db.users.find(user => user.id === 'responsible');
  assert.deepEqual(responsible.permissions, []);
  assert.equal(canCoordinateAsResponsible(db, responsible, ticket), true);
  assert.equal(canCoordinateAsResponsible(db, db.users.find(user => user.id === 'reporter'), ticket), false);
  act('tech-a', 'contact', { message: 'Buenos días, voy a revisar el equipo.' });
  const result = propose();
  assert.equal(result.label, 'Hora de atención propuesta');
  assert.equal(ticket.scheduledAt, now);
  assert.equal(ticket.coordination.status, 'Propuesta');
  assert.equal(isCoordinationCurrent(db, ticket), true);
  const proposalId = ticket.coordination.proposalId;
  act('responsible', 'respond-time', { proposalId, accepted: true, message: 'Te espero en el laboratorio.' });
  assert.equal(ticket.coordination.status, 'Confirmada');
  assert.equal(ticket.scheduledAt, '2026-10-06T16:00:00.000Z');
  assert.equal(isCoordinationCurrent(db, ticket), true);
  assert.equal(ticket.contactLog.length, 3);
  assert.equal(ticket.contactLog[2].actorId, 'responsible');
  assert.equal(ticket.contactLog[0].responsibleId, 'responsible');
  assert.deepEqual(ticket.evaluations, []);
  act('responsible', 'contact', { message: 'La mesa está disponible.' });
  assert.equal(ticket.contactLog[3].actorId, 'responsible');
});

test('reportante, jefe, encargado y técnicos ajenos no pueden hacerse pasar por el responsable o técnico asignado', () => {
  const { ticket, act, propose } = setup();
  for (const id of ['reporter', 'manager', 'chief', 'tech-b']) assert.throws(() => act(id, 'contact', { message: 'Hola' }), error => error.status === 403);
  assert.throws(() => act('responsible', 'propose-time', { scheduledAt: proposedAt, message: 'A las nueve' }), error => error.status === 403);
  propose();
  for (const id of ['reporter', 'manager', 'chief', 'tech-a', 'tech-b']) assert.throws(() => act(id, 'respond-time', { proposalId: ticket.coordination.proposalId, accepted: true }), error => error.status === 403);
  assert.equal(ticket.contactLog.length, 1);
});

test('responsable sin acceso al área o cuenta activa no recibe capacidad de coordinar', () => {
  const { db, ticket, act } = setup();
  const responsible = db.users.find(user => user.id === 'responsible');
  responsible.scope = 'areas'; responsible.areaIds = ['area-b'];
  assert.equal(responsibleForTicket(db, ticket), null);
  assert.equal(canCoordinateAsResponsible(db, responsible, ticket), false);
  assert.throws(() => act('responsible', 'contact', { message: 'Hola' }), error => error.status === 409);
  responsible.scope = 'all'; responsible.active = false;
  assert.equal(canCoordinateAsResponsible(db, responsible, ticket), false);
  assert.throws(() => act('tech-a', 'propose-time', { scheduledAt: proposedAt, message: 'Hola' }), error => error.status === 409);
});

test('CI con responsable de texto antiguo exige vincular cuenta y no suplanta al reportante', () => {
  const { db, ticket, act } = setup();
  delete db.equipment[0].responsibleId;
  assert.equal(db.equipment[0].responsible, 'Nombre histórico');
  assert.equal(responsibleForTicket(db, ticket), null);
  assert.throws(() => act('tech-a', 'contact', { message: 'Hola' }), /Vincula una cuenta/);
  ticket.equipmentId = '';
  assert.throws(() => act('reporter', 'contact', { message: 'Yo confirmo' }), error => error.status === 409);
});

test('confirmar comprueba nuevamente conflictos creados desde que se propuso la hora', () => {
  const { db, ticket, act, propose } = setup();
  propose();
  db.tickets.push({ id: 'new-work', areaId: 'area-a', assigneeId: 'tech-a', status: 'Asignado', scheduledAt: proposedAt, estimatedMinutes: 30 });
  assert.throws(() => act('responsible', 'respond-time', { proposalId: ticket.coordination.proposalId, accepted: true }), error => error.status === 409 && /ya tiene un trabajo/.test(error.message));
  assert.equal(ticket.scheduledAt, now);
  assert.equal(ticket.coordination.status, 'Propuesta');
  assert.equal(ticket.contactLog.length, 1);
  act('responsible', 'respond-time', { proposalId: ticket.coordination.proposalId, accepted: false, message: 'Prefiero después de las diez.' });
  assert.equal(ticket.coordination.status, 'Rechazada');
  assert.equal(ticket.scheduledAt, now);
});

test('propuestas anteriores, cambios de responsable, reasignación y programación obsoleta no se confirman', () => {
  const { db, ticket, act, propose } = setup();
  propose(); const previousId = ticket.coordination.proposalId;
  propose({ scheduledAt: '2026-10-06T17:00:00Z' });
  assert.throws(() => act('responsible', 'respond-time', { proposalId: previousId, accepted: true }), error => error.status === 409);
  const proposalId = ticket.coordination.proposalId;
  ticket.assigneeId = 'tech-b';
  assert.equal(isCoordinationCurrent(db, ticket), false);
  assert.throws(() => act('responsible', 'respond-time', { proposalId, accepted: true }), error => error.status === 409);
  assert.throws(() => act('tech-a', 'contact', { message: 'Soy el anterior técnico' }), error => error.status === 403);
  ticket.assigneeId = 'tech-a'; ticket.scheduledAt = '2026-10-06T18:00:00Z';
  assert.equal(isCoordinationCurrent(db, ticket), false);
  assert.throws(() => act('responsible', 'respond-time', { proposalId, accepted: true }), error => error.status === 409);
  ticket.scheduledAt = now; db.equipment[0].responsibleId = 'reporter';
  assert.equal(isCoordinationCurrent(db, ticket), false);
  assert.throws(() => act('responsible', 'respond-time', { proposalId, accepted: true }), error => error.status === 403);
  assert.throws(() => act('reporter', 'respond-time', { proposalId, accepted: true }), error => error.status === 409);
  invalidateCoordination(ticket, now, 'Cambió el responsable del CI.');
  assert.equal(ticket.coordination.status, 'Invalidada');
  assert.equal(ticket.contactLog.length, 2);
});

test('fecha, mensaje, confirmación, campos ajenos y estados cerrados se validan sin cambios parciales', () => {
  const { ticket, act, propose } = setup();
  assert.throws(() => propose({ scheduledAt: '2026-10-05T16:00:00Z' }), /pasado/);
  assert.throws(() => propose({ scheduledAt: '2026-10-06T16:00' }), /fecha y hora/);
  assert.throws(() => propose({ message: ' '.repeat(4) }), /mensaje/);
  assert.throws(() => act('tech-a', 'contact', { message: 'Hola', rating: 5 }), /campos no permitidos/);
  propose();
  assert.throws(() => act('responsible', 'respond-time', { proposalId: ticket.coordination.proposalId, accepted: 'true' }), /Indica si puedes/);
  assert.throws(() => act('responsible', 'respond-time', { proposalId: ticket.coordination.proposalId, accepted: false, message: '' }), /mensaje/);
  ticket.status = 'En atención';
  assert.throws(() => act('responsible', 'respond-time', { proposalId: ticket.coordination.proposalId, accepted: true }), error => error.status === 409);
  act('tech-a', 'contact', { message: 'La atención está en curso.' });
  ticket.status = 'Cerrado';
  assert.throws(() => act('responsible', 'contact', { message: 'Hola' }), error => error.status === 409);
});

test('rotación prioriza última asignación antigua, conserva elegibilidad y desempata por carga e identidad', () => {
  const { db, ticket } = setup();
  db.users.push(person('tech-c', 'technician'), person('tech-inactive', 'technician', { active: false }), person('tech-other-area', 'technician', { scope: 'areas', areaIds: ['area-b'] }), person('tech-network', 'technician', { specialties: ['Redes'] }), person('tech-evening', 'technician', { availability: { days: [2], start: '14:00', end: '18:00', timeZone: 'America/Mazatlan' } }));
  ticket.assignmentHistory = [{ technicianId: 'tech-a', assignedAt: '2026-10-06T14:00:00Z' }];
  db.tickets.push({ id: 'old', assigneeId: 'tech-b', status: 'Cerrado', assignmentHistory: [{ technicianId: 'tech-b', assignedAt: '2026-10-01T14:00:00Z' }] });
  db.tickets.push({ id: 'load-c', assigneeId: 'tech-c', status: 'Asignado', scheduledAt: '2026-10-06T20:00:00Z', estimatedMinutes: 90, assignmentHistory: [{ technicianId: 'tech-c', assignedAt: '2026-10-01T14:00:00Z' }] });
  const order = assignmentRotation(db, ticket, proposedAt, 60);
  assert.deepEqual(order.map(candidate => candidate.technicianId), ['tech-b', 'tech-c', 'tech-a']);
  assert.deepEqual(order.map(candidate => candidate.rank), [1, 2, 3]);
  assert.equal(order[1].loadMinutes, 90);
  assert.deepEqual(assignmentCandidates(db, ticket, proposedAt, 60).map(user => user.id), ['tech-b', 'tech-c', 'tech-a']);
  assert.match(assignmentIssue(db, db.users.find(user => user.id === 'tech-network'), ticket, proposedAt, 60), /especialidad/);
  assert.match(assignmentIssue(db, db.users.find(user => user.id === 'tech-evening'), ticket, proposedAt, 60), /horario/);
  assert.match(assignmentIssue(db, db.users[0], ticket, proposedAt, 0), /duración válidas/);
});

test('historial de rotación conserva turno, decisión manual y candidatos incluso después de cerrar la incidencia', () => {
  const { db, ticket } = setup();
  ticket.assigneeId = '';
  const candidates = assignmentCandidates(db, ticket, proposedAt, 60);
  const techB = db.users.find(user => user.id === 'tech-b');
  ticket.scheduledAt = proposedAt;
  const entry = recordAssignmentRotation(db, ticket, techB, db.users.find(user => user.id === 'manager'), now, { candidates, previousAssigneeId: 'tech-a', automatic: false });
  assert.equal(entry.selectedRank, 2);
  assert.equal(entry.assignedBy, 'manager');
  assert.equal(entry.previousAssigneeId, 'tech-a');
  assert.equal(entry.candidateOrder[0].technicianId, 'tech-a');
  assert.equal(entry.algorithm, 'oldest-assignment-then-load');
  ticket.assigneeId = techB.id; ticket.status = 'Cerrado';
  assert.equal(lastAssignmentAt(db, techB.id), now);
  assert.equal(assignmentCandidates(db, { ...ticket, id: 'another' }, '2026-10-06T18:00:00Z', 60)[0].id, 'tech-a');
  assert.equal(ticket.assignmentHistory[0].automatic, false);
});

test('historial antiguo usa la fecha real del evento de asignación y no la fecha de actualización posterior', () => {
  const { db, ticket } = setup();
  ticket.updatedAt = '2026-10-06T20:00:00Z';
  db.events.push({ resource: 'tickets', recordId: ticket.id, label: 'Trabajo asignado', createdAt: '2026-10-06T14:00:00Z' }, { resource: 'tickets', recordId: ticket.id, label: 'Incidencia liberada', createdAt: '2026-10-06T19:00:00Z' });
  assert.equal(lastAssignmentAt(db, 'tech-a'), '2026-10-06T14:00:00Z');
  assert.equal(assignmentCandidates(db, ticket, proposedAt, 60)[0].id, 'tech-b');
});

test('recuperar la asignación antigua usa el evento del folio y conserva su fecha frente a otro trabajo posterior', () => {
  const {db,ticket}=setup();
  db.tickets.push({id:'another',assigneeId:'tech-a',assignedAt:'2026-10-06T14:00:00Z',assignmentHistory:[{technicianId:'tech-a',assignedAt:'2026-10-06T14:00:00Z'}]});
  db.events.push({resource:'tickets',recordId:ticket.id,label:'Trabajo asignado',createdAt:'2026-10-01T14:00:00Z'});
  recordAssignmentRotation(db,ticket,db.users[1],db.users.find(person=>person.id==='manager'),now,{previousAssigneeId:'tech-a',automatic:false});
  assert.equal(ticket.assignmentHistory[0].technicianId,'tech-a');
  assert.equal(ticket.assignmentHistory[0].assignedAt,'2026-10-01T14:00:00Z');
  assert.equal(ticket.assignmentHistory[1].technicianId,'tech-b');
});

test('agregados de rotación mantienen orden y carga de otras áreas sin revelar sus incidencias', () => {
  const { db, ticket } = setup();
  db.assignmentTurns = [{ technicianId: 'tech-a', lastAssignedAt: '2026-10-01T14:00:00Z', loadMinutes: 150 }, { technicianId: 'tech-b', lastAssignedAt: '2026-10-05T14:00:00Z', loadMinutes: 0 }];
  assert.equal(lastAssignmentAt(db, 'tech-a'), '2026-10-01T14:00:00Z');
  assert.equal(assignmentLoad(db, 'tech-a', ticket.id), 90);
  assert.equal(assignmentCandidates(db, ticket, proposedAt, 60)[0].id, 'tech-a');
  assert.equal(db.tickets.length, 1);
});

test('interfaz permite propuesta del técnico, respuesta del responsable y lectura del seguimiento', { timeout: 30000 }, async () => {
  const [{ JSDOM }, { build }, fs, path, os, { pathToFileURL }, { default: React }] = await Promise.all([import('jsdom'), import('esbuild'), import('node:fs/promises'), import('node:path'), import('node:os'), import('node:url'), import('react')]);
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost:3000', pretendToBeVisual: true });
  for (const key of ['window', 'document', 'Element', 'HTMLElement', 'HTMLInputElement', 'HTMLSelectElement', 'Node', 'NodeFilter', 'MutationObserver', 'CustomEvent', 'Event', 'MouseEvent', 'KeyboardEvent', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'location', 'history']) globalThis[key] = dom.window[key];
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  dom.window.HTMLElement.prototype.hasPointerCapture = () => false;
  dom.window.HTMLElement.prototype.setPointerCapture = () => {};
  dom.window.HTMLElement.prototype.releasePointerCapture = () => {};
  dom.window.HTMLElement.prototype.scrollIntoView = () => {};
  const { render, screen, within, cleanup, fireEvent, waitFor } = await import('@testing-library/react');
  const { default: userEvent } = await import('@testing-library/user-event');
  const { Theme } = await import('@radix-ui/themes');
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'campus-coordination-ui-'));
  const artifact = path.join(process.cwd(), 'tests', `.generated-coordination-${process.pid}.mjs`);
  try {
    const bundle = await build({ stdin: { contents: "export { TicketDetail } from './components/campus/ticket-detail.js';", resolveDir: process.cwd(), loader: 'jsx' }, bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic', loader: { '.js': 'jsx' }, external: ['react', 'react-dom', 'react/jsx-runtime', 'lucide-react', '@radix-ui/themes'] });
    await fs.writeFile(artifact, bundle.outputFiles[0].text);
    const { TicketDetail } = await import(pathToFileURL(artifact).href);
    const { db, ticket } = setup();
    Object.assign(db, { equipmentOptions: db.equipment.map(equipment => ({ ...equipment, name: 'Computadora de laboratorio' })), services: [], settings: [], areas: [{ id: 'area-a', name: 'Laboratorio' }] });
    Object.assign(ticket, { title: 'Equipo sin encendido', description: 'No responde', code: 'SOL-2026-S2-0001', requesterName: 'Reportante', priority: 'Alta', location: 'Mesa 1' });
    const user = userEvent.setup({ document: dom.window.document });
    function Workflow({ uid }) {
      const [, update] = React.useState(0);
      db.me = db.users.find(person => person.id === uid);
      const save = async (resource, input) => {
        applyCoordination(db, db.me, ticket, input.action, input, now);
        update(value => value + 1);
        return ticket;
      };
      return React.createElement(TicketDetail, { db, ticket, save, onClose() {} });
    }
    const view = render(React.createElement(Theme, null, React.createElement(Workflow, { uid: 'tech-a' })));
    let modal = within(screen.getByRole('dialog'));
    await user.click(modal.getByRole('button', { name: 'Proponer hora de atención' }));
    const inputTime = new Date(new Date(proposedAt).getTime() - new Date(proposedAt).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    fireEvent.change(modal.getByLabelText(/^Hora propuesta de atención/), { target: { value: inputTime } });
    await user.type(modal.getByLabelText(/^Mensaje para el responsable del CI/), '¿Está disponible la mesa?');
    await user.click(modal.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => assert.equal(ticket.coordination?.status, 'Propuesta'));
    view.rerender(React.createElement(Theme, null, React.createElement(Workflow, { key: 'responsible', uid: 'responsible' })));
    modal = within(screen.getByRole('dialog'));
    assert.equal(modal.queryByRole('button', { name: 'Iniciar trabajo' }), null);
    assert.equal(modal.queryByRole('button', { name: 'Asignar calificación' }), null);
    await user.click(modal.getByRole('button', { name: 'Confirmar o cambiar la hora' }));
    await user.type(modal.getByLabelText('Mensaje al técnico (opcional)'), 'Confirmo, aquí te espero.');
    await user.click(modal.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => assert.equal(ticket.coordination?.status, 'Confirmada'));
    await user.click(modal.getByRole('tab', { name: 'Coordinar atención' }));
    assert.ok(modal.getAllByText('¿Está disponible la mesa?', { selector: 'p' }).length);
    assert.ok(modal.getByText('Confirmo, aquí te espero.', { selector: 'p' }));
    assert.equal(ticket.contactLog.length, 2);
  } finally {
    cleanup(); dom.window.close();
    await fs.rm(artifact, { force: true }); await fs.rm(temporary, { recursive: true, force: true });
  }
});
