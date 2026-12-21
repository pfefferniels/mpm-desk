
import { ScopedTransformerViewProps } from "../TransformerViewProps"
import { useMemo, useState } from "react"
import { useHotkeys } from "react-hotkeys-hook"
import { useScrollRegistration } from "../../hooks/useScrollRegistration"
import { CombineAdjacentRubatos } from "../../fitting/transformers/rubato/CombineAdjacentRubatos"
import { InsertRubato } from "../../fitting/transformers/rubato/InsertRubato"
import type { InsertRubatoOptions } from "../../fitting/transformers/rubato/InsertRubato"
import { performedInstructions } from "../../fitting/instructions/index"
import { RubatoInstruction } from "./RubatoInstruction"
import { DatesRow, Frame } from "./DatesRow"
import { useSymbolicZoom } from "../../hooks/ZoomProvider"
import { useCallSelection } from "../../hooks/CallSelection"
import { useCallMenu } from "../../components/CallMenu"
import { useEditable } from "../../hooks/Editing"
import { DeskToolbar } from "../../components/DeskToolbar"
import { ToolGroup } from "../../components/toolbar/ToolGroup"
import { ToolbarButton } from "../../components/toolbar/ToolbarButton"
import { Add, Clear, Merge } from "@mui/icons-material"
import { usePiano } from "../../performance/piano"

/**
 * The rubato desk: each chord's score date against where the recording put it on the tick grid,
 * with rubato held out, and the rubatos the document holds drawn below.
 *
 * With a call selected, the dates it was fitted to are marked.
 */
export const RubatoDesk = ({ msm, mpm, residual, addTransformer, part }: ScopedTransformerViewProps<InsertRubato | CombineAdjacentRubatos>) => {
    const { activeElements, setActiveElement, activeEvidence } = useCallSelection();
    const { forElement } = useCallMenu();
    const editable = useEditable()
    const { play, stop } = usePiano()
    const [frame, setFrame] = useState<Frame>()
    const stretchX = useSymbolicZoom()

    const marginLeft = 200
    const scrollContainerRef = useScrollRegistration('rubato-desk', 'symbolic')

    const svgWidth = msm.end * stretchX
    const svgHeight = 200
    const stretchY = 5
    const height = 20

    const handleInsertRubato = () => {
        if (!frame || !frame.length) return

        addTransformer(new InsertRubato({
            scope: part,
            ...(frame as Omit<InsertRubatoOptions, 'scope'>)
        }))
    }

    const handleCombine = () => {
        addTransformer(new CombineAdjacentRubatos({
            intensityTolerance: 0.2,
            compressionTolerance: 0.2,
            scope: part
        }))
    }

    const handleInsertDelay = () => {
        // TODO
    }

    const addMarker = (date: number) => {
        setFrame(prev => {
            if (!prev || prev.length !== undefined) return { date }
            // Either order of clicks marks the same stretch: the second one is an end, not a
            // direction, and a negative `@frameLength` is not a frame.
            return { date: Math.min(prev.date, date), length: Math.abs(date - prev.date) }
        })
    }

    const allRubatos = performedInstructions(mpm, 'rubato', part)

    useHotkeys('escape', () => setFrame(undefined), { enabled: editable && frame !== undefined })
    useHotkeys('c', handleCombine, { enabled: editable && allRubatos.length > 1, preventDefault: true }, [handleCombine])
    const chords = msm.in(part).chords()

    /** The dates of this part's chords any of whose notes a selected call was fitted to. */
    const evidenceDates = useMemo(
        () => new Set(
            msm.in(part).notes()
                .filter(note => activeEvidence.has(note['xml:id']))
                .map(note => note.date)
        ),
        [msm, part, activeEvidence]
    )

    const rubatoElements = allRubatos.map(rubato => {
        const notes = msm.in(part).notes()
        // An absent `@frameLength` (inherited from a `rubatoDef`, which the fitting does not
        // model) counts as zero: the rubato draws where it stands and covers no note.
        const frameLength = rubato.frameLength ?? 0
        const affected = new Set(
            notes
                .filter(note => note.date >= rubato.date && note.date < rubato.date + frameLength)
                .map(note => note.date)
        )

        // A rubato without an `@xml:id` cannot be traced to its call, so it neither lights up
        // nor selects.
        const id = rubato.id

        return (
            <g key={`rubatoInstruction_${rubato.date}`} onContextMenu={forElement(id)}>
            <RubatoInstruction
                active={id !== undefined && activeElements.includes(id)}
                rubato={rubato}
                onsetDates={Array.from(affected)}
                stretchX={stretchX}
                height={height * stretchY}
                chords={chords}
                play={play}
                stop={stop}
                onClick={() => {
                    if (id !== undefined) setActiveElement(id)
                }}
            />
            </g>
        )
    })

    // `needsChoice` keeps the desk shut until a residual exists. Below the hooks, so that the
    // hooks called stay the same.
    if (!residual) return null

    return (
        <div ref={scrollContainerRef} style={{ width: '100vw', overflow: 'scroll' }}>
            {editable && <DeskToolbar>
                <ToolGroup>
                    <ToolbarButton
                        primary
                        icon={<Add />}
                        label='Insert'
                        tooltip={!frame?.length ? 'Mark a frame first' : ''}
                        disabled={!frame?.length}
                        onClick={handleInsertRubato}
                    >
                        Insert
                    </ToolbarButton>
                    {/* [knowledge] Kept, disabled, while `handleInsertDelay` is a TODO: it records
                        that an absolute delay belongs on this desk. */}
                    <ToolbarButton
                        icon={<Add />}
                        label='Insert Absolute Delay'
                        tooltip='Not implemented yet'
                        disabled
                        onClick={handleInsertDelay}
                    >
                        Insert Absolute Delay
                    </ToolbarButton>
                    <ToolbarButton
                        icon={<Merge />}
                        label='Combine'
                        tooltip={allRubatos.length <= 1 ? 'Needs two or more rubatos' : 'Merges similar neighbours (C)'}
                        disabled={allRubatos.length <= 1}
                        onClick={handleCombine}
                    >
                        Combine
                    </ToolbarButton>
                    <ToolbarButton
                        icon={<Clear />}
                        label='Clear Frame'
                        tooltip={!frame ? 'No frame marked' : 'Esc'}
                        disabled={!frame}
                        onClick={() => setFrame(undefined)}
                    >
                        Clear Frame
                    </ToolbarButton>
                </ToolGroup>
            </DeskToolbar>}

            <svg
                width={svgWidth + marginLeft}
                height={svgHeight * 2}
                viewBox={`${-marginLeft} 0 ${svgWidth + marginLeft} ${svgHeight}`}
            >
                <g transform={`translate(0, ${0 * stretchY})`}>
                    <DatesRow
                        frame={frame}
                        height={height * stretchY}
                        stretchX={stretchX}
                        width={svgWidth}
                        chords={chords}
                        residual={residual}
                        onPickDate={editable ? addMarker : undefined}
                        evidenceDates={evidenceDates}
                        instructions={rubatoElements}
                    />
                </g>
            </svg>
        </div>
    )
}
