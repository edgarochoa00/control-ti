import { isPending } from './catalog.js';
export function computeAnalytics(db, { days = 30, areaId = '', now = new Date() } = {}) {
  const end = new Date(now).getTime();
  const start = days === 'all' ? -Infinity : end - Number(days) * 86400000;
  const inPeriod = value => { const time=Date.parse(value);return Number.isFinite(time)&&time>=start&&time<=end; };
  const all = db.tickets.filter(t=>!areaId||t.areaId===areaId);
  const tickets=all.filter(t=>inPeriod(t.createdAt));
  const equipment=db.equipment.filter(e=>!areaId||e.areaId===areaId);
  const pending=all.filter(isPending);
  const completed=all.filter(t=>t.status==='Cerrado'&&inPeriod(t.closedAt));
  const evaluations=all.flatMap(t=>t.evaluations.map(e=>({...e,ticketId:t.id}))).filter(e=>inPeriod(e.createdAt));
  const ratings=evaluations.filter(e=>e.accepted&&Number.isFinite(e.rating));
  const durations=completed.map(t=>(Date.parse(t.closedAt)-Date.parse(t.createdAt))/3600000).filter(n=>Number.isFinite(n)&&n>=0);
  const timeLogs=all.flatMap(t=>t.workLogs.map(l=>({...l,ticketId:t.id}))).filter(l=>inPeriod(l.endedAt));
  const overdue=pending.filter(t=>t.scheduledAt&&Date.parse(t.scheduledAt)+t.estimatedMinutes*60000<end&&!['Pendiente de validación'].includes(t.status));
  const categories=['En uso','Disponible','En mantenimiento','En reparación','Fuera de servicio','En proceso de baja','Dado de baja'].map(name=>({name,value:equipment.filter(e=>e.status===name).length}));
  const areas=db.areas.filter(a=>!areaId||a.id===areaId).map(a=>({id:a.id,name:a.name,equipment:equipment.filter(e=>e.areaId===a.id).length,open:pending.filter(t=>t.areaId===a.id).length,reports:tickets.filter(t=>t.areaId===a.id).length}));
  const techIds=[...new Set([...db.users.filter(u=>u.role==='technician'||u.permissions?.includes('tickets.work')).map(u=>u.id),...all.map(t=>t.assigneeId).filter(Boolean),...timeLogs.map(l=>l.technicianId)])];
  const technicians=techIds.map(id=>{
    const user=db.users.find(u=>u.id===id);const assigned=all.filter(t=>t.assigneeId===id);const logs=timeLogs.filter(l=>l.technicianId===id);const reviews=ratings.filter(e=>e.technicianId===id);
    return {id,name:user?.name||all.find(t=>t.assigneeId===id)?.assigneeName||'Usuario no disponible',active:assigned.filter(isPending).length,closed:completed.filter(t=>t.assigneeId===id).length,minutes:logs.reduce((n,l)=>n+l.minutes,0),rating:reviews.length?reviews.reduce((n,e)=>n+e.rating,0)/reviews.length:null,reviews:reviews.length};
  }).filter(u=>u.active||u.closed||u.minutes||db.users.find(r=>r.id===u.id)?.role==='technician');
  const periodDays=days==='all'?Math.max(30,Math.ceil((end-Math.min(end,...all.map(t=>Date.parse(t.createdAt)).filter(Number.isFinite)))/86400000)):Number(days);
  const bucketCount=Math.min(12,periodDays),bucketMs=periodDays*86400000/bucketCount,chartStart=end-periodDays*86400000;
  const trend=Array.from({length:bucketCount},(_,i)=>{const from=chartStart+i*bucketMs,to=from+bucketMs;return {date:new Date(from).toISOString(),reports:all.filter(t=>Date.parse(t.createdAt)>=from&&Date.parse(t.createdAt)<=(i===bucketCount-1?to:to-1)).length,closed:all.filter(t=>t.status==='Cerrado'&&Date.parse(t.closedAt)>=from&&Date.parse(t.closedAt)<=(i===bucketCount-1?to:to-1)).length};});
  return { tickets, equipment, pending, completed, overdue, categories, areas, technicians, trend, ratings, reviews:evaluations, reportCount:tickets.length, closedCount:completed.length, satisfaction:ratings.length?ratings.reduce((n,e)=>n+e.rating,0)/ratings.length:null, avgClosureHours:durations.length?durations.reduce((n,v)=>n+v,0)/durations.length:null, workMinutes:timeLogs.reduce((n,l)=>n+l.minutes,0), unassigned:pending.filter(t=>!t.assigneeId).length, awaiting:pending.filter(t=>t.status==='Pendiente de validación').length, rejected:evaluations.filter(e=>!e.accepted).length };
}
export function analyticsCsv(analytics) {
  const rows=[['Persona','Trabajos abiertos (actual)','Cierres (periodo)','Minutos registrados (periodo)','Calificación media','Evaluaciones'],...analytics.technicians.map(u=>[u.name,u.active,u.closed,Math.round(u.minutes),u.rating===null?'':u.rating.toFixed(2),u.reviews])];
  const quote=value=>{let s=String(value);if(/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
  return '\uFEFF'+rows.map(row=>row.map(quote).join(',')).join('\r\n');
}
