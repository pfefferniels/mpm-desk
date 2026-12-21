import { useMemo, useState } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import type { ScopedTransformerViewProps } from "../TransformerViewProps";
import { type ArpeggioPlacement, InsertTemporalSpread, spreadsGraces } from "../../fitting/transformers/ornamentation/InsertTemporalSpread";
import type { OrnamentSpread } from "espressivo";
import { ornamentDefinition, performedInstructions, type Instruction } from "../../fitting/instructions/index";
import { frameIn } from "./spreadFrame";
import { onsetSeconds, releaseSeconds } from "../noteTiming";
import { ChordSpread } from "./ChordSpread";
import { GraceSpread } from "./GraceSpread";
import { GRACE_COLOUR, graceFiguresOf, soundingNotesOf } from "./graceFigures";
import { TextField, Select, MenuItem, Button, FormControl, InputLabel, Dialog, DialogContent, DialogActions, DialogTitle, Stack } from "@mui/material";
import { DeskToolbar } from "../../components/DeskToolbar";
import { ToolGroup } from "../../components/toolbar/ToolGroup";
import { ToolbarButton } from "../../components/toolbar/ToolbarButton";
import { ToolField } from "../../components/toolbar/ToolField";
import { usePhysicalZoom } from "../../hooks/ZoomProvider";
import { useScrollRegistration } from "../../hooks/useScrollRegistration";
import { Add, DeleteOutline } from "@mui/icons-material";
import { TempoVariance } from "./TempoVariance";
import { TemporalSpreadInstruction } from "./TemporalSpreadInstruction";
import { useTimeMapping } from "../../hooks/useTimeMapping";
import { useCallSelection } from "../../hooks/CallSelection";
import { useCallMenu } from "../../components/CallMenu";
import { isCallOf } from "../../fitting/calls";;
import { useNumberField } from "../../hooks/useNumberField";
import { SilentOrnaments } from "../SilentOrnaments";
import { useEditable } from "../../hooks/Editing";

/**
 * How each chord was rolled and each grace figure played, in the recording's own milliseconds,
 * with the spreads written for them.
 *
 * Insert writes the selected chord or figure as an `InsertTemporalSpread`, over a date or a
 * group. Rolls and grace figures each have a default of their own.
 */
export const TemporalSpreadDesk = ({ msm, mpm, part, addTransformer }: ScopedTransformerViewProps<InsertTemporalSpread>) => {
    const editable = useEditable()

    /**
     * Which insert the dialog collects options for, so that "Insert Default" means the default
     * even while a chord is selected.
     */
    const [insert, setInsert] = useState<'chord' | 'default'>()

    const [currentDate, setCurrentDate] = useState<number>()

    /** The grace figure Insert would write, by group; choosing one lets go of the chord. */
    const [currentGroup, setCurrentGroup] = useState<string>()
    const [placement, setPlacement] = useState<ArpeggioPlacement>('estimate');
    useHotkeys(
        'escape',
        () => {
            setCurrentDate(undefined);
            setCurrentGroup(undefined);
        },
        { enabled: currentDate !== undefined || currentGroup !== undefined },
    );

    /**
     * How long a chord's roll has to be, in ms, before the default insert writes a spread for it.
     * Zero spreads every chord not struck at once; an empty or invalid box falls back to 35.
     */
    const durationThreshold = useNumberField(35, value => value >= 0);

    // Read only by the tempo-curve preview, which divides by it.
    const beatLength = useNumberField(720, value => value > 0);

    const stretchX = usePhysicalZoom()
    const { tickToSeconds } = useTimeMapping(msm)
    const { calls, activeElements, activeEvidence, setActiveElement, removeCall } = useCallSelection()
    const { forElement } = useCallMenu()

    // [knowledge] Look up by scope: `InsertTemporalSpread` writes one default per part. A spread
    // over grace figures names no date either, and is no default of the rolls.
    const spreadCalls = calls.filter(isCallOf('InsertTemporalSpread'))
    const defaultCall = spreadCalls
        .find(t => t.options.scope === part && !spreadsGraces(t.options) && !('date' in t.options))

    // The call that writes every grace figure of the scope at once, which names no group.
    const defaultFiguresCall = spreadCalls
        .find(t => t.options.scope === part && 'graces' in t.options)

    const averageBPM = useMemo(() => {
        const notes = msm.allNotes
        if (notes.length < 2) return 120
        const firstNote = notes.reduce((a, b) => a.date < b.date ? a : b)
        const lastNote = notes.reduce((a, b) => a.date > b.date ? a : b)
        const totalTicks = lastNote.date - firstNote.date
        const totalSeconds = onsetSeconds(lastNote) - onsetSeconds(firstNote)
        if (totalSeconds <= 0 || totalTicks <= 0) return 120
        return (totalTicks / beatLength.value) / (totalSeconds / 60)
    }, [msm, beatLength.value])

    const scrollContainerRef = useScrollRegistration('temporal-spread-desk', 'physical');

    // Rolls and grace figures alike: every ornament whose definition spreads notes over a frame.
    // A figure names its principal (`@noteid`); a roll does not.
    const temporalSpreads = useMemo(
        () => performedInstructions(mpm, 'ornament', part)
            .map(ornament => ({
                ...ornament,
                def: ornamentDefinition(mpm, ornament.nameRef)?.spread ?? undefined
            }))
            .filter((spread): spread is (Instruction<'ornament'> & { def: OrnamentSpread }) => spread.def !== undefined),
        [mpm, part]
    )

    const transform = () => {
        // [knowledge] Branch on `insert`, not on `currentDate`: "Insert Default" must write the
        // default while a chord is still selected.
        if (insert === 'chord' && currentDate !== undefined) {
            addTransformer(new InsertTemporalSpread({
                scope: part,
                placement,
                noteOffShiftTolerance: 2,
                date: currentDate,
            }))
        }
        else {
            addTransformer(new InsertTemporalSpread({
                scope: part,
                placement,
                noteOffShiftTolerance: 2,
                durationThreshold: durationThreshold.value
            }))
        }
    }

    const height = 250;
    const instructionHeight = 40;

    // Longest first, so that where two frames overlap the shorter is drawn on top and both stay
    // within reach of the pointer: a figure's lead and the roll of the chord it leads into.
    const tickBasedSpreads = temporalSpreads
        .flatMap(s => {
            const frame = frameIn(s.def, 'ticks');
            return frame ? [{ ...s, frame }] : [];
        })
        .sort((a, b) => b.frame.length - a.frame.length);

    // The scope's grace groups, with the notes each sounded.
    const figures = useMemo(
        () => graceFiguresOf(msm, part)
            // Only figures with one reading. One without a strike is kept and drawn as such.
            .filter(figure => figure.readings === 1)
            .map(figure => ({
                ...figure,
                notes: soundingNotesOf(
                    figure,
                    msm.allNotes.find(note => note['xml:id'] === figure.principal),
                ),
            })),
        [msm, part],
    );
    const figureOf = (noteid: string | undefined) =>
        noteid === undefined ? undefined : figures.find(figure => `#${figure.principal}` === noteid);
    const writtenFigure = (principal: string) =>
        temporalSpreads.find(s => s.noteid === `#${principal}`)
    const selectedFigure = figures.find(figure => figure.group === currentGroup && figure.strike !== undefined)
    const hasFigures = figures.some(figure => figure.strike !== undefined)

    // [knowledge] Scoped: `InsertTemporalSpread` frames the chord as `in(scope).chords()`.
    const chordsByDate = useMemo(() => msm.in(part).chords(), [msm, part]);

    const chords = []
    for (const notes of chordsByDate.values()) {
        const chordNotes = notes.slice().sort((a, b) => onsetSeconds(a) - onsetSeconds(b))
        if (!chordNotes.length) continue

        const date = chordNotes[0].date
        // The roll written for the chord, and not a figure on one of its notes.
        const existingSpread = temporalSpreads.find(s => s.date === date && s.noteid === undefined)

        chords.push((
            <ChordSpread
                key={`chordNotes_${chordNotes[0]["xml:id"]}`}
                notes={chordNotes}
                stretch={stretchX}
                height={height}
                spread={existingSpread?.def}
                onClick={editable ? () => { setCurrentDate(date); setCurrentGroup(undefined) } : undefined}
                evidence={chordNotes.some(note => activeEvidence.has(note['xml:id']))}
                // `!== undefined`: tick 0 is a real chord.
                placement={currentDate !== undefined && date === currentDate ? placement : undefined}
            />
        ))
    }

    return (
        <div>
            <DeskToolbar>
                {editable && (
                    <>
                        <ToolGroup>
                            <ToolbarButton
                                primary
                                icon={<Add />}
                                label='Insert'
                                tooltip={selectedFigure !== undefined
                                    ? writtenFigure(selectedFigure.principal) ? 'Already written' : ''
                                    : currentDate === undefined ? 'Select a chord or a grace figure first' : ''}
                                disabled={selectedFigure !== undefined
                                    ? writtenFigure(selectedFigure.principal) !== undefined
                                    : currentDate === undefined}
                                onClick={() => {
                                    // A figure is written as played, so it has no dialog.
                                    if (selectedFigure !== undefined) {
                                        addTransformer(new InsertTemporalSpread({ scope: part, group: selectedFigure.group }))
                                        setCurrentGroup(undefined)
                                    }
                                    else setInsert('chord')
                                }}
                            >
                                Insert
                            </ToolbarButton>
                        </ToolGroup>
                        <ToolGroup label='Default'>
                            <ToolbarButton
                                icon={<Add />}
                                label='Insert Default'
                                tooltip={defaultCall ? 'Already inserted' : ''}
                                disabled={defaultCall !== undefined}
                                onClick={() => setInsert('default')}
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
                        <ToolGroup label='Grace Notes'>
                            <ToolbarButton
                                icon={<Add />}
                                label='Insert All'
                                tooltip={defaultFiguresCall ? 'Already inserted' : hasFigures ? '' : 'No grace figures here'}
                                disabled={defaultFiguresCall !== undefined || !hasFigures}
                                onClick={() => addTransformer(new InsertTemporalSpread({ scope: part, graces: 'all' }))}
                            >
                                Insert All
                            </ToolbarButton>
                            <ToolbarButton
                                icon={<DeleteOutline />}
                                label='Remove All'
                                tooltip={defaultFiguresCall ? '' : 'Not inserted'}
                                disabled={!defaultFiguresCall}
                                onClick={() => { if (defaultFiguresCall) removeCall(defaultFiguresCall.id) }}
                            >
                                Remove All
                            </ToolbarButton>
                        </ToolGroup>
                    </>
                )}
                <ToolGroup label='View'>
                    <ToolField
                        label='Beat Length'
                        type='number'
                        width={84}
                        value={beatLength.text}
                        onChange={beatLength.setText}
                    />
                </ToolGroup>
                {editable && (
                    <ToolGroup>
                        <SilentOrnaments mpm={mpm} scope={part} />
                    </ToolGroup>
                )}
            </DeskToolbar>

            <div style={{ position: 'relative', width: '80vw' }}>
                <svg style={{ position: 'absolute', left: 0, top: 0, width: 30, height: height, pointerEvents: 'none', zIndex: 1 }}>
                    {[20, 40, 60, 80, 100].map(bpm => (
                        <text key={`label_${bpm}`} x={4} y={height - bpm + 4} fill="black" fontSize={12}>{bpm}</text>
                    ))}
                </svg>
                <div ref={scrollContainerRef} style={{ overflow: 'scroll' }}>
                    <svg width={Math.max(...msm.allNotes.map(releaseSeconds)) * stretchX} height={height + instructionHeight + 30}>
                        {/* Under the chords, which stay within reach inside a figure's lead. */}
                        <g>
                            {figures.map(figure => {
                                // Chooses the figure for Insert and selects its call.
                                const written = writtenFigure(figure.principal)?.id
                                return (
                                    <g key={`graceFigure_${figure.group}`} onContextMenu={forElement(written)}>
                                    <GraceSpread
                                        figure={figure}
                                        notes={figure.notes}
                                        stretch={stretchX}
                                        height={height}
                                        selected={figure.group === currentGroup}
                                        onClick={editable || written !== undefined
                                            ? () => {
                                                if (editable) {
                                                    setCurrentGroup(figure.group)
                                                    setCurrentDate(undefined)
                                                }
                                                if (written !== undefined) setActiveElement(written)
                                            }
                                            : undefined}
                                        evidence={figure.ids.some(id => activeEvidence.has(id))}
                                    />
                                    </g>
                                )
                            })}
                        </g>
                        <g>
                            {chords}
                        </g>
                        <TempoVariance
                            msm={msm}
                            part={part}
                            beatLength={beatLength.value}
                        />
                        {tickToSeconds && tickBasedSpreads.length > 0 && (
                            <g transform={`translate(0, ${height + 10})`}>
                                {tickBasedSpreads.map((ornament, index) => (
                                    <g key={`spreadInstruction_${ornament.id ?? `${ornament.date}_${index}`}`} onContextMenu={forElement(ornament.id)}>
                                    <TemporalSpreadInstruction
                                        ornament={ornament}
                                        spread={ornament.def}
                                        frame={ornament.frame}
                                        // What the ornament orders: the chord at its date, or
                                        // the figure that leads to the principal it names.
                                        notes={ornament.noteid === undefined
                                            ? chordsByDate.get(ornament.date) ?? []
                                            : figureOf(ornament.noteid)?.notes ?? []}
                                        colour={ornament.noteid === undefined ? undefined : GRACE_COLOUR}
                                        tickToSeconds={tickToSeconds}
                                        stretch={stretchX}
                                        height={instructionHeight}
                                        active={ornament.id !== undefined && activeElements.includes(ornament.id)}
                                        onClick={() => ornament.id && setActiveElement(ornament.id)}
                                        beatLength={beatLength.value}
                                        refBPM={averageBPM}
                                    />
                                    </g>
                                ))}
                            </g>
                        )}
                    </svg>
                </div>
            </div>
            <Dialog
                open={insert !== undefined}
                // Closing keeps the chord selected; cancelling is about the dialog.
                onClose={() => setInsert(undefined)}
            >
                <DialogTitle>
                    {insert === 'chord' ? `Temporal Spread @${currentDate}` : 'Insert Default'}
                </DialogTitle>
                <DialogContent>
                    <Stack direction="row" spacing={2} alignItems="center" m={2}>
                        <FormControl fullWidth>
                            <InputLabel id="placement-select-label">Placement</InputLabel>
                            <Select
                                labelId="placement-select-label"
                                id="placement-select"
                                onChange={(e) => setPlacement(e.target.value as ArpeggioPlacement)}
                                defaultValue="none"
                                value={placement}
                            >
                                <MenuItem value="on-beat">On Beat</MenuItem>
                                <MenuItem value="before-beat">Before Beat</MenuItem>
                                <MenuItem value="estimate">Estimate</MenuItem>
                                <MenuItem value="none">None (fallback to default)</MenuItem>
                            </Select>
                        </FormControl>

                        {insert === 'default' && (
                            <FormControl>
                                <TextField
                                    label="Duration Threshold (ms)"
                                    helperText="Shorter rolls are left alone"
                                    type="number"
                                    value={durationThreshold.text}
                                    onChange={(e) => durationThreshold.setText(e.target.value)}
                                    InputLabelProps={{ shrink: true }}
                                    variant="outlined"
                                    fullWidth
                                />
                            </FormControl>
                        )}
                    </Stack>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => {
                        transform();
                        setInsert(undefined)
                        // Confirming spends the chord, or a second Insert would duplicate its call.
                        setCurrentDate(undefined)
                    }}>
                        Insert
                    </Button>
                </DialogActions>
            </Dialog>
        </div >
    )
}
