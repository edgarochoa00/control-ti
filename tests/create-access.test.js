import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAccess } from '../lib/campus/create-access.js';
import { emptyDatabase } from '../lib/campus/domain.js';
const input = { name: 'Persona', email: 'persona@example.com', password: 'Inicial-segura-2026', role: 'requester', active: true, scope: 'all', areaIds: [], permissions: ['tickets.create'] };
function setup() {
  const db = emptyDatabase(true), accounts = new Map(), calls = [];
  const auth = {
    async getUserByEmail(email) { if (!accounts.has(email)) throw Object.assign(new Error(), { code: 'auth/user-not-found' }); return accounts.get(email); },
    async createUser(data) { calls.push(data); const account = { uid: data.uid }; accounts.set(data.email, account); return account; },
  };
  const deps = { withDatabase: async work => work(db), getAuth: async () => auth };
  return { db, accounts, calls, deps };
}
test('alta crea credenciales y permisos sin guardar ni devolver contraseña', async () => {
  const s = setup();
  const result = await createAccess('local-admin', input, s.deps);
  assert.equal(s.calls.length, 1); assert.equal(s.calls[0].password, input.password);
  assert.equal(result.id, s.calls[0].uid); assert.equal(result.role, 'requester');
  assert.ok(!JSON.stringify(s.db).includes(input.password)); assert.ok(!('password' in result));
});
test('rechaza no administradores y datos inválidos antes de tocar Authentication', async () => {
  for (const [actor, changes] of [['local-requester', {}], ['local-admin', {role: 'invalid'}], ['local-admin', {uid: 'chosen'}], ['local-admin', {email: 'invalid'}]]) {
    const s = setup(); s.deps.getAuth = async () => { assert.fail('No debe acceder a Authentication'); };
    await assert.rejects(createAccess(actor, {...input, ...changes}, s.deps));
  }
});
test('requiere contraseña segura solo para cuentas nuevas y no cambia cuentas existentes', async () => {
  const s = setup();
  await assert.rejects(createAccess('local-admin', {...input, password: 'short'}, s.deps), /12 a 128/);
  assert.equal(s.calls.length, 0);
  s.accounts.set(input.email, {uid: 'existing'});
  const result = await createAccess('local-admin', {...input, password: ''}, s.deps);
  assert.equal(result.id, 'existing'); assert.equal(s.calls.length, 0);
  await assert.rejects(createAccess('local-admin', input, s.deps), /ya tiene acceso/);
});
test('fallo de permisos permite reintentar sin duplicar ni cambiar contraseña', async () => {
  const s = setup(); const original = s.deps.withDatabase;
  s.deps.withDatabase = async (work, write) => { if (write) throw new Error('fallo de almacenamiento'); return original(work); };
  await assert.rejects(createAccess('local-admin', input, s.deps), /almacenamiento/);
  assert.equal(s.db.users.length, 3);
  s.deps.withDatabase = original;
  await createAccess('local-admin', input, s.deps);
  assert.equal(s.calls.length, 1); assert.equal(s.db.users.length, 4);
});
test('revalida al guardar si el administrador pierde acceso durante el alta', async () => {
  const s = setup(); const original = s.deps.withDatabase;
  s.deps.withDatabase = async (work, write) => { if (write) s.db.users[0].active = false; return original(work); };
  await assert.rejects(createAccess('local-admin', input, s.deps), /acceso activo/);
  assert.equal(s.db.users.length, 3);
});
