import type { DynamicsSegment } from './segments';

/**
 * A date a dynamics curve can depart from or arrive at, and the velocity it holds there: a chord
 * onset with the recording's velocity, or a guide with the one pencilled in.
 */
export interface DynamicsAnchor {
    date: number;
    velocity: number;
}

const meanOf = (velocities: number[]) =>
    velocities.reduce((sum, velocity) => sum + velocity, 0) / velocities.length;

/**
 * Every anchor in the plot, in date order.
 *
 * A guide replaces the chord at its date. A chord anchor holds the mean of the dots at its date.
 */
export const anchorsOf = (
    segments: readonly DynamicsSegment[],
    guides: ReadonlyMap<number, number>,
): DynamicsAnchor[] => {
    const plotted = segments.reduce<Map<number, number[]>>((acc, segment) => {
        const here = acc.get(segment.date.start);
        if (here) here.push(segment.velocity);
        else acc.set(segment.date.start, [segment.velocity]);
        return acc;
    }, new Map());

    const byDate = new Map<number, DynamicsAnchor>([
        ...[...plotted].map(([date, velocities]): [number, DynamicsAnchor] => [
            date,
            { date, velocity: meanOf(velocities) },
        ]),
        ...[...guides].map(([date, velocity]): [number, DynamicsAnchor] => [
            date,
            { date, velocity },
        ]),
    ]);

    return [...byDate.values()].sort((a, b) => a.date - b.date);
};

/** The anchor nearest `date`, or none within `within` ticks of it. */
export const nearestAnchor = (
    anchors: readonly DynamicsAnchor[],
    date: number,
    within: number,
): DynamicsAnchor | undefined =>
    anchors
        .filter((anchor) => Math.abs(anchor.date - date) <= within)
        .reduce<DynamicsAnchor | undefined>(
            (best, anchor) =>
                best === undefined || Math.abs(anchor.date - date) < Math.abs(best.date - date)
                    ? anchor
                    : best,
            undefined,
        );
