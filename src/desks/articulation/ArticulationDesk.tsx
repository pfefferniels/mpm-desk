
import { ScopedTransformerViewProps } from "../TransformerViewProps"
import { usePiano } from "../../performance/piano"
import { useNotes } from "../../hooks/NotesProvider"
import { MouseEventHandler, SVGProps, useState } from "react"
import { asMIDI } from "../../utils/utils"
import { ArticulationProperty, InsertArticulation, MakeDefaultArticulation } from "../../fitting/transformers/articulation/index"
import { rowId, type AlignedNote } from "../../fitting/alignment"
import { performedInstructions, getDefinition } from "../../fitting/instructions/index"
import type { Residual } from "../../fitting/residual"
import type { ArticulationDef } from "espressivo"
import { v4 } from "uuid"
import { UnitDialog } from "./UnitDialog"
import { useSymbolicZoom } from "../../hooks/ZoomProvider"
import { useScrollRegistration } from "../../hooks/useScrollRegistration"
import { useCallSelection } from "../../hooks/CallSelection"
import { useEditable } from "../../hooks/Editing"
import { EVIDENCE_COLOUR } from "../evidence"
import { DeskToolbar } from "../../components/DeskToolbar"
import { ToolGroup } from "../../components/toolbar/ToolGroup"
import { ToolbarButton } from "../../components/toolbar/ToolbarButton"
import { ToolStatus } from "../../components/toolbar/ToolStatus"
import { Add, Clear } from "@mui/icons-material"
import { ArticulationOverlay } from "./ArticulationOverlay"
import { barThickness } from "./barThickness"
import { articulationRowsOf, SIGNATURE_Y } from "./rows"
import { Accidental, Octaves } from "../pitch/marks"
import { PitchGutter } from "../pitch/PitchGutter"
import { SpelledToggle } from "../pitch/SpelledToggle"
import { accidentalSize } from "../pitch/smufl"
import { useTheme } from "@mui/material/styles"

interface ArticulatedNoteProps extends SVGProps<SVGRectElement> {
    note: AlignedNote
    /** What the MPM does not yet explain about this note — where its recorded span went. */
    residual: Residual
    stretchX: number
    /** The middle of the note's row. */
    y: number
    /** By spelling, the accidental the note is drawn with, and how large; null where it has none. */
    accidental: { alter: number; size: number } | null

    selected: boolean
    /** One of the selected calls was fitted to this note — see `../evidence.ts`. */
    evidence: boolean
    onClick: MouseEventHandler
}

const ArticulatedNote = ({ note, residual, stretchX, y, accidental, onClick, selected, evidence, ...svgProps }: ArticulatedNoteProps) => {
    const { play, stop } = usePiano()
    const { slice } = useNotes()

    const [hovered, setHovered] = useState(false)

    const placed = residual.of(note)

    const isOnset = note.date
    // The recorded duration on the score grid — this desk's ground, since what it plots is
    // recorded duration against score duration. `undefined` means the MPM cannot place the note
    // yet (no `<tempo>` covers it), and a zero-length recorded span is what that is drawn as:
    // the `Math.max(1, …)` floor below turns it into a sliver at the onset and the solid release
    // line lands on the onset, which says "nothing measured here" rather than inventing a
    // release.
    const isDuration = placed?.tickDuration ?? 0
    const shouldDuration = note.duration
    // Recorded velocity minus rendered, in MIDI units. The bar is as thick as it is far from zero,
    // whichever way; the readout on hover says which way.
    const velocityResidual = placed?.velocity
    const thickness = barThickness(velocityResidual) * (hovered ? 2 : 1)
    const velocityOff = velocityResidual === undefined ? undefined : Math.round(velocityResidual)

    const handleMouseOver = () => {
        setHovered(true)
        const notes = slice(note.date, note.date + 1)
        const midi = asMIDI(notes)
        if (midi) {
            stop()
            play(midi)
        }
    }

    const handleMouseOut = () => {
        setHovered(false)
        stop()
    }

    return (
        <g onClick={onClick}>
            {accidental && (
                <Accidental
                    id={note['xml:id']}
                    alter={accidental.alter}
                    right={isOnset * stretchX - 2.5}
                    y={y}
                    size={accidental.size}
                    fill='black'
                    fillOpacity={0.55}
                />
            )}
            <rect
                data-date={note.date}
                data-note={note['xml:id']}
                x={isOnset * stretchX}
                y={y - thickness / 2}
                width={Math.max(1, ((isOnset + isDuration) * stretchX) - (isOnset * stretchX))}
                height={thickness}
                rx={2}
                ry={2}
                onMouseOver={handleMouseOver}
                onMouseOut={handleMouseOut}
                strokeWidth={selected || evidence ? 2 : 0}
                stroke={evidence ? EVIDENCE_COLOUR : 'black'}
                data-evidence={evidence || undefined}
                {...svgProps}
            />

            <line
                strokeWidth={hovered ? 1.2 : 0.8}
                stroke='black'
                x1={(isOnset + isDuration) * stretchX}
                x2={(isOnset + isDuration) * stretchX}
                y1={y - 2}
                y2={y + 2}
                onMouseOver={handleMouseOver}
                onMouseOut={handleMouseOut}
            />
            <line
                strokeWidth={hovered ? 1.2 : 0.8}
                stroke='black'
                x1={(isOnset + shouldDuration) * stretchX}
                x2={(isOnset + shouldDuration) * stretchX}
                y1={y - 7}
                y2={y + 7}
                onMouseOver={handleMouseOver}
                onMouseOut={handleMouseOut}
                strokeDasharray='1 1'
            />

            {hovered && (
                <text
                    x={isOnset * stretchX + 2}
                    y={y - 13}
                    fontSize={10}
                    fill="black"
                >
                    {note.date}
                    {velocityOff !== undefined && ` · velocity ${velocityOff > 0 ? '+' : ''}${velocityOff}`}
                </text>
            )}
        </g>
    )
}

export type UnitWithDef = {
    notes: AlignedNote[]
    aspects: Set<ArticulationProperty>
    name: string
    def?: ArticulationDef
}

/**
 * Where articulations are fitted: each note's recorded span against its notated one, at its pitch.
 *
 * The notes stand on the Desk's rows, as on the describe desk's roll (`./rows.ts`): by their
 * spelling, a row to each staff position from the lowest note in scope to the highest, the name of
 * every C beside them and a line under it; or key by key, as the toolbar says.
 *
 * A unit is the notes one articulation is fitted to, picked by clicking them; selecting a written
 * articulation marks the notes of its unit in the evidence colour (`../evidence.ts`).
 *
 * In the viewer the desk only reads. The toolbar offers only how the notes are drawn, since the
 * unit and the default exist to write one; a click on a note with no articulation starts no unit.
 * A note still sounds on hover, and an articulated note or an overlay still selects the call that
 * wrote it.
 */
export const ArticulationDesk = ({ msm, mpm, residual, part, addTransformer }: ScopedTransformerViewProps<InsertArticulation | MakeDefaultArticulation>) => {
    const { activeElements, activeEvidence, setActiveElement } = useCallSelection();
    const editable = useEditable()
    const [currentUnit, setCurrentUnit] = useState<UnitWithDef>()
    const [unitDialogOpen, setUnitDialogOpen] = useState(false)
    const [spelled, setSpelled] = useState(true)
    const { palette } = useTheme()

    const scrollContainerRef = useScrollRegistration('articulation-desk', 'symbolic');

    const insert = (unit: UnitWithDef) => {
        addTransformer(new InsertArticulation({
            scope: part,
            noteIDs: unit.notes.map(n => n["xml:id"]),
            aspects: unit.aspects,
            name: unit.name
        }))
    }

    const makeDefault = () => {
        addTransformer(new MakeDefaultArticulation({
            scope: part
        }))
    }

    const stretchX = useSymbolicZoom()

    // `needsChoice` holds this desk shut until a base text has been chosen, and choosing one is
    // what leaves a residual to plot: the type system catching up with that, not a case being
    // handled. Below the hooks, so the desk keeps calling the same ones either way.
    if (!residual) return null

    const artics = performedInstructions(mpm, 'articulation', part)

    const allNotes = msm.in(part).notes()
    const placed = articulationRowsOf(msm.allNotes, allNotes, spelled)
    const signSize = accidentalSize(placed.rows.rowHeight)

    const articulatedNotes = []
    for (const [, notes] of msm.in(part).chords()) {
        for (const note of notes) {
            const effectiveArtic = artics.find(a => {
                return a.noteid?.split(' ').includes(`#${note["xml:id"]}`)
            })

            const active = effectiveArtic?.id !== undefined && activeElements.includes(effectiveArtic.id)
            const alter = placed.accidentalOf(note)

            articulatedNotes.push((
                <ArticulatedNote
                    key={`articulatedNote_${rowId(note)}`}
                    note={note}
                    residual={residual}
                    stretchX={stretchX}
                    y={placed.yOf(note)}
                    accidental={alter === null ? null : { alter, size: signSize }}
                    selected={currentUnit?.notes.includes(note) || false}
                    evidence={activeEvidence.has(note['xml:id'])}
                    fill={active ? 'red' : effectiveArtic ? 'orange' : 'gray'}
                    onClick={(e) => {
                        if (effectiveArtic) {
                            if (effectiveArtic.id) setActiveElement(effectiveArtic.id)
                            return
                        }
                        if (!editable) return

                        if ((e.metaKey || e.shiftKey) && currentUnit !== undefined) {
                            if (currentUnit.notes.includes(note)) {
                                const shrunk = {
                                    ...currentUnit,
                                    notes: currentUnit.notes.filter(n => n !== note)
                                }

                                setCurrentUnit(shrunk)
                            }
                            else {
                                const expanded = {
                                    ...currentUnit,
                                    notes: [...currentUnit.notes, note]
                                }

                                setCurrentUnit(expanded)
                            }
                        }
                        else {
                            const newUnit: UnitWithDef = {
                                notes: [note],
                                aspects: new Set(),
                                name: v4()
                            }
                            setCurrentUnit(newUnit)
                        }
                    }}
                />
            ))
        }
    }

    const overlays = artics.map((artic, index) => {
        const def = getDefinition(mpm, 'articulationDef', artic.nameRef)
        return (
            <ArticulationOverlay
                key={`overlay_${artic.id ?? `${artic.date}_${index}`}`}
                instruction={artic}
                def={def ?? undefined}
                notes={allNotes}
                residual={residual}
                stretchX={stretchX}
                yOf={placed.yOf}
                active={artic.id !== undefined && activeElements.includes(artic.id)}
                onClick={() => artic.id && setActiveElement(artic.id)}
            />
        )
    })

    return (
        <div style={{ display: 'flex', alignItems: 'flex-start', width: '100vw' }}>
            <DeskToolbar>
                {editable && (<>
                    {/*
                        Unlabelled: a group caption is never the desk's own name.

                        The two unit controls stay mounted and disabled, with the readout between them
                        carrying the signal. Behind a `{currentUnit && …}` guard they would materialise
                        on the first click and shove the permanent `Insert Default` to the right,
                        leaving the one always-available control the one that never holds still.
                    */}
                    <ToolGroup>
                        <ToolbarButton
                            primary
                            icon={<Add fontSize='small' />}
                            label='Insert'
                            tooltip={currentUnit
                                ? 'Name this unit and write an articulation for its notes'
                                : 'Click a note on the plot to start a unit first'}
                            disabled={!currentUnit}
                            onClick={() => setUnitDialogOpen(true)}
                        >
                            Insert
                        </ToolbarButton>
                        {/*
                            The note count, not `currentUnit.name`. The name looks like the identifier
                            to reach for and is not one: a unit is born with `name: v4()` and only ever
                            gets a readable name inside `UnitDialog`, whose result goes straight to
                            `insert` and then clears the unit — so the name this bar could ever show is
                            a raw UUID, every time. What the user is actually building by clicking is
                            the set of notes, so that is what the readout counts.
                        */}
                        <ToolStatus width={112}>
                            {currentUnit ? `${currentUnit.notes.length} notes` : 'no unit'}
                        </ToolStatus>
                        <ToolbarButton
                            icon={<Clear fontSize='small' />}
                            label='Clear Unit'
                            tooltip={currentUnit
                                ? 'Drop the unit and start selecting again'
                                : 'No unit to clear'}
                            disabled={!currentUnit}
                            onClick={() => setCurrentUnit(undefined)}
                        >
                            Clear Unit
                        </ToolbarButton>
                    </ToolGroup>
                    <ToolGroup label='Default'>
                        <ToolbarButton
                            icon={<Add fontSize='small' />}
                            label='Insert Default'
                            tooltip='Write the part-wide default articulation, which needs no selection'
                            onClick={makeDefault}
                        >
                            Insert Default
                        </ToolbarButton>
                    </ToolGroup>
                </>)}
                <ToolGroup label='Roll'>
                    <SpelledToggle spelled={spelled} onChange={setSpelled} />
                </ToolGroup>
            </DeskToolbar>

            {/* The names of the octaves have a column of their own beside the scroller, as on the
                describe desk's roll, so that they stay in sight once the plot has been scrolled on. */}
            <PitchGutter rows={placed.rows} signature={placed.notation.signature} signatureY={SIGNATURE_Y} height={placed.height} />

            <div ref={scrollContainerRef} style={{ flex: 1, minWidth: 0, overflowX: 'auto', overflowY: 'hidden', position: 'relative' }}>
                <svg width={msm.end * stretchX} height={placed.height} style={{ display: 'block' }}>
                    <Octaves rows={placed.rows} width={msm.end * stretchX} stroke={palette.divider} />
                    {overlays}
                    {articulatedNotes}
                </svg>
            </div>

            {(unitDialogOpen && currentUnit) && (
                <UnitDialog
                    // Keyed by the unit, so a dialog opened on a different unit is a fresh mount
                    // with fresh fields. Re-seeding from an effect instead would write over
                    // whatever had been typed in the meantime.
                    key={currentUnit.name}
                    open={unitDialogOpen}
                    onClose={() => setUnitDialogOpen(false)}
                    unit={currentUnit}
                    durationMeasured={currentUnit.notes.some(
                        note => residual.of(note)?.tickDuration !== undefined
                    )}
                    onDone={(unit) => {
                        insert(unit)
                        setUnitDialogOpen(false)
                        setCurrentUnit(undefined)
                    }}
                />
            )}
        </div>
    )
}
