import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { CampusError, actorFor } from './domain.js';

export const invitationId = token => {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new CampusError('Esta invitación no es válida.', 404);
  return createHash('sha256').update(token).digest('hex');
};
const admin = (db, uid) => {
  const actor = actorFor(db, uid);
  if (actor.role !== 'admin') throw new CampusError('Solo administración puede gestionar invitaciones.', 403);
  return actor;
};
const fields = (input, allowed) => {
  if (Object.keys(input).some(key => !allowed.includes(key))) throw new CampusError('La solicitud contiene campos no permitidos.');
};
export function listInvitations(db, uid, now = Date.now()) {
  admin(db, uid);
  return (db.invitations || []).map(({ id, email, createdAt, expiresAt, status, usedAt }) => ({ id, email, createdAt, expiresAt, status: status === 'pending' && Date.parse(expiresAt) <= now ? 'expired' : status, usedAt })).sort((a,b) => b.createdAt.localeCompare(a.createdAt));
}
export function createInvitation(db, uid, input, now = Date.now()) {
  const actor = admin(db, uid);
  fields(input, ['email']);
  if (input.email !== undefined && typeof input.email !== 'string') throw new CampusError('Escribe un correo válido.');
  const email = (input.email || '').trim().toLowerCase();
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) throw new CampusError('Escribe un correo válido.');
  const token = randomBytes(32).toString('hex');
  const invite = { id: invitationId(token), email, createdBy: uid, createdAt: new Date(now).toISOString(), expiresAt: new Date(now + 24 * 60 * 60 * 1000).toISOString(), status: 'pending' };
  (db.invitations ??= []).push(invite);
  db.events.push({ id: randomUUID(), resource: 'invitations', recordId: invite.id, label: 'Invitación creada', detail: email || 'Solicitante sin correo preasignado', actorId: uid, actorName: actor.name, createdAt: invite.createdAt });
  return { token, expiresAt: invite.expiresAt };
}
export function cancelInvitation(db, uid, id, input, now = Date.now()) {
  const actor = admin(db, uid);
  fields(input, ['action']);
  if (input.action !== 'cancel') throw new CampusError('Acción no válida.');
  const invite = (db.invitations || []).find(row => row.id === id);
  if (!invite) throw new CampusError('Invitación no encontrada.', 404);
  if (invite.status !== 'pending') throw new CampusError('Esta invitación ya no está pendiente.', 409);
  invite.status = 'cancelled';
  db.events.push({ id: randomUUID(), resource: 'invitations', recordId: id, label: 'Invitación cancelada', detail: '', actorId: uid, actorName: actor.name, createdAt: new Date(now).toISOString() });
  return { status: invite.status };
}
function available(db, token, now) {
  const id = invitationId(token);
  const invite = (db.invitations || []).find(row => row.id === id);
  if (!invite || invite.status !== 'pending' || Date.parse(invite.expiresAt) <= now || !db.users.some(u => u.id === invite.createdBy && u.active && u.role === 'admin')) throw new CampusError('La invitación venció, fue cancelada o ya se utilizó. Pide una nueva a administración.', 410);
  return invite;
}
export function inspectInvitation(db, token, now = Date.now()) {
  const invite = available(db, token, now);
  return { expiresAt: invite.expiresAt, emailRestricted: Boolean(invite.email) };
}
export function redeemInvitation(db, token, identity, name, now = Date.now()) {
  const invite = available(db, token, now);
  if (!identity.uid || !identity.email || !identity.emailVerified || identity.disabled) throw new CampusError('Verifica tu correo antes de activar el acceso.', 403);
  const email = identity.email.toLowerCase();
  if (invite.email && invite.email !== email) throw new CampusError('Esta invitación corresponde a otro correo. Usa la cuenta que indicó administración.', 403);
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 150) throw new CampusError('Escribe tu nombre completo (máximo 150 caracteres).');
  if (db.users.some(u => u.id === identity.uid || u.email?.toLowerCase() === email)) throw new CampusError('Esta cuenta ya tiene un acceso registrado. Inicia sesión o consulta a administración.', 409);
  const timestamp = new Date(now).toISOString();
  const user = { id: identity.uid, name: name.trim(), email, role: 'requester', active: true, scope: 'all', areaIds: [], permissions: ['tickets.create'], createdAt: timestamp, updatedAt: timestamp };
  db.users.push(user);
  invite.status = 'used'; invite.usedAt = timestamp; invite.usedBy = user.id;
  db.events.push({ id: randomUUID(), resource: 'users', recordId: user.id, label: 'Solicitante registrado por invitación', detail: 'Correo verificado. Permiso para reportar fallas.', actorId: user.id, actorName: user.name, createdAt: timestamp });
  return { registered: true };
}
