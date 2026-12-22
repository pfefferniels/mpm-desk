import { useState } from "react";
import type { DynamicsSegment } from "./segments";
import { EVIDENCE_COLOUR } from "../evidence";

interface DynamicsCircleProps {
    segment: DynamicsSegment;
    datePlayed: number | undefined;
    stretchX: number;
    screenY: (velocity: number) => number;
    handlePlay: (from: number, to?: number) => void;
    /** A click on the dot, once it has sounded; unused where `onDragStart` acts on the press. */
    handleClick?: (e: React.MouseEvent<SVGCircleElement>, segment: DynamicsSegment) => void;
    cursor?: string;
    /**
     * The press, with its event. A plot where the dot can be dragged acts here rather than on
     * the click, which a drag ending off the dot never fires.
     */
    onDragStart?: (segment: DynamicsSegment, event: React.MouseEvent<SVGCircleElement>) => void;
    yOffset?: number;
    /** Whether a selected call was fitted to this dot's chord. */
    evidence?: boolean;
}
export const DynamicsCircle = ({ segment, datePlayed, stretchX, screenY, handlePlay, handleClick, cursor, onDragStart, yOffset = 0, evidence = false }: DynamicsCircleProps) => {
    const [hovered, setHovered] = useState(false);

    const y = screenY(segment.velocity) + yOffset;
    // The readout goes above the dot, or below where the plot's top edge would cut it off.
    const readoutY = y > 40 ? y - 30 : y + 20;

    return (
        <>
            {hovered && (
                <>
                    <line
                        x1={segment.date.start * stretchX}
                        x2={segment.date.start * stretchX}
                        y1={y}
                        y2={screenY(0)}
                        stroke='gray'
                        strokeWidth={1} />
                    <line
                        x1={0}
                        x2={segment.date.start * stretchX}
                        y1={y}
                        y2={y}
                        stroke='gray'
                        strokeWidth={1} />
                    <text
                        x={segment.date.start * stretchX}
                        y={readoutY}
                        textAnchor='start'
                        fill='black'
                        fontSize={10}
                    >
                        date: {segment.date.start}
                    </text>
                    <text
                        x={segment.date.start * stretchX}
                        y={readoutY + 10}
                        textAnchor='start'
                        fill='black'
                        fontSize={10}
                    >
                        velocity: {segment.velocity}
                    </text>
                </>
            )}

            <circle
                data-date={segment.date.start}
                data-evidence={evidence || undefined}
                cx={segment.date.start * stretchX}
                cy={y}
                r={evidence ? 3.5 : 3}
                fill={datePlayed === segment.date.start ? 'blue' : evidence ? EVIDENCE_COLOUR : 'black'}
                fillOpacity={evidence ? 0.6 : 0.4}
                stroke={evidence ? EVIDENCE_COLOUR : 'black'}
                strokeWidth={segment.active ? 3 : evidence ? 1.5 : 1}
                style={cursor ? { cursor } : undefined}
                onMouseDown={onDragStart ? (e) => {
                    e.preventDefault();
                    onDragStart(segment, e);
                } : undefined}
                onMouseOver={() => {
                    setHovered(true);
                    handlePlay(segment.date.start, segment.date.start + 1);
                }}
                onMouseOut={() => setHovered(false)}
                onClick={(e) => {
                    handlePlay(segment.date.start);
                    handleClick?.(e, segment);
                }} />
        </>
    );
};
