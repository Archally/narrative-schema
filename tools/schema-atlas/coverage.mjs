const keyOf = ({ file, pointer, kind }) => JSON.stringify([file, pointer, kind]);

export function comparePopulation(rows, inventoryRows) {
  const projected = new Set(rows.map(keyOf));
  const population = new Set(inventoryRows.map(keyOf));
  if (population.size !== inventoryRows.length) {
    throw new Error('Duplicate keys in the population inventory');
  }
  const byKind = {};
  const omissions = [];
  for (const { file, pointer, kind } of inventoryRows) {
    const counts = byKind[kind] ??= { population: 0, covered: 0 };
    counts.population++;
    if (projected.has(keyOf({ file, pointer, kind }))) {
      counts.covered++;
    } else {
      omissions.push({ file, pointer, kind });
    }
  }
  const additional = rows
    .filter(row => !population.has(keyOf(row)))
    .map(({ file, pointer, kind }) => ({ file, pointer, kind }));
  return {
    population: population.size,
    covered: population.size - omissions.length,
    byKind,
    omissions,
    additional,
  };
}
