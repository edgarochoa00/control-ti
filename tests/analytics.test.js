import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeAnalytics, analyticsCsv } from '../lib/campus/analytics.js';

test('analíticas: fechas independientes, límites del periodo, área y tiempo activo',()=>{
  const now='2026-09-22T12:00:00Z';
  const ticket=(id,createdAt,extra={})=>({id,createdAt,areaId:'a',status:'Reportado',evaluations:[],workLogs:[],...extra});
  const db={areas:[{id:'a',name:'Área A'},{id:'b',name:'Área B'}],equipment:[{areaId:'a',status:'En uso'}],users:[{id:'tech',name:'=Nombre',role:'technician'}],tickets:[
    ticket('old','2026-08-01T12:00:00Z',{status:'Cerrado',closedAt:now,assigneeId:'tech',evaluations:[{accepted:true,rating:4,createdAt:now,technicianId:'tech'}],workLogs:[{technicianId:'tech',minutes:30,endedAt:now}]}),
    ticket('boundary','2026-09-15T12:00:00Z'),
    ticket('outside','2026-09-15T11:59:59Z'),
    ticket('other',now,{areaId:'b'}),
  ]};
  const a=computeAnalytics(db,{days:7,areaId:'a',now});
  assert.equal(a.reportCount,1);assert.equal(a.closedCount,1);assert.equal(a.workMinutes,30);assert.equal(a.satisfaction,4);assert.equal(a.pending.length,2);
  assert.equal(a.trend.reduce((n,p)=>n+p.reports,0),a.reportCount);assert.equal(a.trend.reduce((n,p)=>n+p.closed,0),a.closedCount);
  assert.equal(a.technicians[0].minutes,30);assert.ok(analyticsCsv(a).includes('"\'=Nombre"'));
  const empty=computeAnalytics({...db,tickets:[],equipment:[]},{now});assert.equal(empty.avgClosureHours,null);assert.equal(empty.satisfaction,null);assert.equal(empty.reportCount,0);
});
