import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Firestore adapter with an in-memory double that counts billed operations.
process.env.FIREBASE_PROJECT_ID = 'test-project';
delete process.env.CAMPUS_LOCAL_MODE;
const { withDatabase, resetDatabaseCache, useFirestoreForTests } = await import('../lib/campus/repository.js');
const { mutateDatabase, visibleDatabase } = await import('../lib/campus/domain.js');

function fakeFirestore() {
  const store = new Map(), stats = { reads: 0, writes: 0, deletes: 0 }, failures = { quota: false };
  const snap = path => ({ id: path.split('/').pop(), exists: store.has(path), data: () => store.has(path) ? structuredClone(store.get(path)) : undefined });
  class Doc { constructor(path) { this.path = path; this.id = path.split('/').pop(); } async get() { if (failures.quota) throw Object.assign(new Error('8 RESOURCE_EXHAUSTED: Quota exceeded.'), { code: 8 }); stats.reads++; return snap(this.path); } }
  class Collection { constructor(name) { this.name = name; } doc(id) { return new Doc(`${this.name}/${id}`); } where(field, op, value) { return { collection: this.name, field, value }; } }
  const query = ref => [...store.keys()].filter(path => path.startsWith(`${ref.collection || ref.name}/`)).map(snap).filter(doc => !ref.field || doc.data()[ref.field] === ref.value);
  return {
    store, stats, failures,
    collection: name => new Collection(name),
    async runTransaction(fn, options = {}) {
      if (failures.quota) throw Object.assign(new Error('8 RESOURCE_EXHAUSTED: Quota exceeded.'), { code: 8 });
      const writes = [];
      const transaction = {
        async get(ref) { if (ref instanceof Doc) { stats.reads++; return snap(ref.path); } const docs = query(ref); stats.reads += Math.max(1, docs.length); return { docs, size: docs.length, empty: !docs.length }; },
        async getAll(...refs) { stats.reads += refs.length; return refs.map(ref => snap(ref.path)); },
        set(ref, data) { assert.ok(!options.readOnly, 'una lectura no escribe'); writes.push([ref.path, structuredClone(data)]); return transaction; },
        create(ref, data) { writes.push([ref.path, structuredClone(data)]); return transaction; },
        delete(ref) { writes.push([ref.path, null]); return transaction; },
      };
      const result = await fn(transaction);
      for (const [path, data] of writes) { if (data === null) { store.delete(path); stats.deletes++; } else { store.set(path, data); stats.writes++; } }
      return result;
    },
  };
}
// The same data that exists in production today: one document per record and a revision.
function seed(firestore) {
  const put = (path, data) => firestore.store.set(path, data);
  put('campus_meta/state', { version: 2, sequence: 0, revision: 93 });
  put('campus_users/admin', { name: 'Administración', email: 'admin@example.com', role: 'admin', active: true, scope: 'all', areaIds: [], permissions: ['tickets.manage'] });
  put('campus_users/maria', { name: 'María', email: 'maria@example.com', role: 'requester', active: true, scope: 'all', areaIds: [], permissions: ['tickets.create'] });
  put('campus_areas/lab', { name: 'Laboratorio', building: 'A', responsible: '', notes: '' });
  for (let i = 0; i < 28; i++) put(`campus_events/e${i}`, { resource: 'areas', recordId: 'lab', label: 'Registro creado', detail: '', actorId: 'admin', actorName: 'Administración', createdAt: `2026-10-01T10:${String(i).padStart(2, '0')}:00Z` });
}
const read = (uid, options = {}) => withDatabase((db, info) => db ? visibleDatabase(db, uid, 'firebase') : info, false, options);
const write = (uid, resource, id, input) => withDatabase(db => ({ data: mutateDatabase(db, uid, resource, id, input), snapshot: visibleDatabase(db, uid, 'firebase') }), true);
let firestore;
beforeEach(() => { firestore = fakeFirestore(); seed(firestore); useFirestoreForTests(firestore); });
const reads = action => async () => { const before = firestore.stats.reads; const result = await action(); return { result, reads: firestore.stats.reads - before }; };

test('una instancia caliente lee un solo documento por petición y since evita enviar datos', async () => {
  const cold = await reads(() => read('maria'))();
  assert.equal(cold.result.me.id, 'maria');
  assert.ok(cold.reads > 30, 'la primera carga sin copia compacta lee los registros');
  assert.equal(firestore.store.get('campus_cache/manifest').revision, 93);
  const warm = await reads(() => read('maria'))();
  assert.equal(warm.reads, 1);
  assert.equal(warm.result.revision, 93);
  const unchanged = await reads(() => read('maria', { since: 93 }))();
  assert.deepEqual(unchanged.result, { unchanged: true, revision: 93 });
  assert.equal(unchanged.reads, 1);
});

test('una instancia nueva usa la copia compacta: lecturas constantes sin importar cuántos registros haya', async () => {
  await read('admin');
  for (let i = 0; i < 300; i++) firestore.store.set(`campus_notifications/n${i}`, { userId: 'maria', ticketId: 'x', title: 'Aviso', detail: '', read: true, createdAt: '2026-10-19T10:00:00Z' });
  firestore.store.set('campus_meta/state', { ...firestore.store.get('campus_meta/state'), revision: 94 });
  const rebuilt = await reads(() => read('admin'))();
  assert.ok(rebuilt.reads > 300, 'un cambio externo sin copia compacta obliga una lectura completa');
  assert.equal(firestore.store.get('campus_cache/manifest').revision, 94);
  resetDatabaseCache();
  const cold = await reads(() => read('admin'))();
  assert.ok(cold.reads <= 5, `una instancia nueva leyó ${cold.reads} documentos`);
  assert.equal(cold.result.areas.length, 1);
});

test('escribir actualiza registros, revisión y copia compacta en la misma transacción y devuelve la vista nueva', async () => {
  await read('admin');
  const before = firestore.stats.reads;
  const result = await write('admin', 'areas', null, { name: 'Taller', building: 'B' });
  assert.equal(firestore.stats.reads - before, 1);
  assert.equal(result.snapshot.revision, 94);
  assert.ok(result.snapshot.areas.some(area => area.name === 'Taller'));
  assert.equal(firestore.store.get('campus_meta/state').revision, 94);
  assert.equal(firestore.store.get(`campus_areas/${result.data.id}`).name, 'Taller');
  assert.equal(firestore.store.get('campus_cache/manifest').revision, 94);
  assert.ok(firestore.store.get('campus_cache/part-0').data.includes('"Taller"'));
  resetDatabaseCache();
  const cold = await read('admin');
  assert.ok(cold.areas.some(area => area.name === 'Taller'));
  // A failed validation does not write anything.
  const writes = firestore.stats.writes;
  await assert.rejects(() => write('admin', 'areas', null, { name: 'Taller', building: 'B' }), error => error.status === 422);
  assert.equal(firestore.stats.writes, writes);
});

test('los registros que la lógica elimina se borran también en Firestore y en la copia compacta', async () => {
  await read('admin');
  for (let i = 0; i < 120; i++) firestore.store.set(`campus_notifications/old${i}`, { userId: 'maria', ticketId: 't', title: 'Aviso', detail: '', read: true, createdAt: '2026-07-01T10:00:00Z' });
  firestore.store.set('campus_meta/state', { ...firestore.store.get('campus_meta/state'), revision: 94 });
  await write('admin', 'areas', null, { name: 'Bodega', building: 'C' });
  assert.equal([...firestore.store.keys()].filter(path => path.startsWith('campus_notifications/')).length, 0);
  assert.ok(firestore.stats.deletes >= 120);
  assert.ok(!firestore.store.get('campus_cache/part-0').data.includes('old1'));
});

test('con muchos datos la copia compacta se divide en partes menores a 1 MiB y se reconstruye igual', async () => {
  for (let i = 0; i < 3000; i++) firestore.store.set(`campus_events/big${i}`, { resource: 'areas', recordId: 'lab', label: 'Registro', detail: 'Ñ'.repeat(300), actorId: 'admin', actorName: 'Administración', createdAt: '2026-10-02T10:00:00Z' });
  const first = await read('admin');
  const manifest = firestore.store.get('campus_cache/manifest');
  assert.ok(manifest.parts >= 2, `partes: ${manifest.parts}`);
  for (let i = 0; i < manifest.parts; i++) assert.ok(Buffer.byteLength(firestore.store.get(`campus_cache/part-${i}`).data) < 1_000_000);
  resetDatabaseCache();
  const cold = await reads(() => read('admin'))();
  assert.equal(cold.result.events.length, first.events.length);
  assert.equal(cold.reads, 3 + manifest.parts);
});

test('sin cuota se muestra la última información en solo lectura y no se aceptan cambios', async () => {
  await read('maria');
  firestore.failures.quota = true;
  const stale = await read('maria');
  assert.equal(stale.meta.stale, true);
  assert.equal(stale.me.id, 'maria');
  await assert.rejects(() => write('admin', 'areas', null, { name: 'Sin cuota', building: 'X' }), error => error.status === 503 && error.code === 'QUOTA' && /límite diario/.test(error.message));
  resetDatabaseCache();
  await assert.rejects(() => read('maria'), error => error.status === 503 && error.code === 'QUOTA');
});
