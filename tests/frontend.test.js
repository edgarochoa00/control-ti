import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import { build } from 'esbuild';
import React from 'react';
const temporary=await mkdtemp(path.join(tmpdir(),'campus-design-test-'));
process.env.CAMPUS_DATA_DIR=temporary;process.env.CAMPUS_LOCAL_MODE='true';delete process.env.FIREBASE_PROJECT_ID;
const dom=new JSDOM('<!doctype html><html><body></body></html>',{url:'http://localhost:3000',pretendToBeVisual:true});
for(const key of ['window','document','Element','HTMLElement','HTMLInputElement','HTMLSelectElement','Node','NodeFilter','MutationObserver','CustomEvent','Event','MouseEvent','KeyboardEvent','getComputedStyle','requestAnimationFrame','cancelAnimationFrame','location','history'])globalThis[key]=dom.window[key];
Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
globalThis.ResizeObserver=class{observe(){}unobserve(){}disconnect(){}};
dom.window.HTMLElement.prototype.hasPointerCapture=()=>false;dom.window.HTMLElement.prototype.setPointerCapture=()=>{};dom.window.HTMLElement.prototype.releasePointerCapture=()=>{};dom.window.HTMLElement.prototype.scrollIntoView=()=>{};
const {render,screen,within,waitFor,cleanup}=await import('@testing-library/react');
const {default:userEvent}=await import('@testing-library/user-event');
const collection=await import('../app/api/[resource]/route.js'),individual=await import('../app/api/[resource]/[id]/route.js');
const originalFetch=globalThis.fetch;
globalThis.fetch=async(url,options={})=>{const parsed=new URL(url,'http://localhost:3000');if(parsed.pathname==='/api/config')return Response.json({mode:'local'});const[,,resource,id]=parsed.pathname.split('/');return(id?individual:collection)[options.method||'GET'](new Request(parsed,options),{params:Promise.resolve({resource,id})});};
const artifact=path.join(process.cwd(),'tests',`.generated-design-${process.pid}.mjs`);
const bundle=await build({entryPoints:['components/campus-app.js'],bundle:true,write:false,format:'esm',platform:'node',jsx:'automatic',loader:{'.js':'jsx'},external:['react','react-dom','react/jsx-runtime','lucide-react','@radix-ui/themes','firebase/*']});
await writeFile(artifact,bundle.outputFiles[0].text);const {default:CampusApp}=await import(pathToFileURL(artifact).href);const {Theme}=await import('@radix-ui/themes');
after(async()=>{cleanup();globalThis.fetch=originalFetch;dom.window.close();await rm(temporary,{recursive:true,force:true});await rm(artifact,{force:true});});

test('rediseño: navegación, alta guiada, búsqueda y reporte sin datos de empresa', {timeout:40000},async t=>{
  const user=userEvent.setup({document:dom.window.document});render(React.createElement(Theme,null,React.createElement(CampusApp)));
  await screen.findByRole('heading',{name:/Centro de control/});
  await t.test('inicio vacío con una acción de configuración clara',async()=>{
    assert.ok(screen.getByRole('button',{name:'Agregar área'}));
    assert.equal(screen.queryByText(/AgroInnova/),null);
    await user.click(screen.getByRole('button',{name:'Agregar área'}));
    const modal=within(screen.getByRole('dialog'));
    await user.type(modal.getByLabelText(/Nombre del área/),'Área UI de prueba');await user.type(modal.getByLabelText(/Edificio o ubicación/),'Edificio UI');
    await user.click(modal.getByRole('button',{name:'Guardar'}));await waitFor(()=>assert.equal(Boolean(screen.queryByRole('dialog')),false));
  });
  await t.test('el registro de equipo divide la captura en tres pasos',async()=>{
    await user.click(screen.getByRole('link',{name:'Equipos'}));
    await user.click(screen.getByRole('button',{name:'Registrar equipo'}));let modal=within(screen.getByRole('dialog'));
    assert.equal(modal.queryByLabelText(/^Área/),null);
    await user.type(modal.getByLabelText(/Nombre del equipo/),'Computadora UI de prueba');await user.type(modal.getByLabelText(/Número de inventario/),'UI-001');
    await user.click(modal.getByRole('button',{name:'Continuar'}));
    assert.ok(modal.getByRole('heading',{name:'Ubícalo'}));
    const area=modal.getByLabelText(/^Área/);await user.selectOptions(area,area.options[1].value);await user.type(modal.getByLabelText(/Ubicación exacta/),'Aula UI');await user.click(modal.getByRole('button',{name:'Continuar'}));
    await user.type(modal.getByLabelText('Memoria RAM'),'16 GB');await user.click(modal.getByRole('button',{name:'Guardar'}));await waitFor(()=>assert.equal(Boolean(screen.queryByRole('dialog')),false));
    await screen.findByRole('heading',{name:'Computadora UI de prueba'});
  });
  await t.test('fichas y pestañas muestran la información guardada',async()=>{
    const search=screen.getByRole('textbox',{name:'Buscar equipos o solicitudes'});await user.type(search,'UI-001');assert.equal(document.activeElement,search);
    const results=within(document.getElementById('search-matches'));await user.click(results.getByRole('button',{name:/Computadora UI.*UI-001/}));
    const modal=within(screen.getByRole('dialog'));await user.click(modal.getByRole('tab',{name:/Características/}));assert.ok(modal.getByText('16 GB'));await user.click(modal.getByRole('button',{name:'Cerrar ventana'}));
  });
  await t.test('reporta una falla con ubicación y descripción en pasos separados',async()=>{
    await user.click(screen.getByRole('link',{name:'Solicitudes'}));await user.click(screen.getByRole('button',{name:'Reportar falla'}));const modal=within(screen.getByRole('dialog'));
    const area=modal.getByLabelText(/En qué área/);await user.selectOptions(area,area.options[1].value);const equipment=modal.getByLabelText(/Qué equipo falla/);await user.selectOptions(equipment,equipment.options[1].value);await user.click(modal.getByRole('button',{name:'Continuar'}));await user.type(modal.getByLabelText(/Qué está fallando/),'La computadora no enciende');await user.type(modal.getByLabelText(/Describe lo que sucede/),'No responde al botón de encendido.');await user.click(modal.getByRole('button',{name:'Enviar reporte'}));await waitFor(()=>assert.equal(Boolean(screen.queryByRole('dialog')),false));await screen.findByRole('heading',{name:'La computadora no enciende'});
    await user.click(screen.getByRole('button',{name:/SOL-0001.*La computadora no enciende/}));const detail=within(screen.getByRole('dialog'));assert.ok(detail.getByRole('button',{name:'Asignar atención'}));await user.click(detail.getByRole('button',{name:'Cerrar ventana'}));
  });
  await t.test('administración captura cuenta y contraseña dentro del sistema',async()=>{
    await user.click(screen.getByRole('link',{name:'Personas y permisos'}));
    await user.click(screen.getByRole('button',{name:'Agregar persona'}));
    const modal=within(screen.getByRole('dialog'));
    await user.type(modal.getByLabelText(/Nombre completo/),'Persona nueva');
    await user.type(modal.getByLabelText(/Correo de la cuenta/),'nueva@example.com');
    const password=modal.getByLabelText(/Contraseña inicial/);assert.equal(password.type,'password');
    await user.type(password,'Inicial-segura-2026');
    await user.click(modal.getByRole('button',{name:'Continuar'}));
    await user.selectOptions(modal.getByLabelText('Alcance'),'all');
    await user.click(modal.getByRole('button',{name:'Guardar'}));
    await waitFor(()=>assert.equal(Boolean(screen.queryByRole('dialog')),false));
    assert.ok(screen.getByText('nueva@example.com'));
  });
  await t.test('administración genera y cancela una invitación desde personas',async()=>{
    await user.type(screen.getByLabelText('Correo de la persona (opcional)'),'invitacion@example.com');
    await user.click(screen.getByRole('button',{name:'Generar liga'}));
    const link=await screen.findByLabelText('Liga de registro');
    assert.match(link.value,/\/registro#[a-f0-9]{64}$/);
    assert.ok(screen.getByText('Invitación lista para compartir'));
    await user.click(screen.getByText(/Invitaciones generadas/));
    await user.click(await screen.findByRole('button',{name:'Cancelar'}));
    await screen.findByText('Cancelada');
    assert.equal(screen.queryByLabelText('Liga de registro'),null);
  });
});
