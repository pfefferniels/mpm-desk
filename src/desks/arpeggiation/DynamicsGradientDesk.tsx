import { gradientThrough, InsertDynamicsGradient, rampVelocities } from "../../fitting/transformers/ornamentation/InsertDynamicsGradient"
import type { AlignedNote, ScopedScore } from "../../fitting/alignment"
import { getDefinition, performedInstructions, ornamentDraftOf, type Instruction, type Mpm } from "../../fitting/instructions/index"
import { onsetSeconds, releaseSeconds } from "../noteTiming"
import type { ScopedTransformerViewProps } from "../TransformerViewProps"
import { useRef, useState, type MouseEvent } from "react"
import { usePhysicalZoom } from "../../hooks/ZoomProvider"
import { useScrollRegistration } from "../../hooks/useScrollRegistration"
import { DeskToolbar } from "../../components/DeskToolbar"
import { ToolGroup } from "../../components/toolbar/ToolGroup"
import { ToolbarButton } from "../../components/toolbar/ToolbarButton"
import { ToolCheckbox } from "../../components/toolbar/ToolCheckbox"
import { Add, DeleteOutline } from "@mui/icons-material"
import { usePiano } from "../../performance/piano"
import { useNotes } from "../../hooks/NotesProvider"
import { asMIDI } from "../../utils/utils"
import { useCallSelection } from "../../hooks/CallSelection"
import { useCallMenu } from "../../components/CallMenu"
import { isCallOf } from "../../fitting/calls"
import { SilentOrnaments } from "../SilentOrnaments"
import { useEditable } from "../../hooks/Editing"
import { EVIDENCE_COLOUR } from "../evidence"
import { velocityAxis, type VelocityAxis } from "../velocityAxis"

/** Labelled every ten steps, which at this desk's font size is as close as the labels go. */
const SCALE_STEP = 10

/** The chord's standard, both under the pointer while it is chosen and on the ramp once written. */
const STANDARD_COLOUR = 'red'

/**
 * The velocity axis, over the whole range the plot shows.
 *
 * It labelled 30 to 70 whatever the plot held, while the corrections in WM 225 take its softest
 * notes down to 8, and the hull ran on below the last label. The range is read off what is drawn
 * instead (`../velocityAxis.ts`), so the axis runs past every chord.
 */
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
    /**
     * The velocity the user put the chord's standard at, off either handle. Absent in the viewer,
     * which offers no handle: the chord is heard as the pointer passes and nothing more.
     */
    onChoose?: (standard: number) => void
    getY: (velocity: number) => number
}

const RawGradient =({ notes, onChoose, getY }: RawGradientProps) => {
    const { play, stop } = usePiano();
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

    // Both handles commit the same thing, the standard the pointer is on. What that means for
    // the `<dynamicsGradient>` is the transformer's to say, see `gradientThrough`.
    const choose = (e: MouseEvent) => {
        const standard = velocityAt(e.clientY)
        if (standard !== undefined) onChoose?.(standard)
    }

    return (
        <g
            data-date={notes[0].date}
            onMouseEnter={() => {
                if (notes.length === 0) return;

                const sliced = slice(notes[0].date, notes[0].date + 1);
                const midi = asMIDI(sliced);
                if (midi) {
                    stop();
                    play(midi);
                }
            }}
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
 * The notes of the chords the selected calls were fitted to, one dot each at the velocity it
 * sounded at — see `../evidence.ts`. Over the hull and the ramps, and taking no pointer, so a
 * marked chord can still be heard and its gradient still selected.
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
            // The date is carried by `data-evidence` itself rather than by `data-date`, which
            // names the chords the handles are on.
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

const Hull =({ scoped, getY }: { scoped: ScopedScore, getY: (velocity: number) => number }) => {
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
 * A chord's softest and loudest note as the call found them, under the ramp written for it. Once
 * the ramp is written the chain leaves every note of the chord at one standard velocity, and this
 * is where the velocities it was fitted to are still to be seen. Takes no pointer, so the ramp
 * over it can still be selected.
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

type GradientInstructionProps = {
    notes: AlignedNote[]
    /** The velocity the chain left the chord's notes at, see `rampSpan`. */
    standard: number
    ramp: Ramp
    getY: (velocity: number) => number
    active: boolean
    onClick: () => void
}

/** An ornament that ramps its chord, with the two ends of the ramp. */
type Ramp = {
    ornament: Instruction<'ornament'>
    from: number
    to: number
}

/**
 * The ramp an ornament describes, or nothing where it has none, as a roll without a gradient.
 *
 * `InsertDynamicsGradient` parks the two ends on the element, and `StylizeOrnamentation` moves
 * them into the `<ornamentDef>` the ornament names. A chain may or may not have been stylized, so
 * both places are read.
 */
const rampOf = (mpm: Mpm, ornament: Instruction<'ornament'>): Ramp | undefined => {
    const { transitionFrom, transitionTo } = ornamentDraftOf(ornament.element)
    if (transitionFrom !== undefined && transitionTo !== undefined) {
        return { ornament, from: transitionFrom, to: transitionTo }
    }
    const gradient = getDefinition(mpm, 'ornamentDef', ornament.nameRef)?.getDynamicsGradient()
    return gradient ? { ornament, from: gradient.transitionFrom, to: gradient.transitionTo } : undefined
}

/**
 * The velocities a written ramp is drawn between, around the chord's standard: the one velocity
 * the chain leaves every note of the chord at once the ramp explains the rest.
 */
const rampSpan = (standard: number, { ornament, from, to }: Ramp) => {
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
 *
 * The chords are drawn as the call found them, from `corrected`: over what the chain left, a chord
 * with a ramp shows its notes at one velocity, and the spread the ramp was fitted to is gone. Only
 * a ramp's standard is read off what the chain left, that being where it puts it.
 *
 * In the viewer the plot is only read: a chord sounds as the pointer passes, a written ramp
 * selects the call that wrote it, and the notes of the chord that call was fitted to are marked.
 * The handles a ramp is chosen with and the whole bar — the defaults, the sorting the next call
 * would be written with, the count of ramps still waiting for a style — are the editor's.
 */
export const DynamicsGradientDesk = ({ msm, corrected, mpm, part, addTransformer }: ScopedTransformerViewProps<InsertDynamicsGradient>) => {
    const editable = useEditable()
    const [sortVelocities, setSortVelocities] = useState(true)
    const stretchX = usePhysicalZoom()
    // The axis spans the whole recording, so the plot keeps its width across the picker.
    const recording = corrected ?? msm
    const physicalEnd = Math.max(...recording.allNotes.map(releaseSeconds))
    const { calls, activeElements, activeEvidence, setActiveElement, removeCall } = useCallSelection()
    const { forElement } = useCallMenu()

    // What every chord is drawn from, and what a click hands the transformer: the recording as
    // `InsertDynamicsGradient` itself measures it, `in(scope).chords()` before it has run.
    const scoped = recording.in(part)
    // What the chain left, read only for the standard a written ramp puts its chord at.
    const fitted = msm.in(part).chords()
    const standardAt = (date: number, notes: AlignedNote[]) => (fitted.get(date) ?? notes)[0].velocity

    // Scoped, and it has to be: `transformDefault` writes one default per part, so a lookup by
    // name alone reports part 1's default while part 2 is on screen — which left `Insert Default`
    // permanently dead in every part but the one that happened to hold the call.
    const defaultCall = calls
        .filter(isCallOf('InsertDynamicsGradient'))
        .find(t => t.options.scope === part && !('date' in t.options))

    const scrollContainerRef = useScrollRegistration('dynamics-gradient-desk', 'physical');

    const height = 400

    // Chords the user has clicked whose gradient the chain has not written back yet — drawn
    // orange, between the raw data and a real instruction. The MPM they were recorded against is
    // kept beside them, and that is what retires them: the moment `mpm` is a different document
    // the refit has answered, and a mark it did not turn into an instruction is stale. Clearing
    // them from an effect on `mpm` instead took one extra render to do the same thing, and the
    // stale marks were on screen for it.
    const [pending, setPending] = useState<{ mpm: Mpm, dates: Set<number> }>({ mpm, dates: new Set() })
    const pendingDates = pending.mpm === mpm ? pending.dates : new Set<number>()

    const transform = (date: number, chord: AlignedNote[], standard: number) => {
        setPending(prev => ({
            mpm,
            dates: prev.mpm === mpm ? new Set(prev.dates).add(date) : new Set([date])
        }))
        addTransformer(new InsertDynamicsGradient({
            scope: part,
            date,
            // Where the chosen standard sits on the ramp the transformer will fit, from the
            // first note struck to the last. That ramp runs the way the chord does, so on a
            // chord rolled from loud to soft it is the plot's band upside down.
            gradient: gradientThrough(standard, rampVelocities(chord, sortVelocities)),
            sortVelocities
        }))
    }

    const transformDefault = () => {
        addTransformer(new InsertDynamicsGradient({
            scope: part,
            crescendo: { from: -1, to: 0 },
            decrescendo: { from: 0, to: -1 },
            sortVelocities
        }))
    }

    // The ramps written for the chords, by date. A grace figure can carry a ramp too, but it is
    // the figure's and not the chord's: `@noteid` names its principal.
    const ramps = new Map(
        performedInstructions(mpm, 'ornament', part)
            .filter(ornament => ornament.noteid === undefined)
            .flatMap(ornament => {
                const ramp = rampOf(mpm, ornament)
                return ramp ? [[ornament.date, ramp] as const] : []
            })
    )

    // Every velocity the plot draws: the notes of each chord, which the hull, the handles and the
    // evidence are drawn through, and both ends of each written ramp, which a large `@scale` can
    // take past the chord's own.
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
                    {/*
                        `Default` is the first group and still carries its caption, which is the one
                        place in the bar where that is right rather than an oversight. Every other desk
                        leads with an unlabelled group holding the action it exists to perform; this
                        desk's per-chord gradients are committed by dragging on the plot below —
                        `transform(date, chord, standard)`, off `RawGradient`'s own handles — and
                        never from the bar. So there is no unlabelled group to lead with, and the caption is what
                        says that the two buttons under it are about the *default* rather than about
                        the chord the user was just dragging.

                        The two of them were one button that flipped between `Insert Default` and
                        `Remove Default`; see the note in `TemporalSpreadDesk` for why that is now two.
                    */}
                    <ToolGroup label='Default'>
                        <ToolbarButton
                            primary
                            icon={<Add />}
                            label='Insert Default'
                            tooltip={defaultCall ? 'Already inserted' : ''}
                            disabled={defaultCall !== undefined}
                            onClick={transformDefault}
                        >
                            Insert Default
                        </ToolbarButton>
                        <ToolbarButton
                            icon={<DeleteOutline />}
                            label='Remove Default'
                            tooltip={defaultCall ? '' : 'No default here'}
                            disabled={!defaultCall}
                            onClick={() => { if (defaultCall) removeCall(defaultCall.id) }}
                        >
                            Remove Default
                        </ToolbarButton>
                    </ToolGroup>
                    {/*
                        `Settings` and not `View`: both `transform` and `transformDefault` pass
                        `sortVelocities` into the call they write, so this changes the performance and
                        not the drawing of it.
                    */}
                    <ToolGroup label='Settings'>
                        <ToolCheckbox
                            checked={sortVelocities}
                            onChange={setSortVelocities}
                            label='Sort Velocities'
                        />
                    </ToolGroup>
                    {/* A ramp drawn here is inaudible until the Styles desk has made a definition of
                        it; see `SilentOrnaments`. */}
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
                        {/*
                            The hull above and the ramps below read the same chords, which is what
                            the shared `scoped` is for: `InsertDynamicsGradient` measures the chord
                            again as `in(scope).chords()`, so the two ends the user drags out have
                            to come off the chord that transformer will see.
                        */}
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