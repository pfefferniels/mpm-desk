import { beatLengthInTicks } from '../../fitting/ppq';
import { clamp } from '../../fitting/utils';
import type { DynamicsAnchor } from './anchors';

/** The note values a guide may be pinned to, as fractions of a whole note. */
export const GUIDE_GRIDS = [0.5, 0.25, 0.125, 0.0625] as const;

export type GuideGrid = (typeof GUIDE_GRIDS)[number];

export const DEFAULT_GUIDE_GRID: GuideGrid = 0.25;

/** The grid's spacing in ticks. */
export const gridTicks = (grid: GuideGrid): number => beatLengthInTicks(grid);

export const gridLabel = (grid: GuideGrid): string => `1/${String(1 / grid)}`;

/**
 * Where a click in the plot pencils a guide in, or nothing off either end of the score.
 *
 * The date snaps to the nearest grid line counted from tick 0.
 */
export const snapGuide = (
    at: { date: number; velocity: number },
    grid: GuideGrid,
    end: number,
): DynamicsAnchor | undefined => {
    const ticks = gridTicks(grid);
    const date = Math.round(at.date / ticks) * ticks;
    if (date < 0 || date > end) return undefined;
    return { date, velocity: Math.round(clamp(at.velocity, 0, 127)) };
};

/** Every grid line up to `end`, for drawing. */
export const gridDates = (grid: GuideGrid, end: number): number[] => {
    const ticks = gridTicks(grid);
    if (end < 0) return [];
    return Array.from({ length: Math.floor(end / ticks) + 1 }, (_, line) => line * ticks);
};
