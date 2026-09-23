import { bodyOf, json, errorResponse } from '../../../lib/campus/api.js';
import { CampusError } from '../../../lib/campus/domain.js';
import { withRegistrationDatabase, storageMode } from '../../../lib/campus/repository.js';
import { invitationId, inspectInvitation, redeemInvitation } from '../../../lib/campus/invitations.js';
export const runtime = 'nodejs';
export async function POST(request) {
  try {
    const input = await bodyOf(request);
    if (Object.keys(input).some(k => !['action', 'token', 'name'].includes(k))) throw new CampusError('La solicitud contiene campos no permitidos.');
    invitationId(input.token);
    if (input.action === 'inspect') return await withRegistrationDatabase(input.token, null, db => json(inspectInvitation(db, input.token)));
    if (input.action !== 'redeem') throw new CampusError('Acción no válida.');
    if (storageMode() !== 'firebase') throw new CampusError('El registro requiere el servicio de cuentas. La vista local solo permite probar invitaciones.', 503);
    const bearer = request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
    if (!bearer) throw new CampusError('Inicia sesión con tu cuenta para completar el registro.', 401);
    const { firebaseServices } = await import('../../../lib/campus/firebase-admin.js');
    let account;
    try {
      const { auth } = firebaseServices();
      const decoded = await auth.verifyIdToken(bearer, true);
      account = await auth.getUser(decoded.uid);
    } catch { throw new CampusError('La sesión no es válida. Inicia sesión de nuevo.', 401); }
    if (!account.email) throw new CampusError('La cuenta necesita un correo verificado.', 403);
    return await withRegistrationDatabase(input.token, account, db => json(redeemInvitation(db, input.token, account, input.name)), true);
  } catch (error) { return errorResponse(error); }
}
