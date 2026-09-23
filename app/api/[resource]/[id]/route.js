import { readResource, writeResource, errorResponse, json, identity } from '../../../../lib/campus/api.js';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request, { params }) { try { const {resource, id} = await params; return await readResource(request, resource, id); } catch (e) { return errorResponse(e); } }
export async function PATCH(request, { params }) { try { const {resource, id} = await params; return await writeResource(request, resource, id); } catch (e) { return errorResponse(e); } }
export async function DELETE(request) { try { await identity(request); return json({ error: 'Los registros se conservan para mantener el historial. Puedes dar de baja un equipo o cancelar una solicitud.' }, 405); } catch (e) { return errorResponse(e); } }
