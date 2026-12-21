/**
 * The fitted steps: what one writes, what it makes, and what it is answerable for.
 */
import { describe, expect, it } from 'vitest';
import { Alignment, type AlignedNote } from '../../../src/fitting/alignment';
import { fitTempo } from '../../../src/fitting/description/steps';
import { changedIds, createMpm, exportMPM } from '../../../src/fitting/instructions/index';
import { InsertTempo } from '../../../src/fitting/transformers/index';

/** A quarter every second. */
const note = (id: string, date: number): AlignedNote =>
    ({
        'xml:id': id,
        part: 1,
        date,
        duration: 720,
        'midi.pitch': 60,
        'milliseconds.date': (date / 720) * 1000,
        'milliseconds.date.end': (date / 720) * 1000 + 500,
        velocity: 40,
    }) as AlignedNote;

describe('fitTempo', () => {
    /**
     * Five beats a second apart, and a tempo standing inside the beats to be fitted:
     * `InsertTempo` removes it and restates the tempo in force at the end.
     */
    const ground = () => {
        const msm = new Alignment(
            [0, 720, 1440, 2160, 2880].map((date) => note(`n${date}`, date)),
            [],
        );
        const mpm = createMpm();
        InsertTempo.run(
            { scope: 'global', from: 720, to: 2880, bpm: 90, beatLength: 0.25 },
            msm,
            mpm,
        );
        return { msm, mpm };
    };
    const options = {
        scope: 'global',
        from: 0,
        to: 1440,
        beatLength: 0.25,
        shape: 'steady',
    } as const;

    it('is answerable for the tempo it fitted, not for the one its call wrote back at its end', () => {
        const { msm, mpm } = ground();
        const before = mpm.record;
        const { restored } = fitTempo(options, msm, mpm);

        expect(exportMPM(mpm)).toContain(
            '<tempo date="1440" bpm="90" beatLength="0.25" xml:id="tempo_1440"',
        );
        expect(restored).toEqual(['tempo_1440']);
        // As `runCall` counts what a call is answerable for: what it changed, less what it disowns.
        expect(changedIds(before, mpm.record).filter((id) => !restored.includes(id))).toEqual([
            'tempo_0',
        ]);
    });

    it('makes the plain call it fitted, and says what it read off the recording', () => {
        const { msm, mpm } = ground();
        const { calls, read } = fitTempo(options, msm, mpm);
        expect(calls).toEqual([
            {
                name: 'InsertTempo',
                options: { scope: 'global', from: 0, to: 1440, beatLength: 0.25, bpm: 60 },
            },
        ]);
        expect(read).toMatchObject({ from: 0, to: 1440, bpm: 60, onsets: 2 });
    });
});
