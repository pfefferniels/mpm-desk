/**
 * Comparative listening: a passage played in one version, another taken up where it is, the loop,
 * and what plays while the desk changes under it.
 *
 * Against the rig of `test/fakePiano`, whose transport only moves when it is told to. Nothing here
 * is heard: what is checked is what was scheduled, and which version each note sounded in.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MidiFile } from 'midifile-ts';
import { addAbsoluteTime } from 'react-pianosound';
import { midiFileOf } from '../../performance/buildMidiFile';
import { createFakePiano } from '../../test/fakePiano';
import type { CompareInput } from './player';
import { useComparePlayback } from './useComparePlayback';
import type { HeardNote, Version } from './versions';

let rig = createFakePiano();
type RigPiano = ReturnType<typeof rig.usePiano>;

/** Whether the samples are still coming, and the presses waiting for them; see `performance/piano`. */
const samples = { loading: false, waiting: new Set<(piano: RigPiano) => void>() };

vi.mock('../../performance/piano', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../performance/piano')>()),
    usePiano: () =>
        samples.loading ? { ...rig.usePiano(), status: 'loading', play: () => null } : rig.usePiano(),
    whenSamplesArrive: (start: (piano: RigPiano) => void) => {
        if (!samples.loading) return null;
        samples.waiting.add(start);
        return () => {
            samples.waiting.delete(start);
        };
    },
}));

/** Six quarters over two bars of 4/4, at 720 ticks to the quarter. */
const DATES = [0, 720, 1440, 2160, 2880, 3600];
const PITCHES = [60, 62, 64, 65, 67, 69];

/** One version of the six: struck every `beatMs`, from `startMs` on, at `velocity`. */
const version = (key: string, startMs: number, beatMs: number, velocity: number, more: Partial<Version> = {}): Version => ({
    key,
    label: key,
    title: `version ${key}`,
    notes: DATES.map(
        (date, i): HeardNote => ({
            id: `n${String(i + 1)}`,
            date,
            pitch: PITCHES[i],
            onsetMs: startMs + i * beatMs,
            offsetMs: startMs + i * beatMs + 400,
            velocity,
        }),
    ),
    pedals: [],
    ...more,
});

/** Two readings on two clocks: B's roll begins five seconds in, and plays a little slower. */
const A = version('A', 0, 500, 60);
const B = version('B', 5000, 600, 90);

const sounded: string[] = [];

const mount = (given: Partial<CompareInput> = {}) => {
    let input: CompareInput = {
        versions: [A, B],
        passage: null,
        onNote: (id, key) => sounded.push(`${id} ${key}`),
        ...given,
    };
    const hook = renderHook(() => useComparePlayback(input));
    return {
        playback: hook.result,
        set: (next: Partial<CompareInput>) => {
            input = { ...input, ...next };
            act(() => hook.rerender());
        },
    };
};

/** Lets the transport run on to `seconds`, and a frame pass for the player to look. */
const runTo = (seconds: number) =>
    act(() => {
        rig.transport.advanceTo(seconds);
        vi.advanceTimersByTime(20);
    });

/** The keys a file strikes, in order: `ms pitch velocity`. */
const keys = (file: MidiFile) =>
    addAbsoluteTime(file).flatMap((event) =>
        event.type === 'channel' && event.subtype === 'noteOn'
            ? [`${String(event.abs)} ${String(event.noteNumber)} ${String(event.velocity)}`]
            : [],
    );

beforeEach(() => {
    vi.useFakeTimers();
    rig = createFakePiano();
    samples.loading = false;
    samples.waiting.clear();
    sounded.length = 0;
});

afterEach(() => {
    vi.useRealTimers();
});

describe('playing a passage', () => {
    it('hears the first version until another is chosen, from a little before its first note', () => {
        const { playback } = mount();
        expect(playback.current.heard).toBe('A');
        act(() => playback.current.toggle());

        expect(playback.current.playing).toBe(true);
        expect(keys(rig.played[0])).toEqual([
            '60 60 60',
            '560 62 60',
            '1060 64 60',
            '1560 65 60',
            '2060 67 60',
            '2560 69 60',
        ]);
    });

    it('starts in the version the desk names, where it can be heard', () => {
        expect(mount({ initial: 'B' }).playback.current.heard).toBe('B');
        expect(
            mount({ initial: 'B', versions: [A, { ...B, unavailable: 'not yet' }] }).playback.current.heard,
        ).toBe('A');
    });

    it('plays the bars selected on the version’s own clock', () => {
        const { playback } = mount({ passage: { from: 2880, to: 5760 }, initial: 'B' });
        act(() => playback.current.toggle());
        // n5 and n6, struck at 7400 and 8000 ms of B's roll.
        expect(keys(rig.played[0])).toEqual(['60 67 90', '660 69 90']);
        expect(playback.current.playingPassage).toEqual({ from: 2880, to: 5760 });
    });

    it('stops by itself once the passage has died away', () => {
        const { playback } = mount();
        act(() => playback.current.toggle());
        // The last release is at 2960 ms of the file; the transport runs on a little after it.
        runTo(3.4);
        expect(playback.current.playing).toBe(true);
        runTo(3.8);
        expect(playback.current.playing).toBe(false);
        expect(rig.transport.state).toBe('stopped');
        expect(rig.played).toHaveLength(1);
    });
});

describe('changing the version while it plays', () => {
    it('goes on from the next note in the other version, on its own clock, without starting again', () => {
        const { playback } = mount();
        act(() => playback.current.toggle());
        runTo(1.2);
        act(() => playback.current.hear('B'));
        runTo(4);

        expect(playback.current.heard).toBe('B');
        expect(rig.played).toHaveLength(1);
        expect(rig.splices).toHaveLength(1);
        expect(sounded).toEqual(['n1 A', 'n2 A', 'n3 A', 'n4 B', 'n5 B', 'n6 B']);
        // Glued where A would have struck n4, and B's own spacing from there.
        const struck = rig.piano.actions.filter((action) => action.type === 'keyDown').map((action) => action.time);
        expect(struck[3]).toBeCloseTo(1.56, 2);
        expect(struck[4] - struck[3]).toBeCloseTo(0.6, 2);
    });

    it('plays on to the end of the passage in the version it was changed to', () => {
        const { playback } = mount();
        act(() => playback.current.toggle());
        runTo(1.2);
        act(() => playback.current.hear('B'));
        // B's n4 is glued in at 1.56 s, and its last release comes 1600 ms after: the passage dies
        // away at 3.86 s with the tail, where A's would have at 3.66 s.
        runTo(3.75);
        expect(playback.current.playing).toBe(true);
        runTo(3.95);
        expect(playback.current.playing).toBe(false);
    });

    it('starts again at the next note on a piano that cannot be glued into', () => {
        rig = createFakePiano({ canSplice: false });
        const { playback } = mount();
        act(() => playback.current.toggle());
        runTo(1.2);
        act(() => playback.current.hear('B'));

        expect(rig.played).toHaveLength(2);
        expect(keys(rig.played[1])).toEqual(['0 65 90', '600 67 90', '1200 69 90']);
    });

    it('refuses a version that cannot be heard', () => {
        const { playback } = mount({ versions: [A, { ...B, unavailable: 'not yet' }] });
        act(() => playback.current.hear('B'));
        expect(playback.current.heard).toBe('A');
    });

    it('falls back to the nearest version before it when the one heard can no longer be', () => {
        const C = version('C', 0, 500, 30);
        const { playback, set } = mount({ versions: [A, B, C], initial: 'C' });
        set({ versions: [A, B, { ...C, unavailable: 'gone' }] });
        expect(playback.current.heard).toBe('B');
    });
});

describe('the loop', () => {
    it('plays the passage again once it has died away, in the version heard then', () => {
        const { playback } = mount();
        act(() => playback.current.setLooping(true));
        act(() => playback.current.toggle());
        runTo(2.8);
        act(() => playback.current.hear('B'));
        runTo(4.5);

        expect(rig.played).toHaveLength(2);
        expect(keys(rig.played[1])[0]).toBe('60 60 90');
        expect(playback.current.playing).toBe(true);
    });

    it('holds the passage while it plays: a new selection is played at the next turn, none keeps it', () => {
        const bar2 = { from: 2880, to: 5760 };
        const bar1 = { from: 0, to: 2880 };
        const { playback, set } = mount({ passage: bar2 });
        act(() => playback.current.setLooping(true));
        act(() => playback.current.toggle());

        set({ passage: null });
        expect(playback.current.playingPassage).toEqual(bar2);
        runTo(2);
        expect(keys(rig.played[1])).toEqual(['60 67 60', '560 69 60']);

        set({ passage: bar1 });
        runTo(4);
        expect(keys(rig.played[2]).map((key) => key.split(' ')[1])).toEqual(['60', '62', '64', '65', '67']);
        expect(playback.current.playingPassage).toEqual(bar1);
    });
});

describe('what plays while the desk changes', () => {
    it('glues in the notes of the version heard when they change, a moment later', () => {
        const { playback, set } = mount();
        act(() => playback.current.toggle());
        runTo(0.7);
        set({ versions: [version('A', 0, 500, 100), B] });
        expect(rig.splices).toHaveLength(0);
        act(() => vi.advanceTimersByTime(150));
        expect(rig.splices).toHaveLength(1);

        runTo(3);
        expect(rig.piano.held.size + rig.piano.sustained.size).toBe(0);
        expect(sounded.filter((note) => note.endsWith(' A'))).toHaveLength(6);
    });

    it('does nothing when the versions are the same notes over again', () => {
        const { playback, set } = mount();
        act(() => playback.current.toggle());
        set({ versions: [{ ...A }, { ...B }] });
        act(() => vi.advanceTimersByTime(150));
        expect(rig.splices).toHaveLength(0);
    });

    it('lets go of the piano without stopping it when something else plays on it', () => {
        const { playback } = mount();
        act(() => playback.current.toggle());
        const other = midiFileOf([{ id: 'x', pitch: 40, onsetMs: 0, offsetMs: 100, velocity: 50 }]);
        act(() => {
            rig.usePiano().play(other);
        });
        runTo(0.1);

        expect(playback.current.playing).toBe(false);
        expect(rig.transport.state).toBe('started');
    });

    it('silences the document’s transport before it plays', () => {
        const silence = vi.fn();
        const { playback } = mount({ silence });
        act(() => playback.current.toggle());
        expect(silence).toHaveBeenCalledTimes(1);
    });
});

describe('waiting for the samples', () => {
    it('starts by itself once they are here, in the version heard by then', () => {
        samples.loading = true;
        const { playback } = mount();
        act(() => playback.current.toggle());
        expect(playback.current.pending).toBe(true);
        act(() => playback.current.hear('B'));

        act(() => {
            samples.loading = false;
            for (const start of [...samples.waiting]) start(rig.usePiano());
            samples.waiting.clear();
        });

        expect(playback.current.pending).toBe(false);
        expect(playback.current.playing).toBe(true);
        expect(keys(rig.played[0])[0]).toBe('60 60 90');
    });

    it('is called off by stop', () => {
        samples.loading = true;
        const { playback } = mount();
        act(() => playback.current.toggle());
        act(() => playback.current.toggle());
        expect(playback.current.pending).toBe(false);
        expect(samples.waiting.size).toBe(0);
    });
});
