/**
 * The take's analysis: acoustics, WAV files, movements, the roll, the reading and the inversion,
 * and the calls it is read as, run by the chain.
 */
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { Alignment, type AlignedNote } from '../../../src/fitting/alignment';
import { runFit } from '../../../src/fitting/fit';
import { getInstructions, parseMPM } from '../../../src/fitting/instructions/index';
import { analyse, voicedFrames } from '../../../src/fitting/take/acoustics';
import {
    emptyTracks,
    FRAME_RATE,
    frameOf,
    HOP,
    readBody,
    soundOf,
    type Tracks,
} from '../../../src/fitting/take/body';
import { invert } from '../../../src/fitting/take/inversion';
import { movementsOf, turnsOf, type Movements } from '../../../src/fitting/take/movements';
import { fitDynamics, fitTempo, read, type TakeTiming } from '../../../src/fitting/take/reading';
import { GROUND, playedOf } from '../../../src/fitting/take/played';
import { dateAt, rollOf, sectionOf, timeAt, type Roll } from '../../../src/fitting/take/roll';
import { SAMPLE_RATE } from '../../../src/fitting/take/units';
import { VtlEngine } from '../../../src/fitting/take/vtl/engine';
import type { CreateVtl } from '../../../src/fitting/take/vtl/module';
import { decodeWav, encodeWav, resample } from '../../../src/fitting/take/wav';
import '../../../src/fitting/transformers/Order';
import type { Call } from '../../../src/model/Work';
import { readFileSync } from 'node:fs';
import { loadPublished, type Published } from '../description/published';

const require = createRequire(import.meta.url);
const SPEAKER = '../../../vendor/vocaltractlab/hummer.speaker.xml';
const loadSpeaker = (): string => readFileSync(new URL(SPEAKER, import.meta.url), 'utf8');

/** VocalTractLab as the worker has it, loaded the way Node loads a CommonJS file. */
const loadEngine = async (): Promise<VtlEngine> => {
    const createVtl = require('../../../vendor/vocaltractlab/vtl.cjs') as CreateVtl;
    const module = await createVtl({ print: () => undefined, printErr: () => undefined });
    return new VtlEngine(module, loadSpeaker());
};

/** The published recording, with the reconstruction's corrections of it or with the choice alone. */
let published: Published;
let corrected: Roll;
let recorded: Roll;
beforeAll(() => {
    published = loadPublished();
    corrected = rollOf(playedOf(published.alignment, published.work.provenance));
    recorded = rollOf(playedOf(published.alignment, published.choice));
});

/** A tone of harmonics falling off by 6 dB each, at a pitch and a level that may move. */
function tone(seconds: number, hz: (t: number) => number, amplitude: (t: number) => number): Float32Array {
    const out = new Float32Array(Math.round(seconds * SAMPLE_RATE));
    let phase = 0;
    for (let i = 0; i < out.length; i++) {
        const t = i / SAMPLE_RATE;
        phase += (2 * Math.PI * hz(t)) / SAMPLE_RATE;
        for (let h = 1; h <= 6; h++) out[i] += (amplitude(t) / 2 ** (h - 1)) * Math.sin(h * phase);
    }
    return out;
}

describe('acoustics', () => {
    it('tracks a gliding pitch within 10 cents', () => {
        const sound = analyse(
            tone(
                1.2,
                (t) => 110 * 2 ** t,
                () => 0.2,
            ),
        );
        for (const t of [0.3, 0.6, 0.9]) {
            const cents = 1200 * Math.log2(sound.f0[frameOf(t)] / (110 * 2 ** t));
            expect(Math.abs(cents), `${cents.toFixed(1)} cents off at ${String(t)} s`).toBeLessThan(10);
            expect(sound.periodicity[frameOf(t)]).toBeGreaterThan(0.9);
        }
    });

    it('reads level, voicing and bands', () => {
        const samples = tone(
            1.5,
            () => 150,
            (t) => (t > 0.3 && t < 1.2 ? 0.1 * (t < 0.75 ? 1 : 2) : 0),
        );
        const sound = analyse(samples);
        const voiced = voicedFrames(sound);
        expect(voiced[frameOf(0.1)]).toBe(0);
        expect(voiced[frameOf(0.6)]).toBe(1);
        expect(voiced[frameOf(1.4)]).toBe(0);
        const step = sound.level[frameOf(1)] - sound.level[frameOf(0.5)];
        expect(Math.abs(step - 6.02), `a doubling read as ${step.toFixed(2)} dB`).toBeLessThan(0.2);
        // most of the tone lies in the low band
        expect(sound.low[frameOf(0.6)]).toBeGreaterThan(sound.high[frameOf(0.6)] + 20);
    });
});

describe('WAV files', () => {
    it('round-trip at 16 bits', () => {
        const samples = tone(
            0.1,
            () => 220,
            () => 0.3,
        );
        const back = decodeWav(encodeWav(samples, SAMPLE_RATE));
        expect(back.sampleRate).toBe(SAMPLE_RATE);
        expect(back.samples.length).toBe(samples.length);
        for (let i = 0; i < samples.length; i += 97)
            expect(Math.abs(back.samples[i] - samples[i])).toBeLessThan(1 / 16384);
    });

    it('resample to another rate', () => {
        const samples = tone(
            0.5,
            () => 200,
            () => 0.2,
        );
        const resampled = resample(samples, SAMPLE_RATE, 40000);
        expect(resampled.length).toBe(Math.floor((samples.length * 40000) / SAMPLE_RATE));
    });
});

describe('turnsOf', () => {
    const turns = (values: number[]): string =>
        turnsOf(Float32Array.from(values), 1.5)
            .map((t) => `${t.kind}@${String(t.at)}`)
            .join(' ');

    it('finds alternating extremes prominent on both sides', () => {
        expect(turns([0, 1, 2, 3, 2, 1, 0])).toBe('peak@3');
        expect(turns([0, 0.5, -2, -3, -1, 1, 3, 2.5, 0])).toBe('trough@3 peak@6');
        expect(turns([0, 3, 2.9, 3.1, 0, 2, 0])).toBe('peak@3 trough@4 peak@5');
    });

    it('finds none in a monotone or wavering curve', () => {
        expect(turns([3, 2, 1, 0])).toBe('');
        expect(turns([0, 1, 0.2, 1.1, 0.1, 1])).toBe('');
    });
});

/** Tracks of two phrases with a breath between: a swell, then a fall. */
function twoPhrases(): { tracks: Tracks; voiced: Uint8Array } {
    const n = Math.round(6 * FRAME_RATE);
    const tracks = emptyTracks(n);
    const voiced = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
        const t = i / FRAME_RATE;
        const first = t >= 0.5 && t < 3;
        const second = t >= 3.5 && t < 5.5;
        if (!first && !second) continue;
        voiced[i] = 1;
        tracks.f0[i] = t < 1.8 ? 110 : first ? 147 : 131;
        // the first phrase swells to its middle (1.75 s) by 12 dB and comes back; the second falls by 9
        const db = first ? -12 + 12 * Math.sin((Math.PI * (t - 0.5)) / 2.5) : -9 * ((t - 3.5) / 2);
        tracks.pressure[i] = 7000 * 10 ** (db / 20);
    }
    return { tracks, voiced };
}

describe('movementsOf', () => {
    const { tracks, voiced } = twoPhrases();
    const movements = movementsOf(tracks, voiced);

    it('finds the phrases and the breath between them', () => {
        expect(movements.phrases).toHaveLength(2);
        expect(movements.breaths).toHaveLength(1);
        expect(Math.abs(movements.breaths[0].from - 3)).toBeLessThan(0.02);
        expect(Math.abs(movements.breaths[0].to - 3.5)).toBeLessThan(0.02);
    });

    it('finds the swell, its peak and the fall', () => {
        expect(movements.swells.map((s) => s.kind)).toEqual(['grow', 'shrink', 'shrink']);
        expect(movements.turns).toHaveLength(1);
        expect(movements.turns[0].kind).toBe('peak');
        expect(Math.abs(movements.turns[0].at - 1.75)).toBeLessThan(0.1);
        // a sine's rise makes half of its way in its first third
        expect(movements.swells[0].halfAt).toBeLessThan(0.45);
    });

    it('finds the notes, the second by a slide', () => {
        expect(movements.notes.map((note) => note.onset)).toEqual(['breath', 'slide', 'breath']);
        expect(Math.abs(movements.notes[1].from - 1.8)).toBeLessThan(0.05);
    });

    it('ignores a short pressure dip at a note onset', () => {
        const dipped = { ...tracks, pressure: tracks.pressure.slice() };
        for (let i = frameOf(1.0); i < frameOf(1.08); i++) dipped.pressure[i] *= 0.2;
        expect(movementsOf(dipped, voiced).turns).toHaveLength(1);
    });
});

describe('roll', () => {
    it('is the recording as played, on the take that was chosen', () => {
        expect(corrected.notes).toHaveLength(450);
        expect(corrected.notes[0].onset).toBe(0);
        expect(corrected.notes[0].date).toBe(0);
        expect(corrected.notes.every((n) => n.end > n.onset && n.velocity > 0)).toBe(true);
    });

    it('has an upbeat and 32 bars', () => {
        expect(corrected.bars[0].number).toBe(0);
        expect(corrected.bars[0].length).toBe(720);
        expect(corrected.bars.at(-1)?.number).toBe(32);
        expect(sectionOf(corrected, 1, 4)).toEqual({ firstBar: 1, lastBar: 4, from: 0, to: 12240 });
        expect(sectionOf(corrected, 2, 2).from).toBe(3600);
    });

    it("has the reconstruction's velocity corrections applied, as the chain applies them", () => {
        const at = (r: Roll, date: number): number => r.chords.find((c) => c.date === date)?.velocity ?? NaN;
        // the published MPM's dynamics begin at these values (mpm/performance.mpm); the
        // velocities are not mapped, so where nothing corrects a chord it is as recorded
        expect(at(recorded, 0)).toBe(41);
        expect(at(corrected, 0)).toBe(41);
        expect(at(corrected, 2520)).toBe(36);
        // a spread chord counts as its loudest note: 41, 35 and 75, the loudness R1.1 gives it
        expect(at(recorded, 4320)).toBe(75);
        expect(at(corrected, 4320)).toBe(75);
        // the four notes at 1440, 35 as recorded, taken down by five steps
        expect(at(recorded, 1440)).toBe(35);
        expect(at(corrected, 1440)).toBe(30);
    });

    it('converts between score dates and times', () => {
        for (const date of [0, 1000, 5000, 40000])
            expect(Math.abs(dateAt(corrected, timeAt(corrected, date)) - date)).toBeLessThan(1e-6);
        expect(timeAt(corrected, corrected.chords[3].date)).toBe(corrected.chords[3].first);
    });

    it('refuses a recording on more than one reading', () => {
        expect(() => rollOf(playedOf(published.alignment, []))).toThrow(/more than one reading/);
    });
});

describe('fitTempo', () => {
    it('fits a constant tempo', () => {
        const points = [0, 720, 1440, 2160].map((date) => ({ date, time: date / 720 }));
        const tempo = fitTempo(points, 0, 2160, 0.25);
        expect(tempo?.transitionTo).toBeUndefined();
        expect(tempo?.bpm).toBeCloseTo(60, 6);
    });

    it('fits a slowing tempo', () => {
        // beats of 1, 1.1, 1.25, 1.45 s
        const times = [0, 1, 2.1, 3.35, 4.8];
        const tempo = fitTempo(
            times.map((time, i) => ({ date: i * 720, time })),
            0,
            2880,
            0.25,
        );
        expect(tempo?.transitionTo).toBeDefined();
        expect(tempo?.bpm).toBeGreaterThan(58);
        expect(tempo?.transitionTo).toBeLessThan(45);
    });
});

describe('fitDynamics', () => {
    it('is constant for one point and linear for two', () => {
        expect(fitDynamics([{ date: 0, velocity: 30 }])).toEqual({ date: 0, endDate: 0, volume: 30 });
        expect(
            fitDynamics([
                { date: 0, velocity: 30 },
                { date: 720, velocity: 40 },
            ]),
        ).toEqual({ date: 0, endDate: 720, volume: 30, transitionTo: 40, curvature: 0.5, protraction: 0 });
    });

    it('bends to points off the line, deterministically', () => {
        // most of the way up within the first quarter of the stretch
        const points = [0, 180, 360, 720, 1440].map((date, i) => ({ date, velocity: [20, 32, 37, 39, 40][i] }));
        const bent = fitDynamics(points);
        expect(bent?.curvature).toBeDefined();
        expect(bent?.curvature !== 0.5 || bent.protraction !== 0).toBe(true);
        expect(fitDynamics(points)).toEqual(bent);
    });
});

/**
 * A take of bars 1 to 4 made up: it begins half a second before the roll; the voice swells over
 * the first bar to its middle, breathes at the second bar's downbeat and falls through the
 * others; every quarter is tapped 40 ms early, a spread chord on its last note.
 */
const madeUp = (roll: Roll) => {
    const section = sectionOf(roll, 1, 4);
    const start = -0.5;
    const downbeat = timeAt(roll, 3600);
    const end = timeAt(roll, section.to);
    const n = frameOf(end - start + 0.5);
    const tracks = emptyTracks(n);
    const voiced = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
        const t = i / FRAME_RATE + start;
        const first = t >= 0 && t < downbeat - 0.3;
        if (!first && !(t >= downbeat && t < end)) continue;
        voiced[i] = 1;
        const db = first
            ? -10 + 10 * Math.sin((Math.PI * t) / (downbeat - 0.3))
            : -8 * ((t - downbeat) / (end - downbeat));
        tracks.pressure[i] = 7000 * 10 ** (db / 20);
    }
    const movements: Movements = movementsOf(tracks, voiced);
    const beats = Array.from({ length: 16 }, (_, k) => 720 + k * 720).filter((date) => date < section.to);
    const taps = beats.map((date) => {
        const chord = roll.chords.find((c) => c.date === date);
        return (chord ? chord.last : timeAt(roll, date)) - 0.04 - start;
    });
    const timing: TakeTiming = { section, start, taps, pulse: 720 };
    return { section, start, n, movements, taps, timing };
};

describe('read', () => {
    let take: ReturnType<typeof madeUp>;
    let reading: ReturnType<typeof read>;
    beforeAll(() => {
        take = madeUp(corrected);
        let count = 0;
        reading = read(corrected, take.timing, take.movements, { id: () => `call-${String(++count)}` });
    });

    it("reads the tapper's lead and the beats tapped where no note sounds", () => {
        expect(Math.abs(reading.tapLead + 0.04)).toBeLessThan(0.005);
        expect(reading.silentOnsets.map((s) => s.date)).toEqual([2160, 5040]);
        expect(reading.tapLeadFrom).toBe('take');
        expect(Math.abs(reading.silentOnsets[0].onset - timeAt(corrected, 2160))).toBeLessThan(0.005);
    });

    it("uses an earlier take's lead when this one cannot tell", () => {
        const short: TakeTiming = { ...take.timing, section: sectionOf(corrected, 1, 1), taps: take.taps.slice(0, 4) };
        expect(read(corrected, short, take.movements).tapLeadFrom).toBe('none');
        const told = read(corrected, short, take.movements, { tapLead: -0.04 });
        expect(told.tapLeadFrom).toBe('earlier');
        expect(told.tapLead).toBe(-0.04);
    });

    it('places spread chords by the taps', () => {
        const tapped = reading.spreads.filter((s) => s.position !== null);
        expect(tapped.length).toBeGreaterThanOrEqual(3);
        expect(tapped.every((s) => s.placement === 'before-beat')).toBe(true);
    });

    it('sets boundaries at turns and breaths', () => {
        expect(reading.boundaries.map((b) => b.kind)).toEqual(['start', 'peak', 'breath', 'end']);
        expect(reading.boundaries[2].date).toBe(3600);
        expect(reading.gestures.map((g) => g.kind)).toEqual(['grow', 'shrink', 'shrink']);
    });

    it('writes a tempo and a dynamics call per gesture', () => {
        const of = (name: string): string[] =>
            reading.calls.filter((c) => c.name === name).map((c) => `${String(c.range.from)}-${String(c.range.to)}`);
        expect(of('InsertTempo')).toEqual(of('InsertDynamics'));
        expect(of('InsertTempo')).toHaveLength(3);
        const tempo = reading.calls.find((c) => c.name === 'InsertTempo');
        expect(Object.keys(tempo?.options ?? {}).sort().slice(0, 3)).toEqual(['beatLength', 'bpm', 'from']);
        expect(new Set(reading.calls.map((c) => c.id)).size).toBe(reading.calls.length);
    });

    it('samples the fitted curves and places each spread beat within its chord', () => {
        expect(reading.fitted.tempo).toHaveLength(3);
        expect(reading.fitted.dynamics).toHaveLength(3);
        for (const curve of [...reading.fitted.tempo, ...reading.fitted.dynamics]) {
            expect(curve.points.every((p) => Number.isFinite(p.time) && Number.isFinite(p.value))).toBe(true);
            expect(curve.points.every((p, i) => i === 0 || p.time >= curve.points[i - 1].time)).toBe(true);
        }
        expect(reading.clock.every((p, i) => i === 0 || p.date > reading.clock[i - 1].date)).toBe(true);
        for (const s of reading.spreads) {
            expect(s.beat).toBeGreaterThanOrEqual(s.first);
            expect(s.beat).toBeLessThanOrEqual(s.last);
        }
    });

    it('gives a boundary a dynamics value where the voice is silent', () => {
        // nothing but a boundary at a silent beat: the voice breathes through the first bar's third beat
        const silent = movementsOf(emptyTracks(take.n), new Uint8Array(take.n));
        const marked: Movements = {
            ...silent,
            turns: [{ at: timeAt(corrected, 2160) - take.start, kind: 'peak', db: 0 }],
        };
        const told = read(corrected, take.timing, marked);
        expect(told.betweens.map((v) => [v.date, v.voiced])).toEqual([[2160, false]]);
        expect(told.betweens[0].velocity).toBe(Math.max(1, Math.round(told.betweens[0].line)));
    });

    it('reads the swell between the notes as a dynamics guide', () => {
        const guides = reading.calls
            .filter((c) => c.name === 'InsertDynamics')
            .flatMap((c) => [...(c.options['guides'] as Map<number, number>)]);
        // the first bar's third beat has no note (2160), and the voice is at its fullest about there
        const at = guides.find(([date]) => date === 2160);
        expect(at, 'a value at the silent beat').toBeDefined();
        const before = corrected.chords.findLast((c) => c.date < 2160);
        const after = corrected.chords.find((c) => c.date > 2160);
        expect(at?.[1]).toBeGreaterThan(Math.max(before?.velocity ?? Infinity, after?.velocity ?? Infinity));
    });

    it('is calls the chain runs, each writing into the bars hummed', () => {
        const provenance: Call[] = [...published.work.provenance.filter((c) => GROUND.has(c.name)), ...reading.calls];
        const work = { ...published.work, provenance };
        const result = runFit(work, published.alignment.deepClone());
        const outcomes = new Map(result.outcomes.map((o) => [o.id, o]));
        for (const call of reading.calls) {
            const outcome = outcomes.get(call.id);
            expect(outcome?.elements.length ?? 0, `${call.name} ${call.id} wrote nothing`).toBeGreaterThan(0);
        }
        const tempos = getInstructions(parseMPM(result.mpm), 'tempo').map((t) => t.date);
        for (const call of reading.calls.filter((c) => c.name === 'InsertTempo'))
            expect(tempos).toContain(call.range.from);
    });
});

describe('invert', () => {
    it('recovers the tracks of a voice the model sang', async () => {
        const engine = await loadEngine();
        const body = readBody(loadSpeaker());
        const n = Math.round(2.4 * FRAME_RATE);
        const truth = emptyTracks(n);
        for (let i = 0; i < n; i++) {
            const t = i / FRAME_RATE;
            const sounding = t >= 0.2 && t < 2.2;
            truth.f0[i] = t < 1.2 ? 120 : 150;
            truth.pressure[i] = sounding ? 3000 + 5000 * Math.sin((Math.PI * (t - 0.2)) / 2) : 0;
            truth.adduction[i] = 0.3 + 0.3 * (t / 2.4);
            truth.opening[i] = t > 1.3 && t < 2 ? 0.4 * Math.sin((Math.PI * (t - 1.3)) / 0.7) : 0;
        }
        const sound = soundOf(engine, body, truth);
        expect(sound.length).toBe(n * HOP);
        const { tracks, voiced, misfits } = invert(engine, body, sound, { equalize: false, anchor: 7800 });
        expect(misfits.at(-1)?.level ?? Infinity, 'the copy lies on the voice in level').toBeLessThan(0.5);
        const off = { pressure: 0, adduction: 0, opening: 0, cents: 0 };
        let count = 0;
        for (let i = frameOf(0.4); i < frameOf(2.1); i++) {
            if (!voiced[i]) continue;
            off.pressure += Math.abs(20 * Math.log10(tracks.pressure[i] / truth.pressure[i]));
            off.adduction += Math.abs(tracks.adduction[i] - truth.adduction[i]);
            off.opening += Math.abs(tracks.opening[i] - truth.opening[i]);
            off.cents += Math.abs(1200 * Math.log2(tracks.f0[i] / truth.f0[i]));
            count++;
        }
        expect(count).toBeGreaterThan(300);
        expect(off.pressure / count, 'the lungs off, dB').toBeLessThan(1.5);
        // the folds are the least certain: their band is faint, and the lips colour it as they part
        expect(off.adduction / count, 'the folds off').toBeLessThan(0.3);
        expect(off.opening / count, 'the lips off').toBeLessThan(0.08);
        expect(off.cents / count, 'the pitch off, cents').toBeLessThan(25);
    }, 60000);
});

/** A one-voice roll in 4/4: a note at each date, sounding at the time given. */
function smallRoll(notes: readonly { date: number; time: number; velocity?: number }[]): Roll {
    const aligned = notes.map(
        (n, i) =>
            ({
                'xml:id': `n${String(i)}`,
                part: 1,
                date: n.date,
                duration: 360,
                'midi.pitch': 60,
                'milliseconds.date': n.time * 1000,
                'milliseconds.date.end': n.time * 1000 + 300,
                velocity: n.velocity ?? 40,
            }) as AlignedNote,
    );
    return rollOf(new Alignment(aligned, [{ date: 0, numerator: 4, denominator: 4 }]));
}

describe('rubato and accents', () => {
    // two bars at 60 beats a minute; within each beat the eighth comes late or early by a power
    const intensity = 1.3;
    const eighth = 0.5 ** intensity;
    const dates = Array.from({ length: 17 }, (_, k) => k * 360);
    const roll = smallRoll(
        dates.map((date, k) => ({
            date,
            time: Math.floor(k / 2) + (k % 2 ? eighth : 0),
            // louder on the beats than between them, about a level that does not move
            velocity: k % 2 ? 36 : 44,
        })),
    );
    const section = sectionOf(roll, 1, 2);
    const silent = movementsOf(emptyTracks(10), new Uint8Array(10));
    const reading = read(roll, { section, start: 0, taps: [], pulse: 720 }, silent);

    it('reads a rubato over each beat', () => {
        expect(reading.instructions.tempo).toHaveLength(1);
        expect(reading.instructions.tempo[0].bpm).toBeCloseTo(60, 2);
        expect(reading.rubatos).toHaveLength(8);
        for (const r of reading.rubatos) expect(r.intensity).toBeCloseTo(intensity, 2);
    });

    it('reads accents against the dynamics curve', () => {
        expect(reading.accents).toHaveLength(1);
        const [accents] = reading.accents;
        expect(accents.scale).toBeCloseTo(8, 2);
        // the first chord lies on the curve, which begins there; the others under it and on it in turn
        expect(accents.values.slice(0, 4).map((v) => Math.round(v.value))).toEqual([0, -1, 0, -1]);
    });

    it('writes rubato and accentuation calls', () => {
        expect(reading.calls.filter((c) => c.name === 'InsertRubato')).toHaveLength(8);
        expect(reading.calls.find((c) => c.name === 'InsertRubato')?.options).toEqual({
            scope: 'global',
            date: 0,
            length: 720,
        });
        expect(reading.calls.filter((c) => c.name === 'InsertMetricalAccentuation')).toHaveLength(1);
    });
});
