import { elementAtOrNull, numberAt } from 'espressivo';

export interface IPoint {
  value: number[];
  index: number;
  label: number;
}

interface DBScanOptions {
  /**
   * The neighbourhood radius per dimension: two points are neighbours when they are within
   * `epsilons[d]` of each other in every dimension `d` (a box, not a Euclidean ball).
   *
   * Needs one entry per dimension of `points`; a shorter array throws.
   *
   * @default 1 in every dimension
   */
  epsilons?: number[];

  /**
   * The fewest points a group needs to be a cluster. Points in no cluster are labelled -1.
   * @default 2
   */
  minPoints?: number;
}

/**
 * Clusters `points` by DBSCAN.
 *
 * @returns each point with its cluster label, or -1 for noise.
 */
export function dbscan(points: number[][], options: DBScanOptions = {}): IPoint[] {
  if (!(points instanceof Array)) {
    throw Error(`points must be of type array, ${typeof points} given`);
  }

  const dimensions = points.reduce((widest, point) => Math.max(widest, point.length), 0);
  const { epsilons = new Array<number>(dimensions).fill(1), minPoints = 2 } = options;
  if (epsilons.length < dimensions) {
    throw Error(
      `epsilons covers ${epsilons.length} dimension(s), but the points have ${dimensions}`,
    );
  }

  const data: IPoint[] = points.map((value, index) => ({ index, value, label: -1 }));
  let clusterId = 0;

  for (const point of data) {
    // Labels while running: -1 unvisited, 0 noise, n > 0 cluster n. Shifted down by one at the end.
    if (point.label !== -1) {
      continue;
    }
    let neighbors = rangeQuery(point, data, epsilons);
    if (neighbors.length < minPoints) {
      point.label = 0;
      continue;
    }
    clusterId += 1;
    point.label = clusterId;
    let neighbors2 = neighbors.filter((neighbor) => neighbor.index !== point.index);
    while (neighbors2.length) {
      const neighbor = neighbors2.pop();
      if (!neighbor) {
        break;
      }
      if (neighbor.label === 0) {
        neighbor.label = clusterId;
      }
      if (neighbor.label !== -1) {
        continue;
      }
      neighbor.label = clusterId;
      neighbors = rangeQuery(neighbor, data, epsilons);
      if (neighbors.length >= minPoints) {
        neighbors2 = neighbors2.concat(neighbors);
      }
    }
  }

  for (const point of data) {
    point.label -= 1;
  }

  return data;
}

function rangeQuery(current: IPoint, data: IPoint[], epsilons: number[]) {
  return data.filter((point) =>
    point.value.every((value, dimension) => {
      // A point with more dimensions than `current` is not its neighbour.
      const centre = elementAtOrNull(current.value, dimension);
      return (
        centre !== null && Math.abs(value - centre) <= numberAt(epsilons, dimension, 'the epsilons')
      );
    }),
  );
}
