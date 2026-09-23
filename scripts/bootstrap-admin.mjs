import nextEnv from '@next/env';
nextEnv.loadEnvConfig(process.cwd());
const email = process.argv[2];
if (!email) throw new Error('Uso: npm run admin:bootstrap -- usuario@dominio.com');
const { firebaseServices } = await import('../lib/campus/firebase-admin.js');
const { defaults } = await import('../lib/campus/catalog.js');
const { auth, db } = firebaseServices();
const user = await auth.getUserByEmail(email);
if (user.disabled) throw new Error('La cuenta está deshabilitada.');
await db.runTransaction(async transaction => {
  const meta = db.collection('campus_meta').doc('state');
  const state = await transaction.get(meta);
  const users = await transaction.get(db.collection('campus_users'));
  if (users.docs.some(doc => doc.data().role === 'admin' && doc.data().active)) throw new Error('Ya existe un administrador. Gestiona los accesos desde la aplicación.');
  const now = new Date().toISOString();
  transaction.set(db.collection('campus_users').doc(user.uid), { id: user.uid, name: user.displayName || 'Administración', email: user.email, role: 'admin', active: true, scope: 'all', areaIds: [], permissions: defaults.admin, createdAt: now, updatedAt: now });
  transaction.set(meta, { ...(state.exists ? state.data() : { version: 2, sequence: 0 }), revision: (state.data()?.revision || 0) + 1 });
});
console.log('Administrador inicial configurado. No se importaron equipos ni datos de referencia.');
