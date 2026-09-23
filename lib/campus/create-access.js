import { randomUUID } from 'node:crypto';
import { CampusError, actorFor, mutateDatabase } from './domain.js';

// Authentication calls stay outside Firestore transactions, which may be retried.
export async function createAccess(actorId, input, { withDatabase, getAuth }) {
  const { password, ...profile } = input;
  const candidateId = randomUUID();
  await withDatabase(db => {
    if (actorFor(db, actorId).role !== 'admin') throw new CampusError('Solo administración puede gestionar accesos.', 403);
    if ('uid' in profile) throw new CampusError('La identidad de la cuenta la asigna el servidor.');
    if (typeof profile.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email.trim())) throw new CampusError('Escribe un correo válido.');
    profile.email = profile.email.trim().toLowerCase();
    if (db.users.some(u => u.email?.toLowerCase() === profile.email)) throw new CampusError('Esta cuenta ya tiene acceso.', 409);
    mutateDatabase(structuredClone(db), actorId, 'users', null, { ...profile, uid: candidateId });
  });
  let accountId = `local-${candidateId}`;
  if (getAuth) {
    const auth = await getAuth();
    try {
      let account;
      try { account = await auth.getUserByEmail(profile.email); }
      catch (error) { if (error.code !== 'auth/user-not-found') throw error; }
      if (!account) {
        if (typeof password !== 'string' || password.length < 12 || password.length > 128) throw new CampusError('Para crear la cuenta, escribe una contraseña inicial de 12 a 128 caracteres.');
        try { account = await auth.createUser({ uid: candidateId, email: profile.email, displayName: profile.name.trim(), password }); }
        catch (error) {
          if (error.code !== 'auth/email-already-exists') throw error;
          account = await auth.getUserByEmail(profile.email);
        }
      }
      if (account.disabled) throw new CampusError('Esta cuenta está deshabilitada. No se puede vincular su acceso.', 409);
      accountId = account.uid;
    } catch (error) {
      if (error instanceof CampusError) throw error;
      if (error.code === 'auth/invalid-email') throw new CampusError('Escribe un correo válido.');
      if (['auth/invalid-password', 'auth/password-does-not-meet-requirements'].includes(error.code)) throw new CampusError('La contraseña no cumple los requisitos de seguridad de la cuenta.');
      // Do not log provider errors: they may include credential-bearing request data.
      throw new CampusError('No se pudo preparar la cuenta de acceso. Intenta de nuevo.', 503);
    }
  }
  // Recheck authorization and uniqueness at commit time. An orphan Auth account
  // has no application access; retry can link it without resetting its password.
  return withDatabase(db => mutateDatabase(db, actorId, 'users', null, { ...profile, uid: accountId }), true);
}
