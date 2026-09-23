import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { collections } from './catalog.js';
import { CampusError, emptyDatabase } from './domain.js';

export function storageMode() {
  if (process.env.FIREBASE_PROJECT_ID) return 'firebase';
  if (process.env.CAMPUS_LOCAL_MODE === 'true' && process.env.NODE_ENV !== 'production') return 'local';
  return 'unconfigured';
}
async function local(work, write) {
  const dir = process.env.CAMPUS_DATA_DIR || path.join(process.cwd(), 'data');
  const file = path.join(dir, 'campus-v2.json');
  const key = Symbol.for(`campus-v2:${file}`);
  globalThis[key] ??= Promise.resolve();
  const task = globalThis[key].then(async () => {
    let db;
    try { db = JSON.parse(await readFile(file, 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') throw e; db = emptyDatabase(true); }
    const result = await work(db);
    if (write) { await mkdir(dir, { recursive: true }); const temp = `${file}.${randomUUID()}.tmp`; await writeFile(temp, JSON.stringify(db, null, 2)); await rename(temp, file); }
    return result;
  });
  globalThis[key] = task.catch(() => {});
  return task;
}
async function firestore(work, write) {
  const { firebaseServices } = await import('./firebase-admin.js');
  const { db: firestore } = firebaseServices();
  // A version document serializes cross-collection invariants (inventory IDs and assignments).
  // Each record has its own Firestore document. No reference data is seeded.
  return firestore.runTransaction(async transaction => {
    const metaRef = firestore.collection('campus_meta').doc('state');
    const meta = await transaction.get(metaRef);
    const db = emptyDatabase();
    db.meta = meta.exists ? meta.data() : db.meta;
    const snapshots = await Promise.all(collections.map(key => transaction.get(firestore.collection(`campus_${key}`))));
    snapshots.forEach((snapshot, i) => { db[collections[i]] = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id })); });
    const before = Object.fromEntries(collections.map(key => [key, new Map(db[key].map(row => [row.id, JSON.stringify(row)]))]));
    const result = await work(db);
    if (write) {
      transaction.set(metaRef, { ...db.meta, revision: (db.meta.revision || 0) + 1 });
      for (const key of collections) for (const row of db[key]) if (before[key].get(row.id) !== JSON.stringify(row)) transaction.set(firestore.collection(`campus_${key}`).doc(row.id), row);
    }
    return result;
  });
}
export async function withDatabase(work, write = false) {
  const mode = storageMode();
  if (mode === 'unconfigured') throw new CampusError('Configura Firebase para habilitar el sistema.', 503);
  return mode === 'local' ? local(work, write) : firestore(work, write);
}
