/**
 * The take desk's sound: the bars of the roll played on a sampled piano, a voice played over them,
 * and the microphone recorded, all on one audio context.
 *
 * Not the Desk's own piano. A take is the voice set against what was heard while it was sung, to
 * the millisecond, so the playing and the recording have to be stamped by one clock; the Desk's
 * piano schedules on Tone's transport, some way ahead of what it says it has reached. This plays
 * the same samples (`@tonejs/piano`'s Salamander grand, which the browser has cached once the
 * Desk's piano has played) straight onto the context the microphone is recorded on.
 */
import { SAMPLE_RATE, type Midi, type Seconds } from '../../fitting/take/units';
import type { Press, Roll } from '../../fitting/take/roll';
import { resample } from '../../fitting/take/wav';
import { Recorder } from './capture';

/** A note as the sampler plays it: the key, held on by the sustain pedal. */
export interface HeldNote {
    readonly on: Seconds;
    readonly duration: Seconds;
    readonly pitch: Midi;
    readonly velocity: Midi;
}

/** The shortest a sampled note sounds, and how long a note held to the end rings on. */
const MIN_HELD: Seconds = 0.3;
const RING_ON: Seconds = 0.6;

/** The roll's notes as the sampler plays them: at least `MIN_HELD`, and held while the sustain pedal is down. */
export function heldNotes(roll: Roll): HeldNote[] {
    const sustain = roll.presses.filter((p: Press) => p.kind === 'sustain');
    const lastOff = Math.max(...roll.notes.map((n) => n.end));
    return roll.notes
        .map((n): HeldNote => {
            let off = Math.max(n.end, n.onset + MIN_HELD);
            const press = sustain.find((p) => p.onset <= off && off < p.end);
            if (press) off = Number.isFinite(press.end) ? press.end : lastOff + RING_ON;
            return { on: n.onset, duration: off - n.onset, pitch: n.pitch, velocity: n.velocity };
        })
        .sort((a, b) => a.on - b.on);
}

/** Where `@tonejs/piano` fetches its samples from, and what it holds: every third semitone, three layers. */
const SAMPLES = 'https://tambien.github.io/Piano/audio/';
const BASES = Array.from({ length: 30 }, (_, k) => 21 + 3 * k);
/** The velocity layers the Desk's piano loads (`PIANO_VELOCITIES`, 3), of Salamander's 16. */
const LAYERS = [1, 7, 15] as const;
const NAMES = ['C', 'Cs', 'D', 'Ds', 'E', 'F', 'Fs', 'G', 'Gs', 'A', 'As', 'B'];
const fileOf = (midi: number, layer: number): string =>
    `${NAMES[midi % 12]}${String(Math.floor(midi / 12) - 1)}v${String(layer)}.mp3`;
/** The samples' level against the voice's. */
const LEVEL = 1.2;
/** How long a note takes to die away once let go, and how long its source runs on after that (s). */
const RELEASE = 0.12;
const STOP_AFTER = 0.03;
/** How far ahead playback is scheduled. */
const AHEAD: Seconds = 0.25;

const nearestOf = (values: readonly number[], target: number): number =>
    values.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a));

class Sampler {
    readonly #context: AudioContext;
    readonly #buffers = new Map<string, AudioBuffer>();
    #loading: Promise<void> | null = null;

    constructor(context: AudioContext) {
        this.#context = context;
    }

    /** Resolves once every sample is there; the first ask fetches them, and a failed one is asked again. */
    loaded(): Promise<void> {
        this.#loading ??= Promise.all(
            BASES.flatMap((base) =>
                LAYERS.map(async (layer) => {
                    const response = await fetch(SAMPLES + fileOf(base, layer));
                    if (!response.ok) throw new Error(`the piano sample ${fileOf(base, layer)}: ${String(response.status)}`);
                    this.#buffers.set(`${String(base)}:${String(layer)}`, await this.#context.decodeAudioData(await response.arrayBuffer()));
                }),
            ),
        ).then(
            () => undefined,
            (error: unknown) => {
                this.#loading = null;
                throw error;
            },
        );
        return this.#loading;
    }

    /** A note into `output` at context time `when`; null while its sample is missing. */
    play(note: HeldNote, output: AudioNode, when: number): AudioBufferSourceNode | null {
        const base = nearestOf(BASES, note.pitch);
        const layer = LAYERS[Math.min(LAYERS.length - 1, Math.floor((note.velocity / 128) * LAYERS.length))];
        const buffer = this.#buffers.get(`${String(base)}:${String(layer)}`);
        if (!buffer) return null;
        const context = this.#context;
        const late = Math.max(0, context.currentTime - when);
        const left = note.duration - late;
        if (left <= 0) return null;
        const start = when + late;
        const source = context.createBufferSource();
        const envelope = context.createGain();
        source.buffer = buffer;
        source.playbackRate.value = 2 ** ((note.pitch - base) / 12);
        const amp = (note.velocity / 127) * LEVEL;
        envelope.gain.setValueAtTime(amp, start);
        envelope.gain.setValueAtTime(amp, start + left);
        envelope.gain.linearRampToValueAtTime(0, start + left + RELEASE);
        source.connect(envelope);
        envelope.connect(output);
        source.start(start, late * source.playbackRate.value);
        source.stop(start + left + RELEASE + STOP_AFTER);
        return source;
    }
}

/** What is played: piano notes and a voice over a stretch of the roll's time. */
export interface Playing {
    readonly from: Seconds;
    readonly to: Seconds;
    readonly piano: readonly HeldNote[];
    /** A voice whose first sample lies at `start`, mono at {@link SAMPLE_RATE}. */
    readonly voice?: { readonly samples: Float32Array; readonly start: Seconds };
    /** Called when the stretch is over, not when it is stopped. */
    readonly ended?: () => void;
}

/** A recording, its sound and taps placed in the roll's time. */
interface Recorded {
    /** Mono, at {@link SAMPLE_RATE}. */
    readonly samples: Float32Array;
    /** The roll's time at the first sample. */
    readonly start: Seconds;
    /** The taps, in seconds from the first sample. */
    readonly taps: readonly Seconds[];
}

export class TakeAudio {
    #context: AudioContext | null = null;
    #sampler: Sampler | null = null;
    #recorder: Recorder | null = null;
    /** What is playing: its sources, the context time `from` sounds at, and the timer that ends it. */
    #sounding: { sources: AudioScheduledSourceNode[]; at: number; from: Seconds; timer: number } | null = null;

    /** The context, resumed, with the piano's samples loaded; `loading` hears when they have to be fetched. */
    async #ready(loading?: () => void): Promise<{ context: AudioContext; sampler: Sampler }> {
        this.#context ??= new AudioContext({ latencyHint: 'interactive' });
        await this.#context.resume();
        this.#sampler ??= new Sampler(this.#context);
        const samples = this.#sampler.loaded();
        loading?.();
        await samples;
        return { context: this.#context, sampler: this.#sampler };
    }

    get playing(): boolean {
        return this.#sounding !== null;
    }

    get recording(): boolean {
        return this.#recorder?.recording ?? false;
    }

    /** Where in the roll's time what is heard now lies, while something plays. */
    playhead(): Seconds | null {
        const context = this.#context;
        const sounding = this.#sounding;
        if (!context || !sounding) return null;
        return context.currentTime - context.outputLatency - sounding.at + sounding.from;
    }

    /** Stops whatever plays, and drops a recording under way. */
    stop(): void {
        if (this.#recorder?.recording) this.#recorder.stop();
        const abandon = this.#abandon;
        this.#abandon = null;
        abandon?.();
        const sounding = this.#sounding;
        if (!sounding) return;
        clearTimeout(sounding.timer);
        for (const source of sounding.sources) {
            try {
                source.stop();
            } catch {
                // not started yet, or already over
            }
        }
        this.#sounding = null;
    }

    /** Plays a stretch, stopping whatever played. */
    async play({ from, to, piano, voice, ended }: Playing, loading?: () => void): Promise<void> {
        const { context, sampler } = await this.#ready(loading);
        this.stop();
        const at = context.currentTime + AHEAD;
        const sources: AudioScheduledSourceNode[] = [];
        for (const note of piano) {
            const source = sampler.play(note, context.destination, at + note.on - from);
            if (source) sources.push(source);
        }
        if (voice) {
            const buffer = context.createBuffer(1, voice.samples.length, SAMPLE_RATE);
            buffer.getChannelData(0).set(voice.samples);
            const source = context.createBufferSource();
            source.buffer = buffer;
            source.connect(context.destination);
            const offset = voice.start - from;
            source.start(at + Math.max(0, offset), Math.max(0, -offset));
            sources.push(source);
        }
        const timer = window.setTimeout(
            () => {
                this.#sounding = null;
                ended?.();
            },
            (to - from + AHEAD) * 1000,
        );
        this.#sounding = { sources, at, from, timer };
    }

    /**
     * Plays a stretch and records the microphone while it plays: what comes back is the voice and
     * the taps placed in the roll's time, or null where the recording was stopped or nothing came.
     */
    async record(
        playing: Omit<Playing, 'ended' | 'voice'>,
        { loading, started }: { loading?: () => void; started?: () => void } = {},
    ): Promise<Recorded | null> {
        const { context } = await this.#ready(loading);
        this.#recorder ??= new Recorder(context);
        const mic = this.#recorder;
        await mic.open();
        return new Promise((resolve) => {
            /** The context time the stretch's beginning sounds at. */
            let at = 0;
            const finish = () => {
                this.#abandon = null;
                if (!mic.recording) {
                    resolve(null);
                    return;
                }
                const capture = mic.stop();
                if (capture.samples.length === 0) {
                    resolve(null);
                    return;
                }
                /** The roll's time of what was heard at a context time. */
                const heard = (time: number): Seconds => time - at + playing.from;
                // the first sample was sung `inputLatency` before it arrived, to what had been
                // played `outputLatency` before that
                const start = heard(capture.startedAt - mic.inputLatency - context.outputLatency);
                resolve({
                    samples: resample(capture.samples, capture.sampleRate, SAMPLE_RATE),
                    start,
                    taps: capture.taps.map((t) => heard(t) - start),
                });
            };
            this.play({ ...playing, ended: finish }).then(
                () => {
                    at = this.#sounding?.at ?? context.currentTime;
                    mic.start();
                    this.#abandon = () => resolve(null);
                    started?.();
                },
                () => resolve(null),
            );
        });
    }

    /** Settles a recording under way as stopped. */
    #abandon: (() => void) | null = null;

    /** A key pressed while recording: a tap. */
    tap(event: KeyboardEvent): void {
        this.#recorder?.tap(event);
    }
}
