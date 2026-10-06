'use client';
import { canGradeEvaluation } from '../../lib/campus/catalog.js';
import { feedbackQuestions, feedbackAnswers } from '../../lib/campus/feedback.js';
import { Field, Button, fmt } from './ui.js';

export function FeedbackForm({ survey, onChange }) {
  return <><p className="span-2 form-help">Responde cada punto sobre la atención recibida. El jefe de taller asignará la calificación. Si el problema continúa o se resolvió parcialmente, la incidencia se devolverá al técnico.</p>{feedbackQuestions.map(q => <Field key={q.key} label={q.label} required value={survey?.[q.key] || ''} options={[{ value: '', label: 'Selecciona una respuesta' }, ...q.options]} onChange={value => onChange({ ...survey, [q.key]: value })} />)}</>;
}
export function FeedbackAnswers({ survey }) {
  if (!survey) return null;
  return <dl className="feedback-answers">{feedbackAnswers(survey).map(({ label, answer }) => <div key={label}><dt>{label}</dt><dd>{answer}</dd></div>)}</dl>;
}

export function Grades({ db, openTicket }) {
  const rows = db.tickets.flatMap(ticket => ticket.evaluations.filter(e => canGradeEvaluation(db.me, ticket, e)).map(evaluation => ({ ticket, evaluation })));
  return <section className="surface"><div className="table-scroll"><table><thead><tr><th>Incidencia</th><th>Técnico</th><th>Encuesta del solicitante</th><th>Resultado</th><th /></tr></thead><tbody>{rows.map(({ ticket, evaluation }) => <tr key={evaluation.id}><td><strong>{ticket.code}</strong><small>{ticket.title}</small></td><td>{evaluation.technicianName || ticket.assigneeName}</td><td>{evaluation.requesterName || ticket.requesterName}<small>{fmt(evaluation.createdAt, true)}</small></td><td>{evaluation.accepted ? 'Problema resuelto' : 'Requiere otra revisión'}</td><td><Button variant="secondary" onClick={() => openTicket(ticket)}>Revisar y calificar</Button></td></tr>)}</tbody></table>{!rows.length && <p className="content-pad">No hay encuestas pendientes de calificación.</p>}</div><p className="content-pad form-help">La encuesta la responde el solicitante. Solo el jefe de taller asigna la calificación y registra su motivo.</p></section>;
}
