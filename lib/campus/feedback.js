const yesNo = [{ value: 'yes', label: 'Sí' }, { value: 'no', label: 'No' }];
const notApplicable = { value: 'not_applicable', label: 'No aplica / no puedo evaluarlo' };
export const feedbackQuestions = [
  { key: 'punctuality', label: '¿Llegó en tiempo y forma?', options: [...yesNo, { value: 'not_applicable', label: 'No se acordó una hora / atención remota' }] },
  { key: 'problemSolved', label: '¿Resolvió el problema?', options: [{ value: 'yes', label: 'Sí, por completo' }, { value: 'partially', label: 'Parcialmente' }, { value: 'no', label: 'No, la falla continúa' }] },
  { key: 'attitude', label: '¿Cómo fue la actitud del técnico?', options: [{ value: 'respectful', label: 'Amable y respetuosa' }, { value: 'neutral', label: 'Correcta' }, { value: 'disrespectful', label: 'Poco respetuosa' }] },
  { key: 'exceededTime', label: '¿Tardó más de lo esperado?', options: [...yesNo, { value: 'not_applicable', label: 'No se acordó una duración / no lo sé' }] },
  { key: 'communication', label: '¿Explicó el diagnóstico y la solución con claridad?', options: [{ value: 'clear', label: 'Sí, con claridad' }, { value: 'partially', label: 'Solo parcialmente' }, { value: 'unclear', label: 'No lo explicó con claridad' }, notApplicable] },
  { key: 'care', label: '¿Cuidó el equipo y el espacio de trabajo?', options: [...yesNo, notApplicable] },
];
export const emptyFeedback = () => Object.fromEntries(feedbackQuestions.map(q => [q.key, '']));
export function feedbackAnswers(survey) {
  return feedbackQuestions.filter(q => survey && Object.hasOwn(survey, q.key)).map(q => ({ label: q.label, answer: q.options.find(o => o.value === String(survey[q.key]))?.label || 'Sin respuesta' }));
}
