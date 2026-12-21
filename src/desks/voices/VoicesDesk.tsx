import { useCallback, useMemo, useState } from 'react';
import { useHotkeys } from 'react-hotkeys-hook';
import { Box, GlobalStyles, Menu, MenuItem, MenuList } from '@mui/material';
import type { ViewProps } from '../TransformerViewProps';
import { useScoreDocument } from '../../hooks/ScoreDocument';
import { useWorkDocument } from '../../hooks/WorkDocument';
import { voiceKey, voicesOf } from '../../fitting/voices';
import { Score } from '../../verovio/Score';
import { staffSpace } from '../../verovio/toolkit';
import { APP_BAR_HEIGHT } from '../../components/toolbar/EditorAppBar';
import { DeskToolbar } from '../../components/DeskToolbar';
import { ToolGroup } from '../../components/toolbar/ToolGroup';
import { ToolbarButton } from '../../components/toolbar/ToolbarButton';
import { ToolField } from '../../components/toolbar/ToolField';
import { paintParts, partStyles } from './paintParts';
import { colorForPart } from './partColors';
import { measureTicks, tickRange } from './measures';
import { PartsLegend } from './PartsLegend';
import { legendParts, type LegendPart } from './legendParts';
import { voiceLabel } from './voiceLabel';
import type { PartLayout, VoiceMove } from '../../fitting/transformers/voices/ProcessVoices';
import type { WorkVoices } from '../../model/workReducer';
import { useEditable } from '../../hooks/Editing';

/** What is selected for a move: notes picked in the score, or a voice over a stretch of bars. */
type Selection =
    | { kind: 'notes'; noteIDs: string[] }
    | { kind: 'range'; voice: string; from: number; to: number; noteIDs: string[] };

/**
 * Which MEI voice goes into which MSM part.
 *
 * The conversion makes one part per staff; here voices are combined into the parts a
 * performance is described in, the parts are named, and a note in the wrong layer is moved.
 *
 * Edits the one `ProcessVoices` call through `setVoices` rather than adding calls: the part
 * numbers it produces are what every other desk's `scope` names.
 */
export const VoicesDesk = ({ msm }: ViewProps) => {
    const editable = useEditable();
    const { mei } = useScoreDocument();
    const { voices: layout, setVoices } = useWorkDocument();

    const [selection, setSelection] = useState<Selection | null>(null);
    const [selectedParts, setSelectedParts] = useState<ReadonlySet<number>>(new Set());
    const [isolated, setIsolated] = useState<number | undefined>(undefined);
    const [sourceVoice, setSourceVoice] = useState('');
    /** A whole voice, picked out of the legend so it can be sent to a part of its own. */
    const [pickedVoice, setPickedVoice] = useState<string | undefined>(undefined);
    const [fromBar, setFromBar] = useState('');
    const [toBar, setToBar] = useState('');
    /**
     * The node the move menu hangs off: the button's own wrapper, not `document.activeElement`,
     * which is `<body>` after a click without focus. State, since `anchorEl` is read in render.
     */
    const [moveButton, setMoveButton] = useState<HTMLElement | null>(null);
    const [moveOpen, setMoveOpen] = useState(false);

    const voices = useMemo(() => voicesOf(msm), [msm]);

    /** Note `xml:id` ⇒ part, as the chain resolved it. The colours are this map. */
    const partOf = useMemo(
        () => new Map(msm.allNotes.map((note) => [note['xml:id'], note.part])),
        [msm],
    );

    const dates = useMemo(
        () => new Map(msm.allNotes.map((note) => [note['xml:id'], note.date])),
        [msm],
    );

    const bars = useMemo(() => (mei ? measureTicks(mei, dates) : new Map<number, number>()), [mei, dates]);

    const parts = useMemo(
        () =>
            legendParts(
                msm,
                voices,
                new Map(layout.parts.map((part) => [part.number, part.name])),
            ),
        [msm, voices, layout.parts],
    );

    const selectedIds = useMemo(
        () => new Set(selection?.noteIDs ?? []),
        [selection],
    );

    // Stable identity, so `Score` repaints without re-engraving.
    const paint = useCallback(
        (root: HTMLElement) => {
            paintParts(root, partOf, selectedIds, isolated);
        },
        [partOf, selectedIds, isolated],
    );

    const onNoteClick = useCallback(
        (id: string, event: React.MouseEvent) => {
            // A grace note or a tie continuation is in no part, so there is no MSM note to move.
            if (!partOf.has(id)) return;

            setSelection((current) => {
                if (event.metaKey || event.ctrlKey) {
                    const ids = new Set(current?.noteIDs ?? []);
                    if (ids.has(id)) ids.delete(id);
                    else ids.add(id);
                    return { kind: 'notes', noteIDs: [...ids] };
                }
                return { kind: 'notes', noteIDs: [id] };
            });
        },
        [partOf],
    );

    const selectRange = () => {
        const range = tickRange(bars, Number(fromBar), Number(toBar));
        if (!range || !sourceVoice) return;

        const noteIDs = msm.allNotes
            .filter(
                (note) =>
                    voiceKey(note) === sourceVoice &&
                    note.date >= range.from &&
                    note.date < range.to,
            )
            .map((note) => note['xml:id']);

        setSelection({ kind: 'range', voice: sourceVoice, from: range.from, to: range.to, noteIDs });
    };

    const moveTo = (part: number) => {
        setMoveOpen(false);

        // A whole voice is a layout fact, so it goes into `parts` rather than being appended as
        // a move.
        if (pickedVoice) {
            const moving = pickedVoice;
            setPickedVoice(undefined);
            setVoices((previous) => {
                const withoutIt = baseLayout(previous, parts).map((entry) => ({
                    ...entry,
                    voices: entry.voices.filter((key) => key !== moving),
                }));
                const placed = withoutIt.some((entry) => entry.number === part)
                    ? withoutIt.map((entry) =>
                          entry.number === part
                              ? { ...entry, voices: [...entry.voices, moving] }
                              : entry,
                      )
                    : [...withoutIt, { number: part, name: '', voices: [moving] }];
                return { ...previous, parts: tidy(placed, previous.moves) };
            });
            return;
        }

        if (!selection) return;
        setSelection(null);

        setVoices((previous) => {
            // A range keeps its meaning after the notes under it are re-selected; a note list
            // records only what a click picked.
            const move: VoiceMove =
                selection.kind === 'range'
                    ? {
                          part,
                          select: {
                              voice: selection.voice,
                              from: selection.from,
                              to: selection.to,
                          },
                      }
                    : { part, select: { noteIDs: selection.noteIDs } };

            // The destination joins the layout even with no voice in it: a part is what the
            // layout declares, and it is where the name lives.
            const base = baseLayout(previous, parts);
            const placed = base.some((entry) => entry.number === part)
                ? base
                : [...base, { number: part, name: '', voices: [] }];
            const moves = [...previous.moves, move];

            return { ...previous, parts: tidy(placed, moves), moves };
        });
    };

    const combine = () => {
        const [target, ...rest] = [...selectedParts].sort((a, b) => a - b);
        if (target === undefined || rest.length === 0) return;

        const folded = new Set(rest);
        const voiceKeys = parts
            .filter((part) => part.number === target || folded.has(part.number))
            .flatMap((part) => part.voices.map((voice) => voice.key));

        setSelectedParts(new Set([target]));
        setVoices((previous) => {
            const kept = previous.parts.filter((part) => !folded.has(part.number));
            const placed = kept.some((part) => part.number === target)
                ? kept.map((part) =>
                      part.number === target ? { ...part, voices: voiceKeys } : part,
                  )
                : [...kept, { number: target, name: '', voices: voiceKeys }];
            // The moves are re-pointed: folding the part away would take its name and leave its
            // notes where they were.
            const moves = previous.moves.map((move) =>
                folded.has(move.part) ? { ...move, part: target } : move,
            );

            return { ...previous, parts: tidy(placed, moves), moves };
        });
    };

    const rename = (part: number, name: string) => {
        setVoices((previous) => {
            const existing = previous.parts.find((entry) => entry.number === part);
            const voiceKeys = parts.find((entry) => entry.number === part)?.voices.map((v) => v.key) ?? [];
            return {
                ...previous,
                parts: existing
                    ? previous.parts.map((entry) =>
                          entry.number === part ? { ...entry, name } : entry,
                      )
                    : [...previous.parts, { number: part, name, voices: voiceKeys }].sort(
                          (a, b) => a.number - b.number,
                      ),
            };
        });
    };

    const selectPart = (part: number, additive: boolean) => {
        setSelectedParts((current) => {
            const next = new Set(additive ? current : []);
            if (next.has(part)) next.delete(part);
            else next.add(part);
            return next;
        });
    };

    const clear = useCallback(() => {
        setSelection(null);
        setPickedVoice(undefined);
        setSelectedParts(new Set());
    }, []);

    /**
     * Escape drops whatever is picked, bound on the document since the score has nothing
     * focusable. Form fields and an open menu handle Escape first.
     */
    useHotkeys('escape', clear, { enabled: editable }, [clear]);

    /** How many notes the move would take, or `undefined` while there is nothing to move. */
    const movingNotes = pickedVoice
        ? voices.find((voice) => voice.key === pickedVoice)?.notes
        : selection?.noteIDs.length;

    const moveLabel =
        movingNotes === undefined
            ? 'Move to…'
            : `Move ${String(movingNotes)} note${movingNotes === 1 ? '' : 's'}`;

    if (!mei) return null;

    return (
        <>
            <GlobalStyles styles={partStyles(staffSpace() * 0.15)} />

            {editable && (
                <DeskToolbar>
                    <ToolGroup label="Select">
                        <Box
                            component="select"
                            aria-label="Source voice"
                            value={sourceVoice}
                            onChange={(event: React.ChangeEvent<HTMLSelectElement>) => {
                                setSourceVoice(event.target.value);
                            }}
                            sx={{ height: 30, borderRadius: 1, border: '1px solid #e5e7eb' }}
                        >
                            <option value="">Voice…</option>
                            {voices.map((voice) => (
                                <option key={voice.key} value={voice.key}>
                                    {voiceLabel(voice)}
                                </option>
                            ))}
                        </Box>
                        <ToolField label="Bars" type="number" width={64} value={fromBar} onChange={setFromBar} />
                        <ToolField label="to" type="number" width={64} value={toBar} onChange={setToBar} />
                        <ToolbarButton
                            tooltip={sourceVoice && fromBar && toBar ? '' : 'Pick a voice and bars first'}
                            label="Select range"
                            disabled={!sourceVoice || !fromBar || !toBar}
                            onClick={selectRange}
                        >
                            Select
                        </ToolbarButton>
                    </ToolGroup>

                    <ToolGroup label="Edits">
                        {/* [knowledge] The menu hangs off this box: `ToolbarButton` forwards no
                            ref. The fixed width keeps a changing count from shifting the bar. */}
                        <Box ref={setMoveButton} sx={{ display: 'inline-flex', minWidth: 148 }}>
                        <ToolbarButton
                            primary
                            tooltip={pickedVoice || selection ? '' : 'Pick a voice or select notes first'}
                            label={moveLabel}
                            disabled={!selection && !pickedVoice}
                            onClick={() => {
                                setMoveOpen(true);
                            }}
                        >
                            {moveLabel}
                        </ToolbarButton>
                        </Box>
                        <ToolbarButton
                            tooltip={selectedParts.size > 1 ? 'Into the first selected part' : 'Select two parts or more'}
                            label="Combine"
                            disabled={selectedParts.size < 2}
                            onClick={combine}
                        >
                            Combine
                        </ToolbarButton>
                        <ToolbarButton
                            tooltip={selection ? 'Esc' : 'Nothing selected'}
                            label="Clear"
                            disabled={!selection && !pickedVoice && selectedParts.size === 0}
                            onClick={clear}
                        >
                            Clear
                        </ToolbarButton>
                    </ToolGroup>
                </DeskToolbar>
            )}

            <Menu
                open={moveOpen}
                anchorEl={moveButton}
                onClose={() => {
                    setMoveOpen(false);
                }}
            >
                <MenuList dense>
                    {parts.map((part) => (
                        <MenuItem
                            key={part.number}
                            onClick={() => {
                                moveTo(part.number);
                            }}
                        >
                            <Box
                                sx={{
                                    width: 12,
                                    height: 12,
                                    mr: 1,
                                    borderRadius: '2px',
                                    bgcolor: colorForPart(part.number),
                                }}
                            />
                            {part.name || `Part ${String(part.number)}`}
                        </MenuItem>
                    ))}
                    <MenuItem
                        onClick={() => {
                            moveTo(Math.max(0, ...parts.map((part) => part.number)) + 1);
                        }}
                    >
                        New part
                    </MenuItem>
                </MenuList>
            </Menu>

            <Box sx={{ display: 'flex', height: `calc(100vh - ${String(APP_BAR_HEIGHT)}px - 1rem)` }}>
                <PartsLegend
                    parts={parts}
                    selected={selectedParts}
                    selectedVoice={pickedVoice}
                    onSelect={selectPart}
                    onSelectVoice={setPickedVoice}
                    onRename={rename}
                    onIsolate={setIsolated}
                    editable={editable}
                />
                <Box sx={{ flexGrow: 1, overflow: 'auto', bgcolor: '#ffffff' }}>
                    <Score mei={mei} paint={paint} onNoteClick={editable ? onNoteClick : undefined} />
                </Box>
            </Box>
        </>
    );
};

/**
 * The layout a chain with no `ProcessVoices` call is implicitly running.
 *
 * Written out at the first edit: the transformer's `parts` are the whole layout, so a partial
 * one would drop every voice it does not mention.
 */
const asLayout = (parts: readonly LegendPart[]): PartLayout[] =>
    parts.map((part) => ({
        number: part.number,
        name: part.name,
        voices: part.voices.map((voice) => voice.key),
    }));

/** The layout an edit starts from: the one that is written, else the one being run implicitly. */
const baseLayout = (previous: WorkVoices, parts: readonly LegendPart[]): PartLayout[] =>
    previous.parts.length > 0 ? [...previous.parts] : asLayout(parts);

/**
 * The layout with the parts that hold nothing dropped, in order, so the numbering stays dense.
 * A move's destination stays.
 */
const tidy = (parts: readonly PartLayout[], moves: readonly VoiceMove[]): PartLayout[] => {
    const filled = new Set(moves.map((move) => move.part));
    return parts
        .filter((part) => part.voices.length > 0 || filled.has(part.number))
        .sort((a, b) => a.number - b.number);
};
