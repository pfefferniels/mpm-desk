import { useState } from "react";
import { usePiano } from "../../performance/piano";
import { asMIDI } from "../../utils/utils";
import { onsetSeconds } from "../noteTiming";
import { rowId, type AlignedNote } from "../../fitting/alignment";
import { EVIDENCE_COLOUR } from "../evidence";
import { describeFigure, GRACE_COLOUR, type GraceFigure } from "./graceFigures";

interface GraceSpreadProps {
    figure: GraceFigure;
    /** The figure as the recording sounded it: `soundingNotesOf`, grace notes first. */
    notes: AlignedNote[];
    /**
     * Selects the figure for an insert, and the call that wrote it where one has. Absent where a
     * click would do neither.
     */
    onClick?: () => void;
    /** The figure the bar's Insert would write. */
    selected?: boolean;
    /** Whether a selected call was fitted to this figure. */
    evidence?: boolean;
    stretch: number
    height: number
}

/**
 * One grace figure as it was played: a frame from its first grace note to the strike of its
 * principal, and a line per note.
 *
 * A figure whose principal the recording does not strike has no frame; its grace notes are drawn
 * dashed.
 */
export const GraceSpread = ({ figure, notes, onClick, selected = false, evidence = false, stretch, height }: GraceSpreadProps) => {
    const { play, stop } = usePiano();
    const [hovered, setHovered] = useState(false);

    const first = notes[0];
    const last = notes[notes.length - 1];
    if (first === undefined || last === undefined) return null;

    const firstOnset = onsetSeconds(first);
    const frameLength = onsetSeconds(last) - firstOnset;
    const outline = evidence ? EVIDENCE_COLOUR : selected ? GRACE_COLOUR : undefined;

    if (figure.strike === undefined) {
        return (
            <g className='graceFigure' data-group={figure.group} data-unstruck=''>
                <title>{`${describeFigure(figure)}: principal not struck`}</title>
                {notes.map(note => (
                    <line
                        key={`graceNote_${rowId(note)}`}
                        x1={onsetSeconds(note) * stretch}
                        x2={onsetSeconds(note) * stretch}
                        y1={0}
                        y2={height}
                        stroke={GRACE_COLOUR}
                        strokeWidth={1.2}
                        strokeDasharray='4 4' />
                ))}
            </g>
        );
    }

    return (
        <g
            className='graceFigure'
            data-group={figure.group}
            data-selected={selected || undefined}
            data-evidence={evidence || undefined}
        >
            <rect
                onMouseOver={() => {
                    const midi = asMIDI(notes);
                    if (midi) {
                        stop();
                        play(midi);
                    }
                    setHovered(true);
                }}
                onMouseOut={() => {
                    stop();
                    setHovered(false);
                }}
                onClick={onClick}
                x={firstOnset * stretch}
                y={0}
                width={frameLength * stretch}
                height={height}
                fill={GRACE_COLOUR}
                fillOpacity={hovered || selected ? 0.5 : 0.3}
                stroke={outline}
                strokeWidth={outline ? 2 : undefined} />

            {notes.map(note => (
                <line
                    key={`graceNote_${rowId(note)}`}
                    x1={onsetSeconds(note) * stretch}
                    x2={onsetSeconds(note) * stretch}
                    y1={0}
                    y2={height}
                    stroke={evidence ? EVIDENCE_COLOUR : GRACE_COLOUR}
                    strokeWidth={1.2}
                    pointerEvents='none' />
            ))}

            {hovered && (
                <text
                    x={(firstOnset + frameLength / 2) * stretch}
                    y={height / 2}
                    textAnchor="middle"
                    fill='black'
                    fontSize={14}
                    fontWeight='bold'
                    pointerEvents='none'
                >
                    {describeFigure(figure)} over {(frameLength * 1000).toFixed(0)}ms
                </text>
            )}
        </g>
    );
};
