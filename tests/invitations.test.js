import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDatabase, visibleDatabase } from '../lib/campus/domain.js';
import { createInvitation, cancelInvitation, inspectInvitation, redeemInvitation, listInvitations } from '../lib/campus/invitations.js';
const now = Date.parse('2026-09-23T12:00:00Z');
const identity = { uid:'invited-user', email:'persona@example.com', emailVerified:true, disabled:false };
test('solo administración genera ligas aleatorias, guarda hashes y no las expone a solicitantes',()=>{
  const db=emptyDatabase(true);
  assert.throws(()=>createInvitation(db,'local-requester',{},now),e=>e.status===403);
  assert.throws(()=>createInvitation(db,'local-admin',{role:'admin'},now));
  const a=createInvitation(db,'local-admin',{},now), b=createInvitation(db,'local-admin',{},now);
  assert.notEqual(a.token,b.token);assert.equal(a.token.length,64);
  assert.ok(!JSON.stringify(db).includes(a.token));assert.equal(db.invitations.length,2);
  assert.equal(listInvitations(db,'local-admin',now).length,2);
  assert.ok(!('invitations' in visibleDatabase(db,'local-requester','local')));
  assert.throws(()=>listInvitations(db,'local-requester',now),e=>e.status===403);
});
test('el registro exige correo verificado, no consume en errores y solo concede perfil solicitante',()=>{
  const db=emptyDatabase(true);const {token}=createInvitation(db,'local-admin',{email:'Persona@Example.com'},now);
  assert.deepEqual(inspectInvitation(db,token,now),{expiresAt:new Date(now+86400000).toISOString(),emailRestricted:true});
  assert.throws(()=>redeemInvitation(db,token,{...identity,emailVerified:false},'Persona',now),e=>e.status===403);
  assert.throws(()=>redeemInvitation(db,token,{...identity,email:'otra@example.com'},'Persona',now),e=>e.status===403);
  assert.throws(()=>redeemInvitation(db,token,identity,'',now));
  assert.equal(db.invitations[0].status,'pending');
  redeemInvitation(db,token,identity,'Persona',now);
  const user=db.users.find(u=>u.id===identity.uid);assert.equal(user.role,'requester');assert.deepEqual(user.permissions,['tickets.create']);
  assert.equal(db.invitations[0].status,'used');assert.equal(db.invitations[0].usedBy,identity.uid);
  assert.throws(()=>redeemInvitation(db,token,{...identity,uid:'second'},'Otra',now),e=>e.status===410);
  assert.throws(()=>inspectInvitation(db,token,now),e=>e.status===410);
});
test('cancelación, vencimiento y retiro del administrador invalidan el enlace',()=>{
  for(const reason of ['cancelled','expired','inactive']){
    const db=emptyDatabase(true);const {token}=createInvitation(db,'local-admin',{},now);
    if(reason==='cancelled')cancelInvitation(db,'local-admin',db.invitations[0].id,{action:'cancel'},now);
    if(reason==='inactive')db.users[0].active=false;
    assert.throws(()=>redeemInvitation(db,token,identity,'Persona',reason==='expired'?now+86400000:now),e=>e.status===410);
    assert.equal(db.users.length,3);
  }
});
test('no permite reactivar ni cambiar permisos de cuentas ya registradas',()=>{
  const db=emptyDatabase(true);db.users.push({...identity,id:identity.uid,role:'technician',active:false});
  const {token}=createInvitation(db,'local-admin',{},now);
  assert.throws(()=>redeemInvitation(db,token,identity,'Persona',now),e=>e.status===409);
  assert.equal(db.users.at(-1).active,false);assert.equal(db.invitations[0].status,'pending');
});
test('dos solicitudes simultáneas solo pueden consumir una vez la invitación',async()=>{
  const {mkdtemp,rm}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
  const dir=await mkdtemp(join(tmpdir(),'campus-invite-'));
  process.env.CAMPUS_DATA_DIR=dir;process.env.CAMPUS_LOCAL_MODE='true';process.env.NODE_ENV='test';delete process.env.FIREBASE_PROJECT_ID;
  const {withDatabase}=await import('../lib/campus/repository.js');
  try{
    const {token}=await withDatabase(db=>createInvitation(db,'local-admin',{},now),true);
    const results=await Promise.allSettled([identity,{...identity,uid:'other',email:'other@example.com'}].map(account=>withDatabase(db=>redeemInvitation(db,token,account,'Persona',now),true)));
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    await withDatabase(db=>{assert.equal(db.users.length,4);assert.equal(db.invitations[0].status,'used');});
  }finally{await rm(dir,{recursive:true,force:true});}
});
