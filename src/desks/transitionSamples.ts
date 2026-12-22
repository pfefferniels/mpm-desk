/** One sampled point of a transition: where it sits on screen, and what the curve holds there. */
interface TransitionSample {
  /** The sample's x, in pixels. */
  readonly x: number;
  /** The transition's value there, in the instruction's own units. */
  readonly value: number;
}

/** A point of the drawn outline, both coordinates in pixels. */
interface AreaPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * The points a transition needs in order to be drawn at `stretchX` pixels per tick: about one per
 * pixel, or only the two ends where they agree, the curve then being flat.
 */
export const sampleTransition = (
  span: { date: number; endDate: number },
  valueAt: (date: number) => number,
  stretchX: number,
): TransitionSample[] => {
  if (!(span.endDate > span.date)) return [];

  const ticks = span.endDate - span.date;
  const ends = [
    { x: span.date * stretchX, value: valueAt(span.date) },
    { x: span.endDate * stretchX, value: valueAt(span.endDate) },
  ];

  const width = ticks * stretchX;
  if (ends[0].value === ends[1].value || !(width > 1)) return ends;

  const steps = Math.ceil(width);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const date = span.date + (ticks * i) / steps;
    return { x: date * stretchX, value: valueAt(date) };
  });
};

/**
 * The filled area between a sampled transition and its baseline, run back along the baseline
 * where `closed`.
 */
export const areaPath = (
  points: readonly AreaPoint[],
  baselineY: number,
  { closed = false }: { closed?: boolean } = {},
): string => {
  const first = points.at(0);
  const last = points.at(-1);
  if (!first || !last) return '';

  return [
    `M ${first.x} ${baselineY}`,
    ...points.map((point) => `L ${point.x} ${point.y}`),
    `L ${last.x} ${baselineY}`,
    ...(closed ? ['Z'] : []),
  ].join(' ');
};
