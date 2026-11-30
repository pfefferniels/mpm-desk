/**
 * Records the microphone and the keyboard taps, both stamped in the time of the audio context that
 * plays the roll.
 */

/** A recording, its times in the audio context's time. */
interface Capture {
    readonly samples: Float32Array;
    readonly sampleRate: number;
    /** When the first sample was taken. */
    readonly startedAt: number;
    /** For each tap, when the sound heard at that moment was played. */
    readonly taps: readonly number[];
}

/** An audio worklet that posts each block of the microphone's samples with its first frame. */
const PROCESSOR = `
class TakeCapture extends AudioWorkletProcessor {
    process(inputs) {
        const channel = inputs[0] && inputs[0][0];
        if (channel) this.port.postMessage({ frame: currentFrame, samples: channel.slice() });
        return true;
    }
}
registerProcessor('take-capture', TakeCapture);
`;

interface Block {
    readonly frame: number;
    readonly samples: Float32Array;
}

export class Recorder {
    readonly #context: AudioContext;
    #node: AudioWorkletNode | null = null;
    #stream: MediaStream | null = null;
    /** The blocks recorded so far; null while not recording. */
    #blocks: Block[] | null = null;
    #taps: number[] = [];

    constructor(context: AudioContext) {
        this.#context = context;
    }

    /** Opens the microphone (once), unprocessed: no echo cancelling, noise suppression or gain control. */
    async open(): Promise<void> {
        if (this.#node) return;
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
        });
        const url = URL.createObjectURL(new Blob([PROCESSOR], { type: 'text/javascript' }));
        try {
            await this.#context.audioWorklet.addModule(url);
        } finally {
            URL.revokeObjectURL(url);
        }
        const node = new AudioWorkletNode(this.#context, 'take-capture');
        node.port.onmessage = (event: MessageEvent<Block>) => {
            this.#blocks?.push(event.data);
        };
        // a worklet only runs while connected to the destination: through a muted gain
        const muted = this.#context.createGain();
        muted.gain.value = 0;
        this.#context
            .createMediaStreamSource(stream)
            .connect(node)
            .connect(muted)
            .connect(this.#context.destination);
        this.#stream = stream;
        this.#node = node;
    }

    /** The microphone's latency as the browser reports it, or 0. */
    get inputLatency(): number {
        const settings = this.#stream?.getAudioTracks().at(0)?.getSettings() as { latency?: number } | undefined;
        return settings?.latency ?? 0;
    }

    get recording(): boolean {
        return this.#blocks !== null;
    }

    start(): void {
        this.#blocks = [];
        this.#taps = [];
    }

    /** Records a key press: the context time of the sound being heard at that moment. */
    tap(event: KeyboardEvent): void {
        if (!this.#blocks) return;
        const stamp = this.#context.getOutputTimestamp();
        const heard =
            stamp.contextTime !== undefined && stamp.performanceTime !== undefined && stamp.performanceTime > 0
                ? stamp.contextTime + (event.timeStamp - stamp.performanceTime) / 1000
                : this.#context.currentTime - this.#context.outputLatency;
        this.#taps.push(heard);
    }

    stop(): Capture {
        const blocks = this.#blocks ?? [];
        this.#blocks = null;
        const sampleRate = this.#context.sampleRate;
        const first = blocks.at(0)?.frame ?? 0;
        const last = blocks.at(-1);
        const samples = new Float32Array(last ? last.frame - first + last.samples.length : 0);
        // each block at its own frame, so that a dropped block leaves silence rather than a shift
        for (const block of blocks) samples.set(block.samples, block.frame - first);
        return { samples, sampleRate, startedAt: first / sampleRate, taps: this.#taps };
    }
}
