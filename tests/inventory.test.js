import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewStatus } from '../lib/campus/inventory.js';

test('revisiones por fecha local con límites de mes y exclusión de bajas',()=>{
  const now=new Date(2026,8,29,23,30);
  const status=nextReview=>reviewStatus({status:'En uso',nextReview},now);
  assert.equal(status('2026-09-28'),'Vencida');
  assert.equal(status('2026-09-29'),'Hoy');
  assert.equal(status('2026-09-30'),'Próximos 7 días');
  assert.equal(status('2026-10-06'),'Próximos 7 días');
  assert.equal(status('2026-10-07'),'Programada');
  assert.equal(status(''),'Sin programar');
  assert.equal(reviewStatus({status:'Dado de baja',nextReview:'2020-01-01'},now),'No aplica');
});
