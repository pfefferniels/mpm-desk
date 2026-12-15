/**
 * A run's rendering with the instructions of one remark brought out: those instructions
 * exaggerated, every other one held back, by instruction rather than by dimension.
 *
 * As on welte225.org (`app/src/worker/emphasis.ts` there): espressivo exaggerates and holds back
 * whole dimensions (tempo, dynamics, rubato and so on), so the MPM is made twice, once with the
 * dimensions the instructions govern exaggerated and once with everything held back, and the
 * instructions are taken from the first into the second. Another remark's tempo beside the one
 * brought out is held back with the rest.
 */
import {
    EXPRESSION_DIMENSIONS,
    exaggerateMpm,
    spotlightMpm,
    type ExaggerationFactors,
    type ExpressionDimension,
} from 'espressivo';
import { clamp } from '../utils';
import { perform, silently } from './perform';

/** An MPM with some of its instructions brought out, as the renderer performs it. */
export interface BroughtOut {
    /** Every note as performed, in ms on this rendering's own clock (not the recording's). */
    notes: { id: string; ms: number; msEnd: number; velocity: number }[];
    /** The sustaining pedal's moves each once, in time order; `value` is of 127. */
    pedal: { ms: number; value: number }[];
    /** The expression dimensions the instructions govern; empty where nothing could be brought out. */
    spared: string[];
}

/**
 * What is left of a dimension held back to nothing. espressivo refuses none at all, and leaves a
 * transition as it is rather than make it constant: a thousandth, which is not heard.
 */
const NOTHING = 1e-3;

/**
 * What is exaggerated: every dimension but the shapes of transitions (exaggerated, a late
 * ritardando is squeezed into its last chord) and the imprecision.
 */
const EXAGGERATED: ReadonlySet<ExpressionDimension> = new Set(
    EXPRESSION_DIMENSIONS.filter((dimension) => !dimension.endsWith('Shape') && !dimension.startsWith('imprecision')),
);

/** The factors that leave out what is as it is. */
const factorsOf = (factor: (dimension: ExpressionDimension) => number): ExaggerationFactors =>
    Object.fromEntries(
        EXPRESSION_DIMENSIONS.flatMap((dimension) => {
            const f = factor(dimension);
            return f === 1 ? [] : [[dimension, f]];
        }),
    );

/** Text as a pattern that matches it. */
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Replace the first `old` in `text` by `by`, as written: a `$` in it is no pattern. */
const replaced = (text: string, old: string, by: string) => text.replace(old, () => by);

/** An element of an MPM by its xml:id, its start tag as written; null where it has none. */
const tagOf = (mpm: string, id: string): string | null =>
    new RegExp(`<[A-Za-z][\\w.-]*\\b[^>]*\\sxml:id="${escaped(id)}"[^>]*>`).exec(mpm)?.[0] ?? null;

/** A definition in an MPM's header by its name, the whole of it as written; null where it has none. */
const definitionOf = (mpm: string, name: string): string | null =>
    new RegExp(`<(\\w+Def)\\b[^>]*\\sname="${escaped(name)}"[^>]*?(?:/>|>[\\s\\S]*?</\\1>)`).exec(mpm)?.[0] ?? null;

/** The definition a start tag refers to; null where it refers to none. */
const nameRefOf = (tag: string): string | null => /\sname\.ref="([^"]*)"/.exec(tag)?.[1] ?? null;

/**
 * The MPM with a definition of its own for each named instruction that refers to one (an
 * arpeggio's spread, an articulation's length, an accentuation's pattern), a copy beside the one it
 * shares, so that what is exaggerated of the named is theirs alone.
 */
const ownDefinitions = (mpm: string, ids: readonly string[]): string => {
    let text = mpm;
    for (const id of ids) {
        const tag = tagOf(text, id);
        const name = tag === null ? null : nameRefOf(tag);
        const definition = name === null ? null : definitionOf(text, name);
        if (tag === null || name === null || definition === null) continue;
        const own = `${name}.${id}`;
        text = replaced(text, definition, definition + replaced(definition, `name="${name}"`, `name="${own}"`));
        text = replaced(text, tag, replaced(tag, `name.ref="${name}"`, `name.ref="${own}"`));
    }
    return text;
};

/** `into` with the named instructions, and their own definitions, as `from` has them. */
const takenOver = (into: string, from: string, ids: readonly string[]): string => {
    let text = into;
    for (const id of ids) {
        const [tag, now] = [tagOf(from, id), tagOf(text, id)];
        if (tag === null || now === null) continue;
        text = replaced(text, now, tag);
        const name = nameRefOf(tag);
        const [definition, was] = name === null ? [null, null] : [definitionOf(from, name), definitionOf(text, name)];
        if (definition !== null && was !== null) text = replaced(text, was, definition);
    }
    return text;
};

/** `mpm` with the instructions `ids` exaggerated by `factor` and every other one held back to `attenuation`. */
const emphasize = (mpm: string, ids: readonly string[], factor: number, attenuation: number) => {
    const plain = { mpm, spared: [] as string[] };
    const present = ids.filter((id) => mpm.includes(`xml:id="${id}"`));
    if (present.length === 0) return plain;
    let spared: readonly ExpressionDimension[];
    try {
        // What the ids govern, nothing held back yet.
        spared = spotlightMpm(mpm, { ids: present, attenuation: 1 }).spared;
    } catch {
        // An id that governs no dimension, a definition or a style switch: nothing to bring out.
        return plain;
    }
    const base = clamp(factor, 1, 1.9);
    const held = clamp(attenuation, NOTHING, 1);
    if (base === 1 && held === 1) return { mpm, spared: [...spared] };
    // An arpeggio's swell from its first note to its last is so many steps of velocity, not a share
    // of the loudness: where that is held back, the swell is held back as far.
    const follows = (dimension: ExpressionDimension) => dimension === 'ornamentDynamics' && !spared.includes('dynamics');
    const separate = ownDefinitions(mpm, present);
    // Each dimension held back toward one level around the performance's own (`global`): a tempo
    // held back to nothing is one tempo, a loudness one loudness.
    const brought = exaggerateMpm(separate, {
        factors: factorsOf((dimension) =>
            !spared.includes(dimension) || follows(dimension) ? held : EXAGGERATED.has(dimension) ? base : 1,
        ),
        scope: 'global',
    }).mpm;
    const back = held === 1 ? separate : exaggerateMpm(separate, { factors: factorsOf(() => held), scope: 'global' }).mpm;
    return { mpm: takenOver(back, brought, present), spared: [...spared] };
};

/**
 * The rendering of a run with the instructions `ids` exaggerated by `factor` (1 to 1.9) and every
 * other instruction held back to `attenuation` (0, nothing of it, to 1). Ids the MPM does not hold are passed over.
 *
 * @param run the `mpm` and the `score` of the `DescriptionRun` the instructions belong to.
 */
export const bringOut = (
    run: { mpm: string; score: string },
    ids: readonly string[],
    factor: number,
    attenuation: number,
): BroughtOut => {
    const emphasized = silently(() => emphasize(run.mpm, ids, factor, attenuation));
    const { notes, pedals } = perform(run.score, emphasized.mpm);
    // The renderer states each move several times over, and in every part.
    const moves = new Map(
        pedals
            .filter((move) => move.kind === 'sustain')
            .map(({ ms, value }) => [`${ms} ${value}`, { ms, value }]),
    );
    return {
        notes,
        pedal: [...moves.values()].sort((a, b) => a.ms - b.ms),
        spared: emphasized.spared,
    };
};
