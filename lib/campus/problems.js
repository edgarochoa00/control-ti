import { has, inArea, isSupportStaff } from './catalog.js';

export const problemStates = ['En investigación', 'Solución publicada', 'Archivado'];
export const canInvestigate = (user, areaId) => has(user, 'problems.manage') && (!areaId || inArea(user, areaId));
export const canReadKnownErrors = user => canInvestigate(user) || isSupportStaff(user);

export function visibleProblems(db, user) {
  return (db.problems || []).filter(problem => inArea(user, problem.areaId) &&
    (canInvestigate(user) || (canReadKnownErrors(user) && problem.status === 'Solución publicada')))
    .map(problem => {
      if (canInvestigate(user)) return problem;
      const { id, code, areaId, category, title, symptoms, rootCause, solution, status } = problem;
      return { id, code, areaId, category, title, symptoms, rootCause, solution, status };
    });
}

const ignored = new Set(['con', 'del', 'desde', 'donde', 'durante', 'esta', 'este', 'esto', 'hace', 'para', 'pero', 'por', 'que', 'sin', 'sobre', 'una', 'uno', 'unos']);
const terms = value => new Set((value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[a-z0-9]+/g) || [])
  .filter(word => word.length > 2 && !ignored.has(word)));

export function matchingKnownErrors(problems, ticket, category, query = '') {
  const words = terms(`${ticket.title} ${ticket.description}`);
  const search = terms(query);
  return problems.filter(problem => problem.status === 'Solución publicada' && problem.areaId === ticket.areaId && problem.category === category)
    .map(problem => {
      const keywords = terms(`${problem.title} ${problem.symptoms}`);
      const searchable = terms(`${problem.code} ${problem.title} ${problem.symptoms} ${problem.rootCause} ${problem.solution}`);
      const score = [...words].filter(word => keywords.has(word)).length;
      return { problem, score, matches: [...search].every(word => [...searchable].some(term => term.startsWith(word))) };
    })
    .filter(item => query.trim() ? item.matches : item.score > 0)
    .sort((a, b) => b.score - a.score || a.problem.title.localeCompare(b.problem.title, 'es'))
    .map(item => item.problem);
}
