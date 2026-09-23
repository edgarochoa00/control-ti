import { readResource, writeResource, errorResponse } from '../../../lib/campus/api.js';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request, { params }) { try { return await readResource(request, (await params).resource); } catch (e) { return errorResponse(e); } }
export async function POST(request, { params }) { try { return await writeResource(request, (await params).resource); } catch (e) { return errorResponse(e); } }
