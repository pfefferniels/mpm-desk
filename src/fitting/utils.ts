export const isDefined = (onset?: number): boolean => {
  return onset !== undefined && !isNaN(onset);
};

/** `value`, held inside `[min, max]`. */
export const clamp = (value: number, min: number, max: number): number => {
  return Math.max(min, Math.min(value, max));
};
