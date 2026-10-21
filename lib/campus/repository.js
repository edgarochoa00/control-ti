import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { collections } from './catalog.js';
import { CampusError, emptyDatabase } from './domain.js';
import { initializeSupport } from './support.js';

export function storageMode() {
  if (process.env.FIREBASE_PROJECT_ID) return 'firebase';
  if (process.env.CAMPUS_LOCAL_MODE === 'true' && process.env.NODE_ENV !== 'production') return 'local';
  return 'unconfigured';
}

// ---------------------------------------------------------------------------
// Local JSON store (development without Firebase and automated tests).
// ---------------------------------------------------------------------------
async function local(work, write, options) {
  const dir = process.env.CAMPUS_DATA_DIR || path.join(process.cwd(), 'data');
  const file = path.join(dir, 'campus-v2.json');
  const key = Symbol.for(`campus-v2:${file}`);
  globalThis[key] ??= Promise.resolve();
  const task = globalThis[key].then(async () => {
    let db;
    try { db = JSON.parse(await readFile(file, 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') throw e; db = emptyDatabase(true); }
    db.invitations ??= [];
    const revision = db.meta?.revision || 0;
    if (!write && options.since === revision) return work(null, { unchanged: true, revision });
    initializeSupport(db);
    if (write) db.meta.revision = revision + 1;
    const result = await work(db, { revision: db.meta.revision || 0 });
    if (write) { await mkdir(dir, { recursive: true }); const temp = `${file}.${randomUUID()}.tmp`; await writeFile(temp, JSON.stringify(db, null, 2)); await rename(temp, file); }
    return result;
  });
  globalThis[key] = task.catch(() => {});
  return task;
}

// ---------------------------------------------------------------------------
// Firestore store.
//
// Records keep one document each (campus_<collection>/<id>), the source of truth that
// older versions and scripts also use. campus_meta/state carries a revision that every
// write increments, so the server can tell with ONE read whether its data is current:
//   1. In memory: the last state this server instance read or wrote, by revision.
//   2. campus_cache: a compact copy of all records in a few large documents, written in
//      the same transaction as each change. A cold instance reads 2 + N documents
//      (N = a few, while the data is under ~0.7 MB per part) instead of every record.
//   3. Full read of every collection, only if the compact copy is missing or older
//      (for example after a write from a script); it is rebuilt right after.
// ---------------------------------------------------------------------------
const PART_LIMIT = 700_000; // UTF-8 bytes of JSON per part (Firestore documents allow 1 MiB)
const PART_HARD_LIMIT = 950_000;
const MAX_PARTS = 8; // even rewriting every part keeps a commit under the 10 MiB request limit
const QUOTA_MESSAGE = 'Se alcanzó el límite diario de uso de la base de datos (plan gratuito de Firebase). Se restablece a la medianoche, hora del Pacífico. Mientras tanto no se pueden guardar cambios.';
let memory = null; // { revision, meta, db, json, placement, partCount, packed }

const rowKey = (collection, id) => `${collection}/${id}`;
const isQuota = error => error?.code === 8 || /RESOURCE_EXHAUSTED|quota/i.test(String(error?.message || ''));
const isUnavailable = error => [4, 14].includes(error?.code) || /DEADLINE_EXCEEDED|UNAVAILABLE/.test(String(error?.message || ''));
function databaseError(error) {
  if (error instanceof CampusError) return error;
  if (isQuota(error)) return new CampusError(QUOTA_MESSAGE, 503, 'QUOTA');
  if (isUnavailable(error)) return new CampusError('No se pudo conectar con la base de datos. Intenta de nuevo en unos segundos.', 503);
  return error;
}
function serialize(db) {
  return new Map(collections.map(key => [key, new Map((db[key] || []).map(row => [row.id, JSON.stringify(row)]))]));
}
function membersOf(db, placement, index) {
  const members = [];
  for (const key of collections) for (const row of db[key] || []) if (placement.get(rowKey(key, row.id)) === index) members.push([key, row.id]);
  return members;
}
function partText(json, members) {
  const sections = new Map();
  for (const [key, id] of members) { if (!sections.has(key)) sections.set(key, []); sections.get(key).push(json.get(key).get(id)); }
  return `{${[...sections].map(([key, rows]) => `${JSON.stringify(key)}:[${rows.join(',')}]`).join(',')}}`;
}
const rowSize = (json, key, id) => Buffer.byteLength(json.get(key).get(id), 'utf8') + 1;
// Rows stay in the part where they were stored; new rows go to the last part.
// Oversized parts move their last rows to new parts.
function repack(db, json, previous, changed, removed) {
  const placement = previous ? new Map(previous.placement) : new Map();
  let partCount = previous ? previous.partCount : 1;
  const dirty = new Set(previous ? [] : [0]);
  if (previous) {
    for (const key of removed) { if (placement.has(key)) dirty.add(placement.get(key)); placement.delete(key); }
    for (const key of changed) { if (!placement.has(key)) placement.set(key, partCount - 1); dirty.add(placement.get(key)); }
  } else for (const key of collections) for (const row of db[key] || []) placement.set(rowKey(key, row.id), 0);
  const parts = new Map(), queue = [...dirty];
  while (queue.length) {
    const index = queue.shift(), members = membersOf(db, placement, index);
    let size = 2 + collections.length * 20, cut = members.length;
    for (let i = 0; i < members.length; i++) { size += rowSize(json, ...members[i]); if (size > PART_LIMIT && i > 0) { cut = i; break; } }
    if (cut < members.length) {
      const next = partCount++;
      for (const [key, id] of members.slice(cut)) placement.set(rowKey(key, id), next);
      queue.push(next);
    }
    const text = partText(json, members.slice(0, cut));
    if (Buffer.byteLength(text, 'utf8') > PART_HARD_LIMIT || partCount > MAX_PARTS) return { ok: false, placement, partCount };
    parts.set(index, text);
  }
  return { ok: true, placement, partCount, parts };
}
function assemble(partSnapshots) {
  const db = Object.fromEntries(collections.map(key => [key, []])), placement = new Map();
  partSnapshots.forEach((snapshot, index) => {
    const data = JSON.parse(snapshot.data().data);
    for (const key of collections) for (const row of data[key] || []) { db[key].push(row); placement.set(rowKey(key, row.id), index); }
  });
  return { db, placement, partCount: partSnapshots.length };
}
function references(firestore) {
  return {
    meta: firestore.collection('campus_meta').doc('state'),
    manifest: firestore.collection('campus_cache').doc('manifest'),
    part: index => firestore.collection('campus_cache').doc(`part-${index}`),
    record: (key, id) => firestore.collection(`campus_${key}`).doc(id),
    collection: key => firestore.collection(`campus_${key}`),
  };
}
// Reads the records for `revision` inside an open transaction: compact copy first.
async function loadState(transaction, refs, revision) {
  const manifest = await transaction.get(refs.manifest);
  const info = manifest.exists ? manifest.data() : null;
  if (info && info.revision === revision && info.parts > 0 && info.parts <= MAX_PARTS) {
    const parts = await transaction.getAll(...Array.from({ length: info.parts }, (_, i) => refs.part(i)));
    if (parts.every(part => part.exists && typeof part.data().data === 'string')) return { ...assemble(parts), packed: true };
  }
  const snapshots = await Promise.all(collections.map(key => transaction.get(refs.collection(key))));
  const db = Object.fromEntries(collections.map((key, i) => [key, snapshots[i].docs.map(doc => ({ ...doc.data(), id: doc.id }))]));
  return { db, packed: false };
}
async function rebuildCompactCopy(firestore, refs, state) {
  const packing = repack(state.db, state.json, null, new Set(), new Set());
  if (!packing.ok) return null;
  try {
    await firestore.runTransaction(async transaction => {
      const meta = await transaction.get(refs.meta);
      if ((meta.data()?.revision || 0) !== state.revision) return;
      for (const [index, data] of packing.parts) transaction.set(refs.part(index), { index, revision: state.revision, data });
      transaction.set(refs.manifest, { revision: state.revision, parts: packing.partCount, format: 1, updatedAt: new Date().toISOString() });
    });
    return packing;
  } catch (error) {
    console.warn('No se pudo actualizar la copia compacta de Firestore:', error.code || error.message);
    return null;
  }
}
let injectedFirestore = null;
function firebase() {
  if (injectedFirestore) return Promise.resolve(injectedFirestore);
  return import('./firebase-admin.js').then(({ firebaseServices }) => firebaseServices().db);
}
let reloading = null;
async function reload(firestore, refs) {
  const loaded = await firestore.runTransaction(async transaction => {
    const current = await transaction.get(refs.meta);
    const meta = current.exists ? current.data() : { version: 2, sequence: 0 };
    return { meta, revision: meta.revision || 0, ...(await loadState(transaction, refs, meta.revision || 0)) };
  }, { readOnly: true });
  const state = { ...loaded, json: serialize(loaded.db) };
  if (!state.packed) {
    const packing = await rebuildCompactCopy(firestore, refs, state);
    if (packing) Object.assign(state, { placement: packing.placement, partCount: packing.partCount, packed: true });
  }
  if (!memory || state.revision >= memory.revision) memory = state;
}
async function firestoreRead(work, options) {
  const firestore = await firebase(), refs = references(firestore);
  // Without quota, keep showing the last known state (read only) instead of failing.
  const stale = error => {
    if (isQuota(error) && memory) return work(withMeta(structuredClone(memory.db), { ...memory.meta, stale: true }), { revision: memory.revision, stale: true });
    throw databaseError(error);
  };
  let meta;
  try { meta = await refs.meta.get(); } catch (error) { return stale(error); }
  const revision = meta.data()?.revision || 0;
  if (options.since === revision) return work(null, { unchanged: true, revision });
  if (memory?.revision !== revision) {
    try {
      // Concurrent requests of a cold instance share one load.
      reloading ??= reload(firestore, refs).finally(() => { reloading = null; });
      await reloading;
    } catch (error) { return stale(error); }
  }
  return work(withMeta(structuredClone(memory.db), memory.meta), { revision: memory.revision });
}
function withMeta(db, meta) {
  db.meta = structuredClone(meta);
  initializeSupport(db);
  return db;
}
async function firestoreWrite(work) {
  const firestore = await firebase(), refs = references(firestore);
  let next;
  try {
    const result = await firestore.runTransaction(async transaction => {
      const metaSnapshot = await transaction.get(refs.meta);
      const meta = metaSnapshot.exists ? metaSnapshot.data() : { version: 2, sequence: 0 };
      const revision = meta.revision || 0;
      let base = memory?.revision === revision ? memory : null;
      if (!base) { const loaded = await loadState(transaction, refs, revision); base = { ...loaded, json: serialize(loaded.db) }; }
      const db = withMeta(structuredClone(base.db), { ...meta, revision: revision + 1 });
      const output = await work(db, { revision: revision + 1 });
      // Only records whose content changed are written (or deleted).
      const json = new Map(), changed = new Set(), removed = new Set();
      for (const key of collections) {
        const before = base.json.get(key) || new Map(), after = new Map();
        for (const row of db[key] || []) {
          if (typeof row.id !== 'string' || !row.id || row.id.includes('/')) throw new CampusError('Identificador de registro no válido.', 500);
          const text = JSON.stringify(row); after.set(row.id, text);
          if (before.get(row.id) !== text) { changed.add(rowKey(key, row.id)); transaction.set(refs.record(key, row.id), row); }
        }
        for (const id of before.keys()) if (!after.has(id)) { removed.add(rowKey(key, id)); transaction.delete(refs.record(key, id)); }
        json.set(key, after);
      }
      const { meta: written, ...collectionsOnly } = db;
      transaction.set(refs.meta, written);
      const packing = repack(collectionsOnly, json, base.packed ? base : null, changed, removed);
      if (packing.ok) {
        for (const [index, data] of packing.parts) transaction.set(refs.part(index), { index, revision: revision + 1, data });
        transaction.set(refs.manifest, { revision: revision + 1, parts: packing.partCount, format: 1, updatedAt: new Date().toISOString() });
      } else transaction.set(refs.manifest, { revision: -1, parts: 0, format: 1, updatedAt: new Date().toISOString() });
      next = { revision: revision + 1, meta: written, db: collectionsOnly, json, placement: packing.placement, partCount: packing.partCount, packed: packing.ok };
      return output;
    });
    memory = next;
    return result;
  } catch (error) { throw databaseError(error); }
}

// work(db, info) receives a private copy of the data. For reads with
// options.since equal to the current revision it receives (null, { unchanged: true }).
export async function withDatabase(work, write = false, options = {}) {
  const mode = storageMode();
  if (mode === 'unconfigured') throw new CampusError('Configura Firebase para habilitar el sistema.', 503);
  if (mode === 'local') return local(work, write, options);
  return write ? firestoreWrite(work) : firestoreRead(work, options);
}

// Public registration reads only the invitation and the identities it needs,
// never the inventory, tickets or the full user directory.
export async function withRegistrationDatabase(token, account, work, write = false) {
  const { invitationId } = await import('./invitations.js');
  const id = invitationId(token);
  if (storageMode() !== 'firebase') return withDatabase(work, write);
  const firestore = await firebase(), refs = references(firestore);
  try {
    return await firestore.runTransaction(async transaction => {
      const meta = write ? await transaction.get(refs.meta) : null;
      const ref = firestore.collection('campus_invitations').doc(id);
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists) throw new CampusError('La invitación no está disponible. Pide una nueva a administración.', 410);
      const invite = { ...snapshot.data(), id };
      const creator = await transaction.get(firestore.collection('campus_users').doc(invite.createdBy));
      const db = emptyDatabase();
      db.invitations = [invite];
      if (creator.exists) db.users.push({ ...creator.data(), id: creator.id });
      if (account) {
        const user = await transaction.get(firestore.collection('campus_users').doc(account.uid));
        const sameEmail = await transaction.get(firestore.collection('campus_users').where('email', '==', account.email.toLowerCase()));
        for (const doc of [user, ...sameEmail.docs]) if (doc.exists && !db.users.some(u => u.id === doc.id)) db.users.push({ ...doc.data(), id: doc.id });
      }
      const existingUsers = new Set(db.users.map(u => u.id));
      const result = await work(db);
      if (write) {
        transaction.set(ref, invite);
        for (const user of db.users) if (!existingUsers.has(user.id)) transaction.create(firestore.collection('campus_users').doc(user.id), user);
        for (const event of db.events) transaction.create(firestore.collection('campus_events').doc(event.id), event);
        // Moving the revision makes every server instance reload the new account.
        const state = meta?.exists ? meta.data() : { version: 2, sequence: 0 };
        transaction.set(refs.meta, { ...state, revision: (state.revision || 0) + 1 });
      }
      return result;
    });
  } catch (error) { throw databaseError(error); }
}

// For tests: forget the in-memory state of this server instance (a cold start),
// and optionally use an in-memory Firestore double.
export function resetDatabaseCache() { memory = null; reloading = null; }
export function useFirestoreForTests(instance) { injectedFirestore = instance; resetDatabaseCache(); }
