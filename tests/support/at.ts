/** Indexed reads for tests that fail at the read, naming what they found. */

/** The element at `index`, or a failure naming the length that did not reach it. */
export function at<T>(xs: readonly T[], index: number, what = 'element'): T {
  const value = xs[index];
  if (value === undefined)
    throw new Error(
      `expected ${what} at ${String(index)}, but the list holds ${String(xs.length)}`,
    );
  return value;
}

/** The only element, or a failure naming how many there actually were. */
export function only<T>(xs: readonly T[], what = 'element'): T {
  if (xs.length !== 1) throw new Error(`expected exactly one ${what}, got ${String(xs.length)}`);
  return at(xs, 0, what);
}
