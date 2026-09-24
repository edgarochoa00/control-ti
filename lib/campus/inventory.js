export const networkTypes = ['Switch', 'Router', 'Firewall', 'Punto de acceso', 'Cableado'];

// Review dates are calendar dates in the user's timezone, not UTC timestamps.
export function reviewStatus(equipment, now = new Date()) {
  if (equipment.status === 'Dado de baja') return 'No aplica';
  if (!equipment.nextReview) return 'Sin programar';
  const calendarDate = value => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  const today = calendarDate(now);
  const upcoming = new Date(now);
  upcoming.setDate(upcoming.getDate() + 7);
  if (equipment.nextReview < today) return 'Vencida';
  if (equipment.nextReview === today) return 'Hoy';
  return equipment.nextReview <= calendarDate(upcoming) ? 'Próximos 7 días' : 'Programada';
}
