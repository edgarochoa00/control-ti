// Each component has its own folio: counts represent individual registered pieces.
export function warehouseSummary(components = []) {
  const available = components.filter(c => c.status === 'Disponible');
  const stocked = components.filter(c => ['Disponible', 'Reservado en RFC'].includes(c.status));
  const priced = stocked.filter(c => c.cost !== '' && c.cost != null && Number.isFinite(Number(c.cost)));
  return {
    total: components.length,
    available: available.length,
    reserved: components.filter(c => c.status === 'Reservado en RFC').length,
    replaced: components.filter(c => c.status === 'Reemplazado').length,
    retired: components.filter(c => c.status === 'Dado de baja').length,
    unlocated: stocked.filter(c => !c.location?.trim()).length,
    stockValue: priced.reduce((sum, c) => sum + Number(c.cost), 0),
    unpriced: stocked.length - priced.length,
  };
}

export function warehouseGroups(components = [], field = 'category') {
  const groups = new Map();
  for (const component of components) {
    const label = component[field]?.trim() || (field === 'location' ? 'Sin ubicación asignada' : 'Sin categoría');
    // Identically named shelves in different areas are separate storage locations.
    const key = field === 'location' ? JSON.stringify([component.areaId || '', label]) : label;
    if (!groups.has(key)) groups.set(key, { key, label, areaId: component.areaId || '', components: [] });
    groups.get(key).components.push(component);
  }
  return [...groups.values()].map(group => ({ ...group, ...warehouseSummary(group.components) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'es', { numeric: true }) || a.areaId.localeCompare(b.areaId));
}
