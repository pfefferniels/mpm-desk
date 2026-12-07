import { useState } from 'react';
import type { AlignedNote } from '../../fitting/alignment';
import { EVIDENCE_COLOUR } from '../evidence';
import { COMMITTED_GHOST, DeltaGhost, PENDING_GHOST } from './DeltaGhost';

/** One note of an exploded dot, as the plot has it right now. */
interface DotMember {
    note: AlignedNote;
    /** Held by the selection. */
    selected: boolean;
    /** How far a drag or a sent call displaces it, in the plot's units; up is negative. */
    offset: number;
    /** Where the roll scan had it, if a correction the chain ran moved it since. */
    committedY?: number;
    /** A selected call corrected it. */
    evidence: boolean;
}

interface ExplodedDotProps {
    /** The dot's `date:velocity`, stamped on the group so a release can tell it is still over it. */
    dot: string;
    /** Where the dot is drawn. */
    x: number;
    y: number;
    velocity: number;
    /** Its notes, lowest first. */
    members: readonly DotMember[];
    /** Where the plot ends on the right, so that the row opens to the left where it would not fit. */
    right: number;
    playing: boolean;
    /** A press on a slot, with the notes it stands for. Absent in the viewer. */
    onPress?: (ids: readonly string[], event: React.MouseEvent<SVGGElement>) => void;
    /** Sound these notes, as the pointer comes to them. */
    onAudition: (ids: readonly string[]) => void;
    /** Play on from the dot's date, as a click on a dot does. */
    onListen: () => void;
    onLeave: () => void;
}

/**
 * How far apart the slots are: as close as two names such as C♯4 can stand, about 15 wide at the
 * label's size, without running into each other.
 */
const SLOT = 16;
/** The dot's own slot, set apart from the notes' ids. */
const ALL = 'all';

/** The name the score spells a note with, C4 being middle C. */
const nameOf = ({ pitchname, accidentals, octave }: AlignedNote): string => {
    const alter = Math.round(accidentals);
    const sign = alter > 0 ? '♯'.repeat(alter) : '♭'.repeat(-alter);
    return `${pitchname.toUpperCase()}${sign}${String(octave)}`;
};

/**
 * A dot of several notes, opened into a row of them so that each can be pressed on its own.
 *
 * A dot on the velocity plot stands for every note of a chord struck at one velocity — on a roll
 * that is most chords — and pressing it is about all of them, there being nothing to tell them
 * apart by. Opened, the dot keeps its place and its meaning as the first slot of the row, marked
 * "all", and its notes follow beside it, lowest first, each under its name: pressing one selects
 * and drags that note alone. The dot staying where it was is what lets a press go on meaning what
 * it meant: the pointer that rested on the dot to open it is still on the dot's slot when it
 * presses.
 *
 * Each slot sits at the height of the velocity its notes were struck at, so the row is a reading
 * of the plot and a dragged note moves along the same scale as any other dot. Only the dates are
 * not to scale: the notes are laid out to the right of the dot (to the left at the end of the
 * piece), over whatever follows it, on a ground that hides it until the row closes again.
 */
export const ExplodedDot = ({
    dot,
    x,
    y,
    velocity,
    members,
    right,
    playing,
    onPress,
    onAudition,
    onListen,
    onLeave,
}: ExplodedDotProps) => {
    // The slot under the pointer: the dot's own lights every note it stands for.
    const [pointed, setPointed] = useState<string>();

    const count = members.length;
    const toRight = x + (count + 0.5) * SLOT <= right;
    const noteX = (k: number) => (toRight ? x + (k + 1) * SLOT : x - (count - k) * SLOT);

    // The names above the row, unless that is off the top of the plot. The foot needs no such
    // care: the plot keeps its softest dot far enough off it for the ground under the row.
    const above = y >= 19;
    const top = above ? y - 19 : y - 8;
    const bottom = above ? y + 8 : y + 19;
    const labelY = above ? y - 8 : y + 15;
    const left = (toRight ? x : noteX(0)) - SLOT / 2;

    const all = members.map(({ note }) => note['xml:id']);
    const names = members.map(({ note }) => nameOf(note)).join(' ');
    // A corrected velocity need not be a whole number, and its last decimals say nothing.
    const struck = `at velocity ${String(Math.round(velocity * 10) / 10)}`;
    // A drag moves every selected note by the same steps, so a dot wholly displaced is
    // displaced as far as any of its notes is.
    const allOffset = members.every((member) => member.offset !== 0) ? (members[0]?.offset ?? 0) : 0;

    const slot = (
        key: string,
        slotX: number,
        ids: readonly string[],
        label: string,
        title: string,
        bubble: { offset: number; selected: boolean; evidence: boolean; lit: boolean },
    ) => (
        <g
            key={key}
            data-slot={key}
            style={onPress ? { cursor: 'ns-resize' } : undefined}
            onMouseDown={
                onPress
                    ? (e) => {
                          e.preventDefault();
                          onPress(ids, e);
                      }
                    : undefined
            }
            onMouseEnter={() => {
                setPointed(key);
                onAudition(ids);
            }}
            onMouseLeave={() => setPointed(undefined)}
            onClick={onListen}
        >
            <title>{title}</title>
            <rect x={slotX - SLOT / 2} y={top} width={SLOT} height={bottom - top} fill="transparent" />
            <text
                x={slotX}
                y={labelY}
                textAnchor="middle"
                fontSize={key === ALL ? 8 : 9}
                fontStyle={key === ALL ? 'italic' : undefined}
                fill={key === ALL ? '#888' : '#333'}
                fontWeight={bubble.lit ? 'bold' : undefined}
                // A halo, so that a ghost's leader running up through the name leaves it legible.
                stroke="white"
                strokeWidth={3}
                paintOrder="stroke"
            >
                {label}
            </text>
            {bubble.evidence && (
                <circle
                    cx={slotX}
                    cy={y + bubble.offset}
                    r={6}
                    fill="none"
                    stroke={EVIDENCE_COLOUR}
                    strokeWidth={1.5}
                    pointerEvents="none"
                />
            )}
            <circle
                cx={slotX}
                cy={y + bubble.offset}
                r={3.5}
                fill={playing ? 'blue' : 'black'}
                fillOpacity={0.4}
                stroke="black"
                strokeWidth={bubble.selected ? 3 : bubble.lit ? 2 : 1}
            />
        </g>
    );

    const ghosts = members.flatMap(({ note, offset, committedY }, k) => [
        ...(committedY !== undefined
            ? [
                  <DeltaGhost
                      key={`committed_${note['xml:id']}`}
                      x1={noteX(k)}
                      y1={committedY}
                      x2={noteX(k)}
                      y2={y}
                      color={COMMITTED_GHOST}
                      opacity={0.6}
                  />,
              ]
            : []),
        ...(offset !== 0
            ? [
                  <DeltaGhost
                      key={`pending_${note['xml:id']}`}
                      x1={noteX(k)}
                      y1={y}
                      x2={noteX(k)}
                      y2={y + offset}
                      color={PENDING_GHOST}
                      opacity={0.7}
                  />,
              ]
            : []),
    ]);

    return (
        <g data-chord={dot} onMouseLeave={onLeave}>
            <rect
                x={left}
                y={top}
                width={(count + 1) * SLOT}
                height={bottom - top}
                rx={6}
                fill="white"
                fillOpacity={0.95}
                stroke={pointed === ALL ? '#666' : '#bbb'}
                strokeWidth={1}
                pointerEvents="none"
            />
            <line
                x1={toRight ? x + SLOT / 2 : x - SLOT / 2}
                x2={toRight ? x + SLOT / 2 : x - SLOT / 2}
                y1={top + 4}
                y2={bottom - 4}
                stroke="#ddd"
                strokeWidth={1}
                pointerEvents="none"
            />
            {ghosts}
            {allOffset !== 0 && (
                <DeltaGhost x1={x} y1={y} x2={x} y2={y + allOffset} color={PENDING_GHOST} opacity={0.7} />
            )}
            {slot(
                ALL,
                x,
                all,
                'all',
                onPress ? `${names} ${struck}: drag to correct all of them` : `${names} ${struck}`,
                {
                    offset: allOffset,
                    selected: members.every((member) => member.selected),
                    evidence: false,
                    lit: pointed === ALL,
                },
            )}
            {members.map((member, k) => {
                const id = member.note['xml:id'];
                const name = nameOf(member.note);
                return slot(
                    id,
                    noteX(k),
                    [id],
                    name,
                    onPress ? `${name} ${struck}: drag to correct it alone` : `${name} ${struck}`,
                    {
                        offset: member.offset,
                        selected: member.selected,
                        evidence: member.evidence,
                        lit: pointed === id || pointed === ALL,
                    },
                );
            })}
        </g>
    );
};
