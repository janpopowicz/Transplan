/** Regular lon/lat grid of population density (residents per km²), row-major
 * from the north-west corner. Cells outside the grid have zero density. */
export interface DensityGrid {
  west: number;
  north: number;
  /** Cell size in degrees, equal in both axes. */
  step: number;
  width: number;
  height: number;
  density: ArrayLike<number>;
}

export function densityAt(grid: DensityGrid, lon: number, lat: number) {
  const col = Math.floor((lon - grid.west) / grid.step), row = Math.floor((grid.north - lat) / grid.step);
  if (col < 0 || row < 0 || col >= grid.width || row >= grid.height) return 0;
  return grid.density[row * grid.width + col];
}

/** Relative weight per raster cell, proportional to the density at its centre
 * and normalised to mean 1 over all cells, so a weighted "km²" keeps the scale
 * of plain area: reaching a cell twice as dense as average counts double. */
export function populationWeights(centers: Float64Array, grid: DensityGrid) {
  const count = centers.length / 2, weights = new Float64Array(count);
  let sum = 0;
  for (let i = 0; i < count; i++) sum += weights[i] = densityAt(grid, centers[i * 2], centers[i * 2 + 1]);
  const mean = sum / (count || 1);
  if (!(mean > 0)) throw new Error("Siatka gęstości zaludnienia nie pokrywa obszaru metryki.");
  for (let i = 0; i < count; i++) weights[i] /= mean;
  return weights;
}
