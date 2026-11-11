import {test} from 'node:test';
import assert from 'node:assert/strict';
import {warehouseSummary,warehouseGroups} from '../lib/campus/warehouse.js';
import {emptyDatabase,mutateDatabase,visibleDatabase} from '../lib/campus/domain.js';
import {has} from '../lib/campus/catalog.js';

const rows=[
  {id:'a',areaId:'one',category:'RAM',location:'E02',status:'Disponible',cost:100},
  {id:'b',areaId:'one',category:'RAM',location:'E02',status:'Reservado en RFC',cost:50},
  {id:'c',areaId:'two',category:'RAM',location:'E02',status:'Disponible',cost:''},
  {id:'d',areaId:'one',category:'Disco',location:' ',status:'Disponible',cost:0},
  {id:'e',areaId:'one',category:'Disco',location:'E10',status:'Reemplazado',cost:500},
  {id:'f',areaId:'one',category:'Disco',location:'E10',status:'Dado de baja',cost:500},
];
test('estadísticas cuentan folios individuales y excluyen salidas del valor en almacén',()=>{
  assert.deepEqual(warehouseSummary(rows),{total:6,available:3,reserved:1,replaced:1,retired:1,unlocated:1,stockValue:150,unpriced:1});
  assert.equal(warehouseSummary([]).total,0);
  const groups=warehouseGroups(rows,'location');
  assert.equal(groups.filter(g=>g.label==='E02').length,2);
  assert.equal(groups.find(g=>g.areaId==='one'&&g.label==='E02').reserved,1);
  assert.equal(groups.find(g=>g.label==='Sin ubicación asignada').total,1);
  assert.equal(warehouseGroups(rows).find(g=>g.label==='RAM').total,3);
});
test('almacén conserva componentes y áreas pero no recibe equipos ni catálogos con permisos antiguos',()=>{
  const db=emptyDatabase(true),act=(uid,resource,id,input)=>mutateDatabase(db,uid,resource,id,input);
  const area=act('local-admin','areas',null,{name:'Almacén A',building:'A'});
  const warehouse=act('local-admin','users',null,{uid:'warehouse',email:'warehouse@example.com',name:'Almacén',role:'warehouse',active:true,scope:'all'});
  act('local-admin','equipment',null,{name:'Equipo privado',inventory:'EQ-01',type:'Laptop',areaId:area.id,location:'Sala'});
  act('warehouse','components',null,{name:'RAM',areaId:area.id});
  db.users.find(u=>u.id===warehouse.id).permissions.push('inventory.read','inventory.write','tickets.grade');
  const snapshot=visibleDatabase(db,warehouse.id,'local');
  assert.equal(has(snapshot.me,'inventory.read'),false);
  for(const key of ['equipment','locations','technicians','responsibles','responsibleOptions']) assert.equal(snapshot[key].length,0,key);
  assert.equal(snapshot.components.length,1);
  assert.equal(snapshot.areas.length,1);
});
