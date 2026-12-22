/**
 * One colour per part, for at most six parts, each at least 3:1 against white (see
 * `partColors.test.ts`). Ordered so the strongest separations come first.
 */
export const PART_COLORS = [
    '#0072b2', // blue
    '#d55e00', // vermillion
    '#009e73', // bluish green
    '#b85c93', // reddish purple
    '#b07c00', // orange, darkened until it clears 3:1
    '#6b7280', // the theme's own gray — told apart by saturation rather than by hue
] as const;

/** A note in no part (a tie continuation or a grace note), drawn in plain ink grey. */
export const UNASSIGNED = '#9ca3af';

/** The colour of a part, by the 1-based number it carries. */
export const colorForPart = (part: number): string =>
    PART_COLORS[(part - 1) % PART_COLORS.length]!;
