import { useCallback, useState } from 'react';
import type { AlignedNote, Alignment } from '../../fitting/alignment';
import { usePiano } from '../../performance/piano';
import { asMIDI } from '../../utils/utils';
import type { Scope } from '../DeskProps';

/** A note as `asMIDI` takes it: one without `milliseconds.*` sounds at its score date. */
export type Playable = Parameters<typeof asMIDI>[0][number];

/**
 * The piano, for a desk to audition a few notes on: each audition takes the place of the one
 * before. `onDate` hears the score date of each note as it is struck.
 */
export const useAudition = () => {
    const { play, stop } = usePiano();
    const hear = useCallback(
        (notes: readonly Playable[], onDate?: (date: number) => void) => {
            const midi = asMIDI([...notes]);
            if (!midi) return;
            stop();
            play(
                midi,
                onDate &&
                    ((event) => {
                        if (event.type === 'meta' && event.subtype === 'text') onDate(Number(event.text));
                    }),
            );
        },
        [play, stop],
    );
    return { hear, stop };
};

/**
 * Auditions of `msm`'s notes in `part` at their score dates rather than as played, and the date
 * last struck.
 *
 * @param velocityOf what a note sounds at; absent, its recorded velocity
 */
export const useNotatedAudition = (
    msm: Alignment,
    part: Scope,
    velocityOf: (note: AlignedNote) => number = (note) => note.velocity,
) => {
    const { hear } = useAudition();
    const [played, setPlayed] = useState<number>();

    /** Sounds the notes from `from` up to `to`, or to the end; of them only `only`, where given. */
    const play = (from: number, to?: number, only?: readonly string[]) =>
        hear(
            msm
                .in(part)
                .notes()
                .filter(
                    (note) =>
                        note.date >= from &&
                        (to === undefined || note.date < to) &&
                        (!only || only.includes(note['xml:id'])),
                )
                .map((note) => ({
                    ...note,
                    'milliseconds.date': undefined,
                    'milliseconds.date.end': undefined,
                    velocity: velocityOf(note),
                })),
            setPlayed,
        );

    return { played, play };
};
