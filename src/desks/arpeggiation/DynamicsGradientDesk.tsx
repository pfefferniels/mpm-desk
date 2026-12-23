import { gradientThrough, rampVelocities } from "../../fitting/transformers/ornamentation/InsertDynamicsGradient"
import type { AlignedNote, ScopedScore } from "../../fitting/alignment"
import { ornamentDefinition, performedInstructions, type Instruction, type Mpm } from "../../fitting/instructions/index"
import { onsetSeconds, releaseSeconds } from "../noteTiming"
import type { DeskProps } from "../DeskProps"
import { useRef, useState, type MouseEvent } from "react"
import { usePhysicalZoom } from "../../hooks/ZoomProvider"
import { useScrollRegistration } from "../../hooks/useScrollRegistration"
import { DeskToolbar } from "../../components/DeskToolbar"
import { ToolGroup } from "../../components/toolbar/ToolGroup"
import { ToolCheckbox } from "../../components/toolbar/ToolCheckbox"
import { Add } from "@mui/icons-material"
import { useNotes } from "../../hooks/NotesProvider"
import { useCallSelection } from "../../hooks/CallSelection"
import { useCallMenu } from "../../components/CallMenu"
import { call } from "../../fitting/calls"
import { SilentOrnaments } from "../SilentOrnaments"
import { useEditable } from "../../hooks/Editing"
import { EVIDENCE_COLOUR } from "../evidence"
import { velocityAxis, type VelocityAxis } from "../velocityAxis"
import { useAudition } from "../kit/audition"
import { useOwnCall } from "../kit/calls"
import { SingleCall } from "../kit/SingleCall"

/** Labelled every ten steps, which at this desk's font size is as close as the labels go. */
const SCALE_STEP = 10

/** The chord's standard, both under the pointer while it is chosen and on the ramp once written. */
const STANDARD_COLOUR = 'red'

/** The velocity axis, over the whole range the plot shows. */
const VelocityScale = ({ axis, height }: { axis: VelocityAxis, height: number }) => {
    const ticks = []
    for (let v = Math.ceil(axis.min / SCALE_STEP) * SCALE_STEP; v <= axis.max; v += SCALE_STEP) {
        ticks.push(v)
    }

    return (
        <g>
            <rect
                x={0}
                y={0}
                width={30}
                height={height}
                fill="white"
            />
            <line
                x1={0}
                y1={axis.y(axis.max)}
                x2={0}
                y2={axis.y(axis.min)}
                stroke="black"
                strokeWidth={1.5}
            />
            {ticks.map(v => {
                const y = axis.y(v);
                return (
                    <g key={`scale_${v}`}>
                        <line x1={0} y1={y} x2={10} y2={y} stroke="black" strokeWidth={1} />
                        <text x={15} y={y + 4} fontSize={10} fill="black">
                            {v}
                        </text>
                    </g>
                );
            })}
        </g>
    )
}

type RawGradientProps = {
    notes: AlignedNote[]
    /** Commits the chosen velocity as the chord's standard; absent in the viewer. */
    onChoose?: (standard: number) => void
    getY: (velocity: number) => number
}

const RawGradient =({ notes, onChoose, getY }: RawGradientProps) => {
    const { hear } = useAudition()
    const { slice } = useNotes()

    const [hovered, setHovered] = useState<number>()
    const stretchX = usePhysicalZoom()
    const rectRef = useRef<SVGRectElement | null>(null)

    const { softest, loudest } = getDynamicsExtremes(notes);

    if (notes.length === 0) return null;

    // The velocity under the pointer, read off the band the rect spans: the loudest note along
    // its top edge, the softest along its bottom.
    const velocityAt = (clientY: number): number | undefined => {
        const rect = rectRef.current?.getBoundingClientRect()
        if (!rect || rect.height === 0) return undefined
        const ratio = 1 - (clientY - rect.top) / rect.height
        return softest.vel + ratio * (loudest.vel - softest.vel)
    }

    // Both handles commit the standard under the pointer; `gradientThrough` makes it a ramp.
    const choose = (e: MouseEvent) => {
        const standard = velocityAt(e.clientY)
        if (standard !== undefined) onChoose?.(standard)
    }

    return (
        <g
            data-date={notes[0].date}
            onMouseEnter={() => hear(slice(notes[0].date, notes[0].date + 1))}
            onMouseMove={onChoose && ((e) => setHovered(velocityAt(e.clientY)))}
            onMouseLeave={() => setHovered(undefined)}
        >
            <rect
                ref={rectRef}
                x={(softest.onset * stretchX) - 10}
                y={Math.min(getY(softest.vel), getY(loudest.vel))}
                width={((loudest.onset - softest.onset) * stretchX) + 20}
                height={Math.abs(getY(loudest.vel) - getY(softest.vel))}
                fill='transparent'
            />
            <line
                x1={softest.onset * stretchX}
                x2={loudest.onset * stretchX}
                y1={getY(softest.vel)}
                y2={getY(loudest.vel)}
                stroke="black"
                strokeWidth={2}
                onClick={choose}
            />
            {onChoose && hovered !== undefined && (
                <circle
                    cx={softest.onset * stretchX}
                    cy={getY(hovered)}
                    r={6}
                    fill={STANDARD_COLOUR}
                    onClick={choose}
                />
            )}
        </g>
    )
}

const getDynamicsExtremes = (notes: AlignedNote[]) => {
    const softestNote = notes.reduce(
        (prev, curr) => curr.velocity < prev.velocity ? curr : prev,
        notes[0]
    );
    const loudestNote = notes.reduce(
        (prev, curr) => curr.velocity > prev.velocity ? curr : prev,
        notes[0]
    );
    return {
        softest: { vel: softestNote.velocity, onset: onsetSeconds(softestNote) },
        loudest: { vel: loudestNote.velocity, onset: onsetSeconds(loudestNote) }
    };
};


/**
 * One dot per note of the chords the selected calls were fitted to, at its sounded velocity.
 * Takes no pointer, so a marked chord stays audible and selectable.
 */
const Evidence = ({ chords, evidence, getY }: {
    chords: Iterable<AlignedNote[]>
    evidence: ReadonlySet<string>
    getY: (velocity: number) => number
}) => {
    const stretchX = usePhysicalZoom()
    if (evidence.size === 0) return null

    return [...chords]
        .filter(notes => notes.some(note => evidence.has(note['xml:id'])))
        .map(notes => (
            // [knowledge] Not `data-date`: that attribute names the chords the handles are on.
            <g key={`evidence_${notes[0].date}`} data-evidence={notes[0].date} pointerEvents='none'>
                {notes.map(note => (
                    <circle
                        key={`evidence_note_${note['xml:id']}`}
                        cx={onsetSeconds(note) * stretchX}
                        cy={getY(note.velocity)}
                        r={3.5}
                        fill={EVIDENCE_COLOUR}
                        stroke='white'
                        strokeWidth={1}
                    />
                ))}
            </g>
        ))
}

const Hull =({ scoped, getY }: { scoped: ScopedScore, getY: (velocity: number) => void }) => {
    const stretchX = usePhysicalZoom()

    return Array
        .from(scoped.chords())
        .map(([, notes], index, arr) => {
            const next = arr[index + 1]
            if (!next) return null

            const { loudest, softest } = getDynamicsExtremes(notes);
            const { loudest: nextLoudest, softest: nextSoftest } = getDynamicsExtremes(next[1]);

            return (
                <polygon
                    key={`polygon_${index}`}
                    points={[
                        [softest.onset * stretchX, getY(softest.vel)],
                        [loudest.onset * stretchX, getY(loudest.vel)],
                        [nextLoudest.onset * stretchX, getY(nextLoudest.vel)],
                        [nextSoftest.onset * stretchX, getY(nextSoftest.vel)],
                    ].map(p => p.join(',')).join(' ')}
                    fill="blue"
                    fillOpacity={0.2}
                    stroke="black"
                    strokeWidth={0.5}
                />
            )
        })
}

/**
 * A chord's softest and loudest note as the call found them, drawn under its ramp: once the ramp
 * is written the chain leaves every note at one standard velocity. Takes no pointer, so the ramp
 * over it stays selectable.
 */
const Recorded = ({ date, notes, getY }: { date: number, notes: AlignedNote[], getY: (velocity: number) => number }) => {
    const stretchX = usePhysicalZoom()
    const { softest, loudest } = getDynamicsExtremes(notes)

    return (
        <line
            data-recorded={date}
            x1={softest.onset * stretchX}
            x2={loudest.onset * stretchX}
            y1={getY(softest.vel)}
            y2={getY(loudest.vel)}
            stroke="black"
            strokeOpacity={0.35}
            strokeWidth={2}
            pointerEvents="none"
        />
    )
}

/** An `<ornament>` this desk has drawn a ramp for, and the ramp's two ends. */
interface WrittenRamp {
    ornament: Instruction<'ornament'>
    from: number
    to: number
}

type GradientInstructionProps = {
    notes: AlignedNote[]
    /** The one velocity the chain left the chord's notes at. */
    standard: number
    ramp: WrittenRamp
    getY: (velocity: number) => number
    active: boolean
    onClick: () => void
}

/** The velocities a written ramp is drawn between, around the chord's `standard`. */
const rampSpan = (standard: number, { ornament, from, to }: WrittenRamp) => {
    // Absent, `@scale` is 0.0 by the spec, and the ramp is as flat as the renderer plays it.
    const scale = ornament.scale ?? 0

    return {
        lowVel: standard + Math.min(from, to) * scale,
        highVel: standard + Math.max(from, to) * scale,
    }
}

const GradientInstruction = ({ notes, standard, ramp, getY, active, onClick }: GradientInstructionProps) => {
    const [hovered, setHovered] = useState(false)
    const stretchX = usePhysicalZoom()

    const { lowVel, highVel } = rampSpan(standard, ramp)
    const avgOnset = notes.reduce((sum, n) => sum + onsetSeconds(n), 0) / notes.length

    const x = avgOnset * stretchX

    return (
        <g
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            onClick={onClick}
            style={{ cursor: "pointer" }}
        >
            <line
                x1={x}
                x2={x}
                y1={getY(lowVel)}
                y2={getY(highVel)}
                stroke={active ? "blue" : "gray"}
                strokeWidth={4}
                strokeOpacity={hovered ? 1 : 0.6}
            />
            <circle
                data-standard={standard}
                cx={x}
                cy={getY(standard)}
                r={5}
                fill={STANDARD_COLOUR}
                stroke="white"
                strokeWidth={1}
            />
        </g>
    )
}

/**
 * How loud each note of a rolled chord was against the others, with the ramps written for them.
 * Chords are drawn from `corrected`, as the calls found them; only a ramp's standard is read off
 * what the chain left (`msm`).
 */
export const DynamicsGradientDesk = ({ msm, corrected, mpm, part, addCall }: DeskProps) => {
    const editable = useEditable()
    const [sortVelocities, setSortVelocities] = useState(true)
    const stretchX = usePhysicalZoom()
    // The axis spans the whole recording, so the plot keeps its width across the picker.
    const recording = corrected ?? msm
    const physicalEnd = Math.max(...recording.allNotes.map(releaseSeconds))
    const { activeElements, activeEvidence, setActiveElement } = useCallSelection()
    const { forElement } = useCallMenu()

    const scoped = recording.in(part)
    const fitted = msm.in(part).chords()
    const standardAt = (date: number, notes: AlignedNote[]) => (fitted.get(date) ?? notes)[0].velocity

    // [knowledge] Look up by scope: `transformDefault` writes one default per part.
    const defaultCall = useOwnCall('InsertDynamicsGradient', options => options.scope === part && !('date' in options))

    const scrollContainerRef = useScrollRegistration('dynamics-gradient-desk', 'physical');

    const height = 400

    // Chords clicked whose gradient the chain has not written back yet, drawn orange. They are
    // stale once `mpm` is a different document, the refit having answered.
    const [pending, setPending] = useState<{ mpm: Mpm, dates: Set<number> }>({ mpm, dates: new Set() })
    const pendingDates = pending.mpm === mpm ? pending.dates : new Set<number>()

    const transform = (date: number, chord: AlignedNote[], standard: number) => {
        setPending(prev => ({
            mpm,
            dates: prev.mpm === mpm ? new Set(prev.dates).add(date) : new Set([date])
        }))
        addCall(call('InsertDynamicsGradient', {
            scope: part,
            date,
            // Where the standard sits on the ramp the transformer will fit, from the first note
            // struck to the last; on a chord rolled loud to soft that is the band upside down.
            gradient: gradientThrough(standard, rampVelocities(chord, sortVelocities)),
            sortVelocities
        }))
    }

    const transformDefault = () => {
        addCall(call('InsertDynamicsGradient', {
            scope: part,
            crescendo: { from: -1, to: 0 },
            decrescendo: { from: 0, to: -1 },
            sortVelocities
        }))
    }

    // The ramps written for the chords, by date, off the definitions the ornaments name: each its
    // own provisional one, or a shared one once stylized. A figure's ramp (`@noteid`) is its own.
    const ramps = new Map(
        performedInstructions(mpm, 'ornament', part)
            .filter(ornament => ornament.noteid === undefined)
            .flatMap(ornament => {
                const gradient = ornamentDefinition(mpm, ornament.nameRef)?.gradient
                return gradient ? [[ornament.date, { ornament, ...gradient }] as const] : []
            })
    )

    // Every velocity drawn: each chord's notes, and both ends of each written ramp, which a
    // large `@scale` can take past the chord's own.
    const axis = velocityAxis([
        ...scoped.notes().map(note => note.velocity),
        ...Array.from(scoped.chords()).flatMap(([date, notes]) => {
            const ramp = ramps.get(date)
            if (!ramp) return []
            const { lowVel, highVel } = rampSpan(standardAt(date, notes), ramp)
            return [lowVel, highVel]
        }),
    ], height)
    const getY = axis.y

    return (
        <div>
            {editable && (
                <DeskToolbar>
                    <ToolGroup label='Default'>
                        <SingleCall
                            held={defaultCall}
                            insert={{ label: 'Insert Default', held: 'Already inserted' }}
                            remove={{ label: 'Remove Default', absent: 'No default here' }}
                            onInsert={transformDefault}
                            primary
                            icon={<Add />}
                        />
                    </ToolGroup>
                    <ToolGroup label='Settings'>
                        <ToolCheckbox
                            checked={sortVelocities}
                            onChange={setSortVelocities}
                            label='Sort Velocities'
                        />
                    </ToolGroup>
                    <ToolGroup>
                        <SilentOrnaments mpm={mpm} scope={part} />
                    </ToolGroup>
                </DeskToolbar>
            )}

            <div style={{ overflow: 'scroll', position: 'relative' }}>
                <svg height={height} width={100} style={{ position: 'absolute', top: 0, left: 0 }}>
                    <VelocityScale axis={axis} height={height} />
                </svg>
                <div ref={scrollContainerRef} style={{ overflow: 'scroll' }}>
                    <svg width={physicalEnd * stretchX} height={height}>
                        <Hull scoped={scoped} getY={getY} />
                        {/* [knowledge] Draw from the shared `scoped` chords: the dragged ends must
                            match the `in(scope).chords()` that `InsertDynamicsGradient` measures. */}
                        {Array
                            .from(scoped.chords())
                            .map(([date, notes]) => {
                                const ramp = ramps.get(date);
                                if (ramp) {
                                    const { id } = ramp.ornament
                                    return (
                                        <g key={`mpm_gradient_${date}`} onContextMenu={forElement(id)}>
                                            <Recorded date={date} notes={notes} getY={getY} />
                                            <GradientInstruction
                                                notes={notes}
                                                standard={standardAt(date, notes)}
                                                ramp={ramp}
                                                getY={getY}
                                                active={id !== undefined && activeElements.includes(id)}
                                                onClick={() => id && setActiveElement(id)}
                                            />
                                        </g>
                                    )
                                }
                                else if (pendingDates.has(date)) {
                                    const { softest, loudest } = getDynamicsExtremes(notes);
                                    const x = ((softest.onset + loudest.onset) / 2) * stretchX;
                                    return (
                                        <line
                                            key={`pending_${date}`}
                                            x1={x}
                                            x2={x}
                                            y1={getY(softest.vel)}
                                            y2={getY(loudest.vel)}
                                            stroke="orange"
                                            strokeWidth={4}
                                            strokeOpacity={0.6}
                                        />
                                    )
                                }
                                else {
                                    return (
                                        <RawGradient
                                            key={`gradient_${date}`}
                                            notes={notes}
                                            onChoose={editable ? (standard) => transform(date, notes, standard) : undefined}
                                            getY={getY}
                                        />
                                    )
                                }
                            })}
                        <Evidence chords={scoped.chords().values()} evidence={activeEvidence} getY={getY} />
                    </svg>
                </div>
            </div>
        </div >
    )
}