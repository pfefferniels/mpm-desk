export const isDefined = (onset?: number): boolean => {
  return onset !== undefined && !isNaN(onset);
};

/** `value`, held inside `[min, max]`. */
export const clamp = (value: number, min: number, max: number): number => {
  return Math.max(min, Math.min(value, max));
};

/** `num` re-spelled with its decimal exponent moved by `by`. */
// [knowledge] Shift the spelling, never multiply (`1.005 * 100` is `100.49999999999999`), and
// split off any exponent `toString` wrote itself (below 1e-7, at or above 1e21; issue #36).
const shiftDecimalExponent = (num: number, by: number) => {
  const [mantissa, exponent] = num.toString().split('e');
  return +`${mantissa}e${(exponent ? +exponent : 0) + by}`;
};

const toFixed = (num: number, precision: number) => {
  if (!Number.isFinite(num)) return num;
  const rounded = Math.round(shiftDecimalExponent(num, precision));
  return +shiftDecimalExponent(rounded, -precision).toFixed(precision);
};

export const fix = <T extends object>(obj: T, key: keyof T, precision: number): void => {
  const property = obj[key];
  if (typeof property === 'number' && Number.isFinite(property)) {
    (obj[key] as number) = toFixed(property, precision);
  }
};
