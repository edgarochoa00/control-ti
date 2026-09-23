import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const temporary = await mkdtemp(path.join(tmpdir(), 'campus-ti-test-'));
process.env.CAMPUS_DATA_DIR = temporary;
const collection = await import('../app/api/[resource]/route.js');
const individual = await import('../app/api/[resource]/[id]/route.js');
after(() => rm(temporary, { recursive: true, force: true }));

async function api(method, resource, body, id, headers = {}) {
  const url = `http://localhost:3000/api/${resource}${id ? `/${id}` : ''}`;
  const request = new Request(url, { method, headers: { 'Content-Type': 'application/json', ...headers }, ...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) });
  const response = await (id ? individual : collection)[method](request, { params: Promise.resolve({ resource, id }) });
  return { status: response.status, body: await response.json() };
}

const validEquipment = { name: 'Impresora de prueba', inventory: 'TEST-001', type: 'Impresora', status: 'Disponible', brand: 'HP', model: 'Test', serial: 'TEST-SERIAL-001', departmentId: 'd1', location: 'Laboratorio', purchaseDate: '2026-01-10', warrantyUntil: '2027-01-10', cost: 4500 };

test('API completa: persistencia, relaciones, validaciones y bitácora', async t => {
  let equipment;
  let ticket;
  await t.test('inicializa datos de demostración y rechaza recursos desconocidos', async () => {
    const initial = await api('GET', 'snapshot');
    assert.equal(initial.status, 200);
    assert.equal(initial.body.meta.demo, true);
    assert.equal(initial.body.equipment.length, 20);
    assert.equal((await api('GET', 'invalid')).status, 404);
    assert.equal((await api('GET', 'constructor')).status, 404);
  });
  await t.test('crea un equipo y persiste en el adaptador local', async () => {
    const response = await api('POST', 'equipment', validEquipment);
    assert.equal(response.status, 201);
    equipment = response.body.data;
    assert.ok(equipment.id);
    assert.match(equipment.code, /^EQ-/);
    const persisted = JSON.parse(await readFile(path.join(temporary, 'campus.json'), 'utf8'));
    assert.equal(persisted.equipment.find(e => e.id === equipment.id).cost, 4500);
  });
  await t.test('valida campos, identificadores únicos, fechas, costos y referencias', async () => {
    assert.equal((await api('POST', 'equipment', { ...validEquipment, inventory: '' })).status, 422);
    assert.equal((await api('POST', 'equipment', validEquipment)).status, 422);
    assert.equal((await api('POST', 'equipment', { ...validEquipment, inventory: 'OTHER', cost: -1 })).status, 422);
    assert.equal((await api('POST', 'equipment', { ...validEquipment, purchaseDate: '2026-02-31' })).status, 422);
    assert.equal((await api('POST', 'equipment', { ...validEquipment, warrantyUntil: '2025-01-10' })).status, 422);
    assert.equal((await api('POST', 'equipment', { ...validEquipment, departmentId: 'missing' })).status, 422);
    assert.equal((await api('POST', 'equipment', { ...validEquipment, status: 'Inventado' })).status, 422);
    assert.equal((await api('POST', 'equipment', '{broken')).status, 400);
  });
  await t.test('rechaza escrituras con un origen externo', async () => {
    const response = await api('POST', 'equipment', validEquipment, undefined, { Origin: 'https://externo.example' });
    assert.equal(response.status, 403);
    assert.equal((await api('DELETE', 'equipment', undefined, equipment.id, { Origin: 'https://externo.example' })).status, 403);
  });
  await t.test('edita sin perder los demás campos y conserva antes/después en bitácora', async () => {
    const response = await api('PATCH', 'equipment', { status: 'En uso', responsible: 'Soporte de prueba' }, equipment.id);
    assert.equal(response.status, 200);
    assert.equal(response.body.data.name, validEquipment.name);
    const history = (await api('GET', 'activity')).body.data;
    const entry = history.find(a => a.recordId === equipment.id && a.action === 'Registro actualizado');
    assert.ok(entry.changes.some(c => c.field === 'Estado' && c.before === 'Disponible' && c.after === 'En uso'));
    assert.equal((await api('PATCH', 'activity', { action: 'Alterar' }, history[0].id)).status, 404);
  });
  await t.test('crea ticket relacionado y protege las relaciones al eliminar', async () => {
    const response = await api('POST', 'tickets', { title: 'No imprime', departmentId: 'd1', equipmentId: equipment.id, requester: 'Prueba', priority: 'Alta', status: 'Abierto', description: 'Revisar la conexión' });
    assert.equal(response.status, 201);
    ticket = response.body.data;
    assert.equal((await api('DELETE', 'equipment', undefined, equipment.id)).status, 409);
    assert.equal((await api('DELETE', 'departments', undefined, 'd1')).status, 409);
    assert.equal((await api('POST', 'tickets', { ...ticket, departmentId: 'd2' })).status, 422);
  });
  await t.test('exige solución, registra el cierre y permite reapertura', async () => {
    assert.equal((await api('PATCH', 'tickets', { status: 'Resuelto' }, ticket.id)).status, 422);
    const closed = await api('PATCH', 'tickets', { status: 'Resuelto', resolution: 'Conexión restaurada y probada' }, ticket.id);
    assert.equal(closed.status, 200);
    assert.ok(closed.body.data.closedAt);
    const reopened = await api('PATCH', 'tickets', { status: 'Abierto' }, ticket.id);
    assert.equal(reopened.body.data.closedAt, null);
  });
  await t.test('valida aprobaciones y resolución de problemas', async () => {
    assert.equal((await api('PATCH', 'requests', { status: 'Aprobado' }, 'r1')).status, 422);
    assert.equal((await api('PATCH', 'requests', { status: 'Aprobado', approver: 'Jefatura' }, 'r1')).status, 200);
    assert.equal((await api('PATCH', 'changes', { status: 'Implementado', approver: 'Jefatura' }, 'ch1')).status, 422);
    assert.equal((await api('PATCH', 'changes', { status: 'Implementado', approver: 'Jefatura', result: 'Firmware actualizado' }, 'ch1')).status, 200);
    assert.equal((await api('PATCH', 'problems', { status: 'Resuelto' }, 'p1')).status, 422);
    assert.equal((await api('PATCH', 'problems', { ticketIds: ['missing'] }, 'p1')).status, 422);
    assert.equal((await api('PATCH', 'problems', { status: 'Resuelto', rootCause: 'Saturación del canal', solution: 'Redistribuir los canales' }, 'p1')).status, 200);
  });
  await t.test('escrituras simultáneas no pierden registros ni duplican folios', async () => {
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => api('POST', 'departments', { name: `Departamento de prueba ${i}`, building: `TEST-${i}` })));
    assert.ok(results.every(r => r.status === 201));
    assert.equal(new Set(results.map(r => r.body.data.code)).size, 8);
    const persisted = (await api('GET', 'departments')).body.data;
    assert.equal(persisted.filter(d => d.building.startsWith('TEST-')).length, 8);
  });
  await t.test('consulta con filtros y obtiene registros por id', async () => {
    const response = await collection.GET(new Request('http://localhost:3000/api/equipment?departmentId=d1&type=Impresora&q=prueba'), { params: Promise.resolve({ resource: 'equipment' }) });
    const body = await response.json();
    assert.equal(body.total, 1);
    assert.equal(body.data[0].id, equipment.id);
    assert.equal((await api('GET', 'equipment', undefined, equipment.id)).body.data.inventory, validEquipment.inventory);
    assert.equal((await api('GET', 'equipment', undefined, 'missing')).status, 404);
  });
  await t.test('elimina registros sin referencias y conserva la evidencia en bitácora', async () => {
    assert.equal((await api('DELETE', 'tickets', undefined, ticket.id)).status, 200);
    assert.equal((await api('DELETE', 'equipment', undefined, equipment.id)).status, 200);
    assert.equal((await api('GET', 'equipment', undefined, equipment.id)).status, 404);
    const activities = (await api('GET', 'activity')).body.data;
    assert.ok(activities.some(a => a.recordId === equipment.id && a.action === 'Registro eliminado'));
  });
});
