/**
 * Replaces the published reconstruction's pedal ramps with the guides they were drawn through.
 *
 * Each press's ramp down and ramp up become one `InsertPedal` call through the four points read
 * off the performance the ramps wrote, under the ramp down's id. A ramp dated before the score is
 * a guide all the same.
 */
import type { Call, WorkFile } from '../src/model/Work';

const isRamp = (call: Call): boolean => call.name === 'InsertPedal' && 'direction' in call.options;

const attribute = (tag: string, name: string): string | undefined =>
    new RegExp(` ${name.replace('.', '\\.')}="([^"]*)"`).exec(tag)?.[1];

/** Where each `<movement>` of a performance is and how far down, by its `xml:id`. */
const movementsOf = (performance: string): Map<string, { date: number; position: number }> =>
    new Map(
        [...performance.matchAll(/<movement [^>]*>/g)].flatMap(([tag]) => {
            const id = attribute(tag, 'xml:id');
            const date = attribute(tag, 'date');
            const position = attribute(tag, 'position');
            if (id === undefined || date === undefined || position === undefined) return [];
            return [[id, { date: Number(date), position: Number(position) }] as const];
        }),
    );

export interface GuidedPress {
    pedal: string;
    guides: Map<number, number>;
}

export interface Migration {
    work: WorkFile;
    presses: GuidedPress[];
}

/**
 * Replaces each press's two ramps with one call guiding the press through the points they ran
 * between, leaving other calls in place.
 *
 * @param performance the MPM the chain wrote from `work`
 */
export const migratePedalRamps = (work: WorkFile, performance: string): Migration => {
    const ramps = new Map<string, { down?: Call; up?: Call }>();
    for (const call of work.provenance.filter(isRamp)) {
        const pedal = String(call.options.pedal);
        const direction = call.options.direction === 'up' ? 'up' : 'down';
        const pair = ramps.get(pedal) ?? {};
        if (pair[direction]) throw new Error(`${pedal} has two ramps ${direction}`);
        pair[direction] = call;
        ramps.set(pedal, pair);
    }
    if (ramps.size === 0) return { work, presses: [] };

    const movements = movementsOf(performance);
    const presses: GuidedPress[] = [];
    const replacing = new Map<string, Call[]>();

    for (const [pedal, { down, up }] of ramps) {
        if (!down || !up) throw new Error(`${pedal} has a ramp ${down ? 'down' : 'up'} only`);
        const points = [down, up].flatMap((ramp) =>
            (ramp.elements ?? []).map((id) => {
                const movement = movements.get(id);
                if (!movement) throw new Error(`${ramp.id} wrote ${id}, which the performance has not got`);
                return movement;
            }),
        );
        if (points.length !== 4) throw new Error(`${pedal}'s ramps wrote ${String(points.length)} movements, not four`);

        const guides = new Map(points.toSorted((a, b) => a.date - b.date).map(({ date, position }) => [date, position]));
        presses.push({ pedal, guides });
        replacing.set(down.id, [{ id: down.id, name: 'InsertPedal', options: { pedal, guides } }]);
        replacing.set(up.id, []);
    }

    const provenance = work.provenance.flatMap((call) => replacing.get(call.id) ?? [call]);
    return { work: { ...work, provenance }, presses };
};
