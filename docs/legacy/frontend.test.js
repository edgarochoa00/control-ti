import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import { build } from 'esbuild';
import React from 'react';

const temporary = await mkdtemp(path.join(tmpdir(), 'campus-ti-ui-test-'));
process.env.CAMPUS_DATA_DIR = temporary;
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost:3000', pretendToBeVisual: true });
for (const key of ['window', 'document', 'HTMLElement', 'HTMLDialogElement', 'Node', 'MutationObserver', 'location', 'history']) globalThis[key] = dom.window[key];
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };

const { render, screen, within, waitFor, cleanup } = await import('@testing-library/react');
const { default: userEvent } = await import('@testing-library/user-event');
const collection = await import('../app/api/[resource]/route.js');
const individual = await import('../app/api/[resource]/[id]/route.js');
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, options = {}) => {
  const parsed = new URL(url, 'http://localhost:3000');
  const [, , resource, id] = parsed.pathname.split('/');
  const method = options.method || 'GET';
  return (id ? individual : collection)[method](new Request(parsed, options), { params: Promise.resolve({ resource, id }) });
};

const artifact = path.join(process.cwd(), 'tests', `.generated-campus-${process.pid}.mjs`);
const bundle = await build({ entryPoints: ['components/campus-app.js'], bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic', loader: { '.js': 'jsx' }, external: ['react', 'react-dom', 'react/jsx-runtime', 'lucide-react'] });
await writeFile(artifact, bundle.outputFiles[0].text);
const { default: CampusApp } = await import(pathToFileURL(artifact).href);
after(async () => { cleanup(); globalThis.fetch = originalFetch; dom.window.close(); await rm(temporary, { recursive: true, force: true }); await rm(artifact, { force: true }); });

test('Interfaz conectada a las rutas API: flujos de usuario', { timeout: 30000 }, async t => {
  const user = userEvent.setup({ document: dom.window.document });
  render(React.createElement(CampusApp));
  await screen.findByRole('heading', { name: 'Tu campus, en perspectiva.' });

  await t.test('muestra indicadores reales y permite abrir el inventario', async () => {
    assert.ok(screen.getByRole('button', { name: /Equipos registrados 20/ }));
    await user.click(screen.getByRole('link', { name: 'Inventario de equipos' }));
    assert.ok(screen.getByRole('heading', { name: 'Inventario de equipos' }));
    assert.ok(screen.getByText('1–8 de 20 registros'));
  });

  await t.test('la búsqueda mantiene el foco al escribir y combina filtros', async () => {
    const search = screen.getByRole('textbox', { name: 'Buscar en los registros' });
    await user.type(search, 'Epson');
    assert.equal(search.value, 'Epson');
    assert.equal(document.activeElement, search);
    assert.ok(screen.getByText('1–3 de 3 registros'));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filtrar por tipo' }), 'Impresora');
    assert.ok(screen.getByText('1–1 de 1 registros'));
    await user.click(screen.getByRole('button', { name: 'Limpiar filtros' }));
  });

  await t.test('registra un equipo desde el formulario y actualiza el inventario', async () => {
    await user.click(screen.getByRole('button', { name: 'Registrar equipo' }));
    const modal = within(screen.getByRole('dialog'));
    await user.type(modal.getByLabelText(/Nombre del equipo/), 'Impresora frontend prueba');
    await user.type(modal.getByLabelText(/Número de inventario/), 'UI-001');
    await user.selectOptions(modal.getByLabelText(/Tipo de equipo/), 'Impresora');
    await user.type(modal.getByLabelText(/^Marca/), 'Epson');
    await user.type(modal.getByLabelText(/^Modelo/), 'Prueba UI');
    await user.selectOptions(modal.getByLabelText(/^Departamento/), 'd2');
    await user.type(modal.getByLabelText(/Ubicación/), 'Oficina de prueba');
    await user.click(modal.getByRole('button', { name: 'Guardar registro' }));
    await waitFor(() => assert.ok(!screen.queryByRole('dialog'), 'El diálogo debe cerrarse al guardar'));
    await screen.findByRole('button', { name: /^Impresora frontend prueba.*UI-001/ });
    assert.ok(screen.getByText('1–8 de 21 registros'));
  });

  await t.test('consulta el detalle y guarda una edición', async () => {
    await user.click(screen.getByRole('button', { name: /^Impresora frontend prueba.*UI-001/ }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Editar registro' }));
    const editor = within(screen.getByRole('dialog'));
    await user.selectOptions(editor.getByLabelText(/^Estado/), 'Disponible');
    await user.click(editor.getByRole('button', { name: 'Guardar registro' }));
    await waitFor(() => assert.ok(!screen.queryByRole('dialog'), 'El diálogo debe cerrarse al guardar'));
    await user.click(screen.getByRole('button', { name: /^Impresora frontend prueba.*UI-001/ }));
    const details = within(screen.getByRole('dialog'));
    assert.ok(details.getAllByText('Disponible').length > 0);
    assert.ok(details.getByText('Registro actualizado'));
    await user.click(details.getByRole('button', { name: 'Cerrar ventana' }));
  });

  await t.test('muestra errores del backend sin descartar el formulario', async () => {
    await user.click(screen.getByRole('link', { name: /Incidencias y tickets/ }));
    await user.click(screen.getByRole('button', { name: /^TK-001/ }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Editar registro' }));
    const modal = within(screen.getByRole('dialog'));
    await user.selectOptions(modal.getByLabelText(/^Estado/), 'Resuelto');
    await user.click(modal.getByRole('button', { name: 'Guardar registro' }));
    assert.match((await modal.findByRole('alert')).textContent, /Registra una solución/);
    await user.type(modal.getByLabelText(/Acciones realizadas/), 'Se reemplazaron los rodillos y se probó la impresión.');
    await user.click(modal.getByRole('button', { name: 'Guardar registro' }));
    await waitFor(() => assert.ok(!screen.queryByRole('dialog'), 'El diálogo debe cerrarse al guardar'));
  });

  await t.test('abre búsqueda global y relaciones de equipo', async () => {
    const search = screen.getByRole('textbox', { name: 'Buscar en todo el sistema' });
    await user.type(search, 'UI-001');
    await user.click(screen.getByRole('button', { name: /^Impresora frontend prueba.*Inventario de equipos/ }));
    assert.ok(within(screen.getByRole('dialog')).getByRole('heading', { name: 'Información relacionada' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cerrar ventana' }));
  });

  await t.test('consulta reportes por departamento y refleja conteos filtrados', async () => {
    await user.click(screen.getByRole('link', { name: 'Informes y reportes' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filtrar por departamento' }), 'd2');
    assert.ok(screen.getByText('1–3 de 3 registros'));
    await user.click(screen.getByRole('link', { name: 'Bitácora' }));
    assert.ok(screen.getByRole('heading', { name: 'Bitácora de actividad' }));
    assert.ok(screen.getAllByText('Impresora frontend prueba').length >= 1);
    await user.click(screen.getByRole('link', { name: 'Mapa del campus' }));
    assert.ok(screen.getByRole('img', { name: /Plano del Tecnológico/ }));
  });
});
