import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import { build } from 'esbuild';
import React from 'react';
import { emptyDatabase } from '../lib/campus/domain.js';
import { createInvitation, inspectInvitation, redeemInvitation } from '../lib/campus/invitations.js';
const db=emptyDatabase(true);
const {token}=createInvitation(db,'local-admin',{email:'invitada@example.com'});
const dom=new JSDOM('<html><body></body></html>',{url:`http://localhost/registro#${token}`,pretendToBeVisual:true});
for(const key of ['window','document','Element','HTMLElement','HTMLInputElement','Node','MutationObserver','Event','MouseEvent','KeyboardEvent','getComputedStyle'])globalThis[key]=dom.window[key];
Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const {render,screen,waitFor,cleanup}=await import('@testing-library/react');
const {default:userEvent}=await import('@testing-library/user-event');
globalThis.registrationTest={verified:false,sent:0,user:null,listener:null};
const artifact=path.join(process.cwd(),'tests',`.generated-registration-${process.pid}.mjs`);
const result=await build({entryPoints:['components/campus/registration.js'],bundle:true,write:false,format:'esm',platform:'node',jsx:'automatic',loader:{'.js':'jsx'},external:['react','react-dom','react/jsx-runtime','lucide-react','@radix-ui/themes'],plugins:[{name:'mock-auth',setup(build){
  build.onResolve({filter:/^(firebase\/auth)$|firebase-client\.js$/},args=>({path:args.path,namespace:'mock-auth'}));
  build.onLoad({filter:/.*/,namespace:'mock-auth'},args=>({contents:args.path==='firebase/auth'?`
    const state=globalThis.registrationTest;
    export const browserSessionPersistence={};
    export async function setPersistence(){}
    export function onAuthStateChanged(auth,fn){state.listener=fn;fn(state.user);return()=>{state.listener=null;};}
    export async function createUserWithEmailAndPassword(auth,email,password){state.user={uid:'new-invited',email,emailVerified:false,async reload(){this.emailVerified=state.verified;},async getIdToken(){return 'verified-by-server';}};state.listener(state.user);return {user:state.user};}
    export const signInWithEmailAndPassword=createUserWithEmailAndPassword;
    export async function sendEmailVerification(){state.sent++;}
    export async function updateProfile(user,data){Object.assign(user,data);}
    export async function signOut(){state.user=null;state.listener(null);}
  `:`export function clientAuth(){return {};}` }));
}}]});
await writeFile(artifact,result.outputFiles[0].text);
const {default:Registration}=await import(pathToFileURL(artifact).href);
const {Theme}=await import('@radix-ui/themes');
const oldFetch=globalThis.fetch;
globalThis.fetch=async(url,options)=>{
  if(url==='/api/config')return Response.json({mode:'firebase',firebase:{}});
  const input=JSON.parse(options.body);
  try{return Response.json(input.action==='inspect'?inspectInvitation(db,input.token):redeemInvitation(db,input.token,globalThis.registrationTest.user,input.name));}
  catch(e){return Response.json({error:e.message},{status:e.status||500});}
};
after(async()=>{cleanup();globalThis.fetch=oldFetch;dom.window.close();delete globalThis.registrationTest;await rm(artifact,{force:true});});
test('invitada crea cuenta, debe verificar correo y activa solo una vez su acceso',async()=>{
  const user=userEvent.setup({document:dom.window.document});render(React.createElement(Theme,null,React.createElement(Registration)));
  await screen.findByRole('button',{name:'Crear mi cuenta'});
  await user.type(screen.getByLabelText(/Nombre completo/),'Persona invitada');
  await user.type(screen.getByLabelText(/Correo electrónico/),'invitada@example.com');
  await user.type(screen.getByLabelText(/^Contraseña/),'Una-clave-segura-2026');
  await user.click(screen.getByRole('button',{name:'Crear mi cuenta'}));
  const activate=await screen.findByRole('button',{name:/Activar acceso/});
  await waitFor(()=>assert.equal(globalThis.registrationTest.sent,1));
  await user.click(activate);await screen.findByText('Verifica tu correo antes de activar el acceso.');
  assert.equal(db.users.length,3);assert.equal(db.invitations[0].status,'pending');
  globalThis.registrationTest.verified=true;
  await user.click(activate);await screen.findByRole('heading',{name:'Tu cuenta está lista'});
  assert.equal(db.invitations[0].status,'used');assert.equal(db.users.at(-1).role,'requester');assert.deepEqual(db.users.at(-1).permissions,['tickets.create']);
  assert.ok(screen.getByRole('link',{name:'Entrar al sistema'}));
});
