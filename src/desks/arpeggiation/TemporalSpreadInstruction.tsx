import { useCallback, useMemo, useState } from "react";
import type { AlignedNote } from "../../fitting/alignment";
import type { OrnamentSpread } from "espressivo";
import type { Instruction } from "../../fitting/instructions/index";
import type { SpreadFrame } from "./spreadFrame";
import { usePiano } from "../../performance/piano";
import { asMIDI, type PartialBy } from "../../utils/utils";
import { soundingAt } from "../noteTiming";
import { sequenceOf } from "../../fitting/transformers/ornamentation/noteOrder";
// [knowledge] Named imports, not `import * as Tone`: the namespace import defeats tree shaking.
import { NoiseSynth, now as toneNow } from "tone";

interface TemporalSpreadInstructionProps {
    ornament: Instruction<'ornament'>;
    spread: OrnamentSpread;
    /** The spread's frame in ticks. */
    frame: SpreadFrame;
    notes: AlignedNote[];
    tickToSeconds: (tick: number) => number;
    stretch: number;
    height: number;
    active: boolean;
    onClick: () => void;
    beatLength: number;
    refBPM?: number;
    /** The frame's fill while not selected; a written spread's grey by default. */
    colour?: string;
}

let clickSynth: NoiseSynth | null = null;
const getClickSynth = () => {
    if (!clickSynth) {
        clickSynth = new NoiseSynth({
            noise: { type: "white" },
            envelope: { attack: 0.001, decay: 0.02, sustain: 0, release: 0.01 },
        }).toDestination();
    }
    return clickSynth;
};

/** How long a preview note sounds. Long enough to hear the roll, short enough not to blur it. */
const PREVIEW_SOUNDING_SECONDS = 0.3;

export const TemporalSpreadInstruction = ({
    ornament,
    spread,
    frame,
    notes,
    tickToSeconds,
    stretch,
    height,
    active,
    onClick,
    beatLength,
    refBPM = 120,
    colour = "gray",
}: TemporalSpreadInstructionProps) => {
    const [hovered, setHovered] = useState(false);
    const { play, stop } = usePiano();

    const ticksToSeconds = useCallback(
        (ticks: number) => ticks * 60 / (refBPM * beatLength),
        [refBPM, beatLength]
    );

    // The order the ornament states, read by `sequenceOf` as the renderer reads it, not pitch
    // order: a roll can turn. See issue #20.
    const sortedNotes = useMemo(
        () => sequenceOf(ornament.noteOrder, notes),
        [notes, ornament],
    );

    const handlePlay = useCallback(() => {
        const n = sortedNotes.length;
        if (n === 0) return;

        const intensity = spread.intensity;
        const { start: frameStart, length: frameLength } = frame;

        // A synthesized preview, so it states `milliseconds.*` itself: `asMIDI` reads absolute
        // onsets and releases in ms.
        const reconstructed: PartialBy<AlignedNote, 'milliseconds.date' | 'milliseconds.date.end'>[] = sortedNotes.map((note, i) => {
            const t = n === 1 ? 0 : Math.pow(i / (n - 1), intensity);
            const offsetTicks = frameStart + t * frameLength;
            const onsetSeconds = ticksToSeconds(offsetTicks);
            return { ...note, ...soundingAt(onsetSeconds, PREVIEW_SOUNDING_SECONDS) };
        });

        const midi = asMIDI(reconstructed);
        if (midi) {
            stop();
            play(midi);
        }

        const beatOffsetSeconds = ticksToSeconds(-frameStart);
        const now = toneNow();
        getClickSynth().triggerAttackRelease("32n", now + beatOffsetSeconds);
    }, [sortedNotes, spread, frame, ticksToSeconds, play, stop]);

    const handleStop = useCallback(() => {
        stop();
    }, [stop]);

    const xStart = tickToSeconds(ornament.date + frame.start) * stretch;
    const xEnd = tickToSeconds(ornament.date + frame.start + frame.length) * stretch;
    const width = xEnd - xStart;

    if (width <= 0) return null;

    return (
        <g className="temporalSpreadInstruction" data-ornament={ornament.id}>
            <rect
                x={xStart}
                y={0}
                width={width}
                height={height}
                fill={active ? "blue" : colour}
                fillOpacity={hovered ? 0.5 : 0.2}
                onMouseEnter={() => {
                    setHovered(true);
                    handlePlay();
                }}
                onMouseLeave={() => {
                    setHovered(false);
                    handleStop();
                }}
                onClick={onClick}
                style={{ cursor: "pointer" }}
            />
        </g>
    );
};
