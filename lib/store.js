import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createSeed } from './seed.js';
import { modules, validateRecord } from './schema.js';

// Local development adapter. Replace this boundary with Firebase later.
const directory = process.env.CAMPUS_DATA_DIR || path.join(process.cwd(), 'data');
const file = path.join(directory, 'campus.json');
const lockKey = Symbol.for(`campus-store:${file}`);
globalThis[lockKey] ??= Promise.resolve();

export class StoreError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

async function save(db) {
  await mkdir(directory, { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  await writeFile(temp, JSON.stringify(db, null, 2), 'utf8');
  await rename(temp, file);
}

async function read() {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const db = createSeed();
    await save(db);
    return db;
  }
}

function exclusive(work) {
  const next = globalThis[lockKey].then(work, work);
  globalThis[lockKey] = next.catch(() => {});
  return next;
}

export function snapshot() { return exclusive(read); }

export function mutate(resource, id, input, operation) {
  return exclusive(async () => {
    if (!Object.hasOwn(modules, resource)) throw new StoreError('Recurso no encontrado.', 404);
    const db = await read();
    const collection = db[resource];
    const index = id ? collection.findIndex(row => row.id === id) : -1;
    if (id && index === -1) throw new StoreError('Registro no encontrado.', 404);
    const previous = index >= 0 ? collection[index] : null;
    let record;
    if (operation === 'delete') {
      const linked = Object.entries(modules).some(([name]) => db[name].some(row =>
        (resource === 'equipment' && row.equipmentId === id) ||
        (resource === 'departments' && row.departmentId === id) ||
        (resource === 'tickets' && row.ticketIds?.includes(id))));
      if (linked) throw new StoreError('Este registro tiene información relacionada. Retira las relaciones antes de eliminarlo.', 409);
      record = previous;
      collection.splice(index, 1);
    } else {
      let fields;
      try { fields = validateRecord(resource, previous ? { ...previous, ...input } : input, db, id); }
      catch (error) { throw new StoreError(error.message, 422); }
      const timestamp = new Date().toISOString();
      const nextCode = Math.max(0, ...collection.map(r => Number(r.code.split('-')[1]) || 0), ...db.activity.filter(a => a.resource === resource).map(a => Number(a.code?.split('-')[1]) || 0)) + 1;
      record = { ...fields, id: id || randomUUID(), code: previous?.code || `${modules[resource].prefix}-${String(nextCode).padStart(3, '0')}`, createdAt: previous?.createdAt || timestamp, updatedAt: timestamp };
      if (resource === 'tickets') record.closedAt = ['Resuelto', 'Cerrado'].includes(record.status) ? previous?.closedAt || timestamp : null;
      if (previous) collection[index] = record;
      else collection.unshift(record);
    }
    const changes = operation === 'update' ? modules[resource].fields.filter(([key]) => JSON.stringify(previous[key]) !== JSON.stringify(record[key])).map(([key, label]) => ({ field: label, before: previous[key] ?? '', after: record[key] ?? '' })) : [];
    db.activity.unshift({ id: randomUUID(), resource, recordId: record.id, code: record.code, action: operation === 'create' ? 'Registro creado' : operation === 'delete' ? 'Registro eliminado' : 'Registro actualizado', label: record.name || record.title, actor: 'Sesión local', createdAt: new Date().toISOString(), changes });
    await save(db);
    return record;
  });
}
