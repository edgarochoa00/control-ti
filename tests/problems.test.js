import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyDatabase, mutateDatabase, visibleDatabase } from '../lib/campus/domain.js';
import { matchingKnownErrors } from '../lib/campus/problems.js';

test('el gestor publica una investigación reutilizable en el área y el técnico recibe la referencia seleccionada', () => {
  const db = emptyDatabase(true);
  delete db.problems;
  const now = '2026-10-05T15:00:00Z';
  const act = (uid, resource, id, input) => mutateDatabase(db, uid, resource, id, input, now);
  const admin = 'local-admin', requester = 'local-requester', tech = 'local-technician';
  const area = name => act(admin, 'areas', null, { name, building: 'Laboratorio' }).id;
  const lab = area('Pruebas'), other = area('Otra área');
  const manager = (uid, areaId) => act(admin, 'users', null, {
    uid, name: uid, email: `${uid}@example.com`, role: 'problem_manager', scope: 'areas', areaIds: [areaId], active: true,
  }).id;
  const gestor = manager('gestor', lab), otherManager = manager('otro-gestor', other);
  const report = (areaId, title) => act(requester, 'tickets', null, {
    areaId, title, description: 'Se desconecta la conexión de red', location: 'Mesa 1', contact: 'Contacto privado',
  });
  const source = report(lab, 'Conexión intermitente'), second = report(lab, 'Conexión inestable');
  const foreign = report(other, 'Conexión intermitente'), fresh = report(lab, 'Conexion intermitente en el laboratorio');
  const draft = { title: 'Conexión intermitente', areaId: lab, category: 'Redes', symptoms: 'La conexión se corta cada minuto', ticketIds: [source.id, second.id] };
  assert.throws(() => act(tech, 'problems', null, draft), { status: 403 });
  assert.throws(() => act(gestor, 'problems', null, { ...draft, ticketIds: [foreign.id] }), /misma área/);
  const investigation = act(gestor, 'problems', null, draft);
  assert.equal(investigation.investigatorId, gestor);
  assert.equal(visibleDatabase(db, admin, 'local').problems.length, 0);
  const researcherView = visibleDatabase(db, gestor, 'local');
  assert.deepEqual(researcherView.problemTickets.map(t => t.id), [source.id, second.id, fresh.id]);
  assert.ok(!('contact' in researcherView.problemTickets[0]));
  assert.equal(researcherView.tickets.length, 0);

  const publish = { version: investigation.version, status: 'Solución publicada' };
  assert.throws(() => act(otherManager, 'problems', investigation.id, publish), { status: 403 });
  assert.throws(() => act(gestor, 'problems', investigation.id, publish), /Causa raíz/);
  const published = act(gestor, 'problems', investigation.id, { ...publish, rootCause: 'Puerto defectuoso', solution: 'Cambiar de puerto y comprobar el enlace' });
  assert.throws(() => act(gestor, 'problems', investigation.id, publish), { status: 409 });
  const library = visibleDatabase(db, admin, 'local').problems;
  assert.equal(library[0].id, published.id);
  assert.ok(!('ticketIds' in library[0]));
  assert.deepEqual(matchingKnownErrors(library, fresh, 'Redes').map(p => p.id), [published.id]);
  assert.deepEqual(matchingKnownErrors(library, fresh, 'Software'), []);
  assert.deepEqual(matchingKnownErrors(library, foreign, 'Redes'), []);
  assert.deepEqual(matchingKnownErrors(library, fresh, 'Redes', 'puert').map(p => p.id), [published.id]);

  const assign = { action: 'assign', assigneeId: tech, priority: 'Media', category: 'Redes', scheduledAt: now, estimatedMinutes: 60 };
  assert.throws(() => act(gestor, 'tickets', fresh.id, assign), { status: 404 });
  assert.throws(() => act(admin, 'tickets', foreign.id, { ...assign, knownErrorId: published.id }), { status: 409 });
  const assigned = act(admin, 'tickets', fresh.id, { ...assign, knownErrorId: published.id });
  assert.equal(assigned.status, 'Asignado');
  assert.equal(visibleDatabase(db, tech, 'local').tickets[0].knownError.solution, published.solution);
  assert.ok(!('knownError' in visibleDatabase(db, requester, 'local').tickets.find(t => t.id === fresh.id)));

  act(gestor, 'problems', investigation.id, { status: 'Archivado', version: published.version });
  assert.equal(visibleDatabase(db, tech, 'local').problems.length, 0);
  assert.equal(visibleDatabase(db, tech, 'local').tickets[0].knownError.solution, published.solution);
  assert.throws(() => act(admin, 'tickets', fresh.id, { ...assign, knownErrorId: published.id }), { status: 409 });
  const unrelated = act(admin, 'tickets', source.id, { ...assign, scheduledAt: '2026-10-05T17:00:00Z', knownErrorId: '' });
  assert.equal(unrelated.status, 'Asignado');
  assert.equal(unrelated.knownError, undefined);
});
