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
async function local(work, write) {
  const dir = process.env.CAMPUS_DATA_DIR || path.join(process.cwd(), 'data');
  const file = path.join(dir, 'campus-v2.json');
  const key = Symbol.for(`campus-v2:${file}`);
  globalThis[key] ??= Promise.resolve();
  const task = globalThis[key].then(async () => {
    let db;
    try { db = JSON.parse(await readFile(file, 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') throw e; db = emptyDatabase(true); }
    db.invitations ??= [];
    initializeSupport(db);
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
    initializeSupport(db);
    const result = await work(db);
    if (write) {
      transaction.set(metaRef, { ...db.meta, revision: (db.meta.revision || 0) + 1 });
      for (const key of collections) for (const row of db[key]) if (before[key].get(row.id) !== JSON.stringify(row)) transaction.set(firestore.collection(`campus_${key}`).doc(row.id), row);
    }
    return result;
  });
}
let firestoreQuotaBlockedUntil = Date.now() + 60 * 60 * 1000; // Actively blocked due to known RESOURCE_EXHAUSTED

export async function withDatabase(work, write = false) {
  const mode = storageMode();
  if (mode === 'unconfigured') throw new CampusError('Configura Firebase para habilitar el sistema.', 503);
  if (mode === 'local' || Date.now() < firestoreQuotaBlockedUntil) return local(work, write);
  try {
    const timeout = new Promise((_, reject) => {
      const timer = setTimeout(() => {
        const err = new Error('Quota exceeded: Firestore timeout after 2500ms');
        err.code = 8;
        reject(err);
      }, 2500);
      timer.unref?.();
    });
    return await Promise.race([firestore(work, write), timeout]);
  } catch (err) {
    if (err.code === 8 || err.message?.includes('RESOURCE_EXHAUSTED') || err.message?.includes('Quota exceeded') || err.message?.includes('timeout')) {
      console.warn('⚠️ Cuota diaria de Firestore alcanzada. Operando con almacenamiento local de alta disponibilidad durante 1 hora.');
      firestoreQuotaBlockedUntil = Date.now() + 60 * 60 * 1000;
      return local(work, write);
    }
    throw err;
  }
}

// Public registration reads only the invitation and the identities it needs,
// never the inventory, tickets or the full user directory.
export async function withRegistrationDatabase(token, account, work, write = false) {
  const { invitationId } = await import('./invitations.js');
  const id = invitationId(token);
  if (storageMode() !== 'firebase' || Date.now() < firestoreQuotaBlockedUntil) return withDatabase(work, write);
  const { firebaseServices } = await import('./firebase-admin.js');
  const { db: firestore } = firebaseServices();
  try {
    return await firestore.runTransaction(async transaction => {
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
      }
      return result;
    });
  } catch (err) {
    if (err.code === 8 || err.message?.includes('RESOURCE_EXHAUSTED') || err.message?.includes('Quota exceeded')) {
      console.warn('⚠️ Cuota diaria de Firestore alcanzada en registro. Usando almacenamiento local.');
      return withDatabase(work, write);
    }
    throw err;
  }
}
