import { createInvitation, cancelInvitation, listInvitations } from './invitations.js';
import { CampusError, mutateDatabase, visibleDatabase } from './domain.js';
import { storageMode, withDatabase } from './repository.js';

export const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
export function errorResponse(error) {
  if (!(error instanceof CampusError)) console.error('Campus API error:', error);
  return json({ error: error instanceof CampusError ? error.message : 'No se pudo completar la operación. Intenta de nuevo.', ...(error instanceof CampusError && error.code ? { code: error.code } : {}) }, error instanceof CampusError ? error.status : 500);
}
function checkOrigin(request) {
  const origin = request.headers.get('origin');
  if (origin) {
    let allowed = false;
    try {
      const originUrl = new URL(origin);
      const reqUrl = new URL(request.url);
      const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
      const proto = request.headers.get('x-forwarded-proto') || reqUrl.protocol.replace(':', '');
      const loopbacks = ['localhost', '127.0.0.1', '[::1]'];
      const isLoopback = loopbacks.includes(originUrl.hostname) && (loopbacks.includes(reqUrl.hostname) || (host && loopbacks.includes(host.split(':')[0])));
      const originPort = originUrl.port || (originUrl.protocol === 'https:' ? '443' : '80');
      const reqPort = reqUrl.port || (reqUrl.protocol === 'https:' ? '443' : '80');
      const hostPort = host?.includes(':') ? host.split(':')[1] : (proto === 'https' ? '443' : '80');

      if (originUrl.origin === reqUrl.origin) allowed = true;
      else if (host && (originUrl.origin === `${proto}://${host}` || originUrl.host === host)) allowed = true;
      else if (isLoopback && (originPort === reqPort || (host && originPort === hostPort))) allowed = true;
    } catch {
      allowed = false;
    }
    if (!allowed) throw new CampusError('Origen no permitido.', 403);
  }
  if (request.headers.get('sec-fetch-site') === 'cross-site') throw new CampusError('Origen no permitido.', 403);
}
export async function identity(request) {
  checkOrigin(request);
  const mode = storageMode();
  if (mode === 'local') {
    const hostname = new URL(request.url).hostname;
    if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname)) throw new CampusError('El modo local solo está disponible en este equipo.', 403);
    // Runtime preview has one server-selected identity; clients cannot switch roles.
    if (process.env.NODE_ENV === 'test' && process.env.CAMPUS_TEST_IDENTITIES === 'true') {
      const uid = request.headers.get('x-campus-local-user');
      if (!uid) throw new CampusError('Falta identidad de prueba.', 401);
      return uid;
    }
    if (request.headers.has('x-campus-local-user')) throw new CampusError('No se permite cambiar de identidad desde el cliente.', 403);
    return 'local-admin';
  }
  if (mode === 'unconfigured') throw new CampusError('Configura Firebase para iniciar sesión.', 503);
  const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!token) throw new CampusError('Inicia sesión para continuar.', 401);
  const { firebaseServices } = await import('./firebase-admin.js');
  try { return (await firebaseServices().auth.verifyIdToken(token, true)).uid; }
  catch { throw new CampusError('La sesión venció o no es válida. Inicia sesión de nuevo.', 401); }
}
export async function bodyOf(request) {
  checkOrigin(request);
  if (!request.headers.get('content-type')?.includes('application/json')) throw new CampusError('Se requiere JSON.', 415);
  const raw = await request.text();
  if (raw.length > 50000) throw new CampusError('La solicitud supera el tamaño permitido.', 413);
  try { const data = JSON.parse(raw); if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(); return data; }
  catch { throw new CampusError('El cuerpo debe ser un objeto JSON válido.', 400); }
}
export async function readResource(request, resource, id) {
  const uid = await identity(request);
  // ?since=<revision> answers with one small read when nothing changed.
  const since = new URL(request.url).searchParams.get('since');
  const options = resource === 'snapshot' && !id && /^\d{1,15}$/.test(since || '') ? { since: Number(since) } : {};
  return withDatabase((db, info) => {
    if (!db) return json({ unchanged: true, revision: info.revision });
    if (resource === 'invitations' && !id) return json({ data: listInvitations(db, uid) });
    const snapshot = visibleDatabase(db, uid, storageMode());
    if (resource === 'snapshot' && !id) return json(snapshot);
    if (!['areas', 'locations', 'responsibles', 'technicians', 'equipment', 'components', 'tickets', 'problems', 'users', 'events', 'notifications', 'services', 'settings'].includes(resource)) throw new CampusError('Recurso no encontrado.', 404);
    let data = snapshot[resource];
    if (id) { const row = data.find(r => r.id === id); if (!row) throw new CampusError('Registro no encontrado.', 404); return json({ data: row }); }
    const q = new URL(request.url).searchParams;
    for (const key of ['areaId', 'status', 'type']) if (q.has(key)) data = data.filter(r => r[key] === q.get(key));
    if (q.get('q')) data = data.filter(r => JSON.stringify(r).toLocaleLowerCase('es').includes(q.get('q').toLocaleLowerCase('es')));
    return json({ data, total: data.length });
  }, false, options);
}
export async function writeResource(request, resource, id) {
  const uid = await identity(request);
  const input = await bodyOf(request);
  if (resource === 'invitations') return withDatabase(db => json({ data: id ? cancelInvitation(db, uid, id, input) : createInvitation(db, uid, input) }, id ? 200 : 201), true);
  if (resource === 'users' && !id) {
    const { createAccess } = await import('./create-access.js');
    const data = await createAccess(uid, input, {
      withDatabase,
      getAuth: storageMode() === 'firebase' ? async () => (await import('./firebase-admin.js')).firebaseServices().auth : null,
    });
    const snapshot = await withDatabase(db => visibleDatabase(db, uid, storageMode()));
    return json({ data, snapshot }, 201);
  }
  if (resource === 'users' && id && ('uid' in input || 'email' in input)) throw new CampusError('La identidad y el correo no se cambian desde los permisos.');
  // The updated view travels with the answer, so the screen refreshes without another request.
  return withDatabase(db => {
    let data = mutateDatabase(db, uid, resource, id, input);
    const snapshot = visibleDatabase(db, uid, storageMode());
    if (resource === 'tickets' && data.knownError && !snapshot.tickets.some(ticket => ticket.id === data.id && ticket.knownError)) {
      const { knownError, ...publicTicket } = data;
      data = publicTicket;
    }
    return json({ data, snapshot }, id ? 200 : 201);
  }, true);
}
