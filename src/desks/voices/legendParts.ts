import type { Alignment } from '../../fitting/alignment';
import type { Voice } from '../../fitting/voices';

export interface LegendPart {
    number: number;
    name: string;
    /** The voices whose {@link Voice.part} is this one: where most of a split voice is. */
    voices: Voice[];
}

/**
 * The parts as the legend shows them: what the chain produced, named by the layout.
 *
 * Read off the notes, so a part the layout names but nothing is in is absent, and a part that
 * only moves filled is present.
 */
export const legendParts = (
    msm: Alignment,
    voices: readonly Voice[],
    names: ReadonlyMap<number, string>,
): LegendPart[] => {
    const rows = new Map(
        [...new Set(msm.allNotes.map((note) => note.part))].map((number): [number, LegendPart] => [
            number,
            { number, name: names.get(number) ?? '', voices: [] },
        ]),
    );

    for (const voice of voices) rows.get(voice.part)?.voices.push(voice);

    return [...rows.values()].sort((a, b) => a.number - b.number);
};
