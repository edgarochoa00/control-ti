import { isPending, isAwaitingReview, has } from './catalog.js';
import { computeIncidentReports, csvCell, isChiefGrade } from './reporting.js';
export function computeAnalytics(db, { days = 30, areaId = '', now = new Date() } = {}) {
  const end = new Date(now).getTime();
  const start = days === 'all' ? -Infinity : end - Number(days) * 86400000;
  const inPeriod = value => { const time=Date.parse(value);return Number.isFinite(time)&&time>=start&&time<=end; };
  const all = db.tickets.filter(t=>!areaId||t.areaId===areaId);
  const tickets=all.filter(t=>inPeriod(t.createdAt));
  const equipment=db.equipment.filter(e=>!areaId||e.areaId===areaId);
  const pending=all.filter(isPending);
  const completed=all.filter(t=>t.status==='Cerrado'&&!t.closedByRfc&&inPeriod(t.closedAt));
  const incompleteRfc=all.filter(t=>t.closedByRfc&&inPeriod(t.closedAt||t.updatedAt));
  const allEvaluations=all.flatMap(t=>t.evaluations.map(e=>({...e,ticketId:t.id})));
  const evaluations=allEvaluations.filter(e=>inPeriod(e.createdAt));
  const ratings=allEvaluations.filter(e=>isChiefGrade(e)&&inPeriod(e.gradedAt));
  const durations=completed.map(t=>(Date.parse(t.closedAt)-Date.parse(t.createdAt))/3600000).filter(n=>Number.isFinite(n)&&n>=0);
  const timeLogs=all.flatMap(t=>t.workLogs.map(l=>({...l,ticketId:t.id}))).filter(l=>inPeriod(l.endedAt));
  const overdue=pending.filter(t=>t.scheduledAt&&Date.parse(t.scheduledAt)+t.estimatedMinutes*60000<end&&!isAwaitingReview(t));
  const categories=['En uso','Disponible','En mantenimiento','En reparación','Fuera de servicio','En proceso de baja','Dado de baja'].map(name=>({name,value:equipment.filter(e=>e.status===name).length}));
  const areas=db.areas.filter(a=>!areaId||a.id===areaId).map(a=>({id:a.id,name:a.name,equipment:equipment.filter(e=>e.areaId===a.id).length,open:pending.filter(t=>t.areaId===a.id).length,reports:tickets.filter(t=>t.areaId===a.id).length}));
  const techIds=[...new Set([...db.users.filter(u=>u.role==='technician'||has(u,'tickets.work')).map(u=>u.id),...all.map(t=>t.assigneeId).filter(Boolean),...timeLogs.map(l=>l.technicianId),...ratings.map(e=>e.technicianId).filter(Boolean)])];
  const technicians=techIds.map(id=>{
    const user=db.users.find(u=>u.id===id);const assigned=all.filter(t=>t.assigneeId===id);const logs=timeLogs.filter(l=>l.technicianId===id);const reviews=ratings.filter(e=>e.technicianId===id);
    const incomplete=assigned.filter(t=>t.closedByRfc&&inPeriod(t.closedAt||t.updatedAt)).length;
    return {id,name:user?.name||all.find(t=>t.assigneeId===id)?.assigneeName||'Usuario no disponible',active:assigned.filter(isPending).length,closed:completed.filter(t=>t.assigneeId===id).length,incomplete,minutes:logs.reduce((n,l)=>n+l.minutes,0),rating:reviews.length?reviews.reduce((n,e)=>n+e.rating,0)/reviews.length:null,reviews:reviews.length};
  }).filter(u=>u.active||u.closed||u.incomplete||u.minutes||u.reviews||db.users.find(r=>r.id===u.id)?.role==='technician');
  const periodDays=days==='all'?Math.max(30,Math.ceil((end-Math.min(end,...all.map(t=>Date.parse(t.createdAt)).filter(Number.isFinite)))/86400000)):Number(days);
  const bucketCount=Math.min(12,periodDays),bucketMs=periodDays*86400000/bucketCount,chartStart=end-periodDays*86400000;
  const trend=Array.from({length:bucketCount},(_,i)=>{const from=chartStart+i*bucketMs,to=from+bucketMs;return {date:new Date(from).toISOString(),reports:all.filter(t=>Date.parse(t.createdAt)>=from&&Date.parse(t.createdAt)<=(i===bucketCount-1?to:to-1)).length,closed:all.filter(t=>t.status==='Cerrado'&&!t.closedByRfc&&Date.parse(t.closedAt)>=from&&Date.parse(t.closedAt)<=(i===bucketCount-1?to:to-1)).length};});
  const incidentReports=computeIncidentReports(db,{days,areaId,now});
  const satisfaction=ratings.length?ratings.reduce((n,e)=>n+e.rating,0)/ratings.length:null;
  return { tickets, equipment, pending, completed, incompleteRfc, overdue, categories, areas, technicians, trend, ratings, incidentReports, reviews:evaluations, reportCount:tickets.length, closedCount:completed.length, incompleteCount:incompleteRfc.length, satisfaction, avgClosureHours:durations.length?durations.reduce((n,v)=>n+v,0)/durations.length:null, workMinutes:timeLogs.reduce((n,l)=>n+l.minutes,0), unassigned:pending.filter(t=>!t.assigneeId).length, awaiting:pending.filter(t=>isAwaitingReview(t)).length, rejected:evaluations.filter(e=>!e.accepted).length };
}
export function analyticsCsv(analytics) {
  const reports=analytics.incidentReports;
  const rows=[['Persona','Trabajos abiertos (actual)','Cierres (periodo)','Sin terminar por RFC (periodo)','Minutos registrados (periodo)','Asignadas (folios enviados en periodo)','En proceso (estado actual)','Terminadas (estado actual)','Liberadas (estado actual)','Calificadas (estado actual)','Calificación media del jefe (folios incluidos)','Calificaciones del jefe'],...analytics.technicians.map(u=>{const report=reports?.technicians.find(t=>t.id===u.id);return [u.name,u.active,u.closed,u.incomplete,Math.round(u.minutes),report?.counts.assigned||0,report?.counts.processing||0,report?.counts.completed||0,report?.counts.released||0,report?.counts.graded||0,report?.rating==null?'':report.rating.toFixed(2),report?.grades||0];})];
  return '\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n');
}
