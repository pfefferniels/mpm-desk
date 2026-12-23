/** The metre, as MSM states it: a map rather than a signature. */
// [knowledge] Keep this free of parsing and rendering: the viewer bundle imports it without the
// fitting layer.

export interface TimeSignature {
  numerator: number;
  denominator: number;
}

/** One entry of a `<timeSignatureMap>`: a signature and the tick it takes effect at. */
export interface DatedTimeSignature extends TimeSignature {
  date: number;
}

/**
 * The signature governing `date`: the last one in effect by then, or `undefined` where the score
 * states none.
 *
 * @param signatures ascending by date.
 */
export const timeSignatureAt = (
  signatures: readonly DatedTimeSignature[],
  date: number,
): DatedTimeSignature | undefined => signatures.findLast((signature) => signature.date <= date);

/** One bar of `signature` in ticks. `numerator` denominator-notes, whatever the beat is. */
const barTicks = ({ numerator, denominator }: TimeSignature, pulsesPerWhole: number) =>
  (numerator * pulsesPerWhole) / denominator;

/** One bar of the score: where it starts, how long it lasts, and what it is called. */
interface Bar {
  date: number;
  ticks: number;
  /** What the score calls it: 1 for the first complete bar, 0 for an opening upbeat. */
  number: number;
}

/**
 * The bars the metre lays out, ascending, from the first signature to `until`.
 *
 * Each signature starts a bar where it takes effect and rules bars of its own length from there.
 * A score that states no signature gets no bars.
 *
 * Bars are numbered from 1 at the first complete bar; an opening bar shorter than the next is an
 * upbeat and takes 0.
 *
 * @param until the end of the piece in ticks; the last signature rules bars up to it.
 */
export const bars = (
  signatures: readonly DatedTimeSignature[],
  until: number,
  pulsesPerWhole: number,
): Bar[] => {
  const placed = signatures.flatMap((signature, index) => {
    const ticks = barTicks(signature, pulsesPerWhole);
    if (!(ticks > 0)) return [];
    const governedUntil = Math.min(signatures[index + 1]?.date ?? until, until);
    const count = Math.max(0, Math.ceil((governedUntil - signature.date) / ticks));
    return Array.from({ length: count }, (_, n) => ({ date: signature.date + n * ticks, ticks }));
  });

  const [first, second] = placed;
  const upbeat = first !== undefined && second !== undefined && first.ticks < second.ticks;
  return placed.map((bar, index) => ({ ...bar, number: upbeat ? index : index + 1 }));
};
