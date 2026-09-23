import { StoreError } from './store.js';

export async function parseBody(request) {
  if (request.headers.get('origin') && request.headers.get('origin') !== new URL(request.url).origin) throw new StoreError('Origen no permitido.', 403);
  const body = await request.text();
  if (body.length > 100000) throw new StoreError('Solicitud demasiado grande.', 413);
  try {
    const value = JSON.parse(body);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch { throw new StoreError('El cuerpo debe ser un objeto JSON válido.'); }
}

export function errorResponse(error) {
  if (!(error instanceof StoreError)) console.error(error);
  return Response.json({ error: error instanceof StoreError ? error.message : 'No se pudo completar la operación.' }, { status: error.status || 500 });
}
