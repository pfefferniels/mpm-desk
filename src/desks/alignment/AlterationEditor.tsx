import {
    Box,
    IconButton,
    Popover,
    ToggleButton,
    ToggleButtonGroup,
    Tooltip,
    type PopoverActions,
} from "@mui/material";
import {
    Add,
    ChevronLeft,
    ChevronRight,
    InfoOutlined,
    Link,
    PlayArrow,
    Remove,
    RestartAlt,
    Stop,
    SwapVert,
} from "@mui/icons-material";
import { useCallback, useRef, useState, type ReactElement } from "react";
import type { Divergence } from "../../alignment/divergences";
import { choiceHeading, choiceLabel, labelOf, timestamp } from "../../alignment/readings";
import { pitchName } from "../../performance/pitch";
import { SIGN_KINDS, type Notation, type NoteEdit, type Outcome, type SignKind, type WrittenNoteInfo } from "../../alignment/transcription";
import { BarPreview } from "./BarPreview";

interface AlterationEditorProps {
    divergence?: Divergence;
    /** What the transcriber made of it, which is what the score shows */
    outcome?: Outcome;
    /** The notehead or cross it was opened on */
    anchor?: Element;
    /** The score on the page, for the bar to be drawn from */
    mei?: string;
    /** Colours a drawing of the score the way the page is coloured */
    paint: (root: HTMLElement) => void;
    /** The written-in note the reader clicked, where they clicked one */
    noteId?: string;
    /** Whether the reader has changed anything here */
    changed: boolean;
    /** The notes in this bar that this one could be the same note as, unpaired by the aligner. */
    counterparts?: readonly string[];
    /** Sound the recording at this place, or stop it; and whether it is sounding now */
    onHear?: () => void;
    hearing?: boolean;
    onChoose: (divergence: Divergence, notation: Notation, sign?: SignKind) => void;
    onEdit: (noteId: string, edit: NoteEdit) => void;
    /** Hand it back to the transcriber */
    onReset: (divergence: Divergence) => void;
    onClose: () => void;
}

/** What the score shows now, as the choice that would ask for it. */
const writtenAs = (outcome: Outcome | undefined): Notation => {
    switch (outcome?.written) {
        case "measured":
        case "mixed":
            return "measured";
        case "grace":
            return "grace";
        case "sign":
            return "sign";
        case "omitted":
        case "variant":
            return "auto";
        case "as-written":
            return "as-written";
        default:
            return "none";
    }
};

/** The signs a figure may be written as: the music font's glyph, and its name. */
const SIGNS: Record<SignKind, { glyph: string; name: string }> = {
    trill: { glyph: "\uE566", name: "Trill" },
    "mordent-upper": { glyph: "\uE56C", name: "Upper mordent" },
    "mordent-lower": { glyph: "\uE56D", name: "Lower mordent" },
    turn: { glyph: "\uE567", name: "Turn" },
};

/**
 * The ways of writing a divergence that are worth a button; not `auto` where it would only choose
 * between two that are offered.
 */
const choicesFor = (divergence: Divergence, outcome: Outcome | undefined): Notation[] => {
    const offers = outcome?.offers ?? [];
    if (divergence.kind === "added") {
        return offers.filter((offer) => offer !== "auto" && offer !== "as-written");
    }
    if (divergence.kind === "replaced" && divergence.reading === "unmatched-pair") return [];
    return offers.filter((offer) => offer === "auto" || offer === "none");
};

/** What happened and how it was read, for the info mark's tooltip. */
const accountOf = (divergence: Divergence, outcome: Outcome | undefined): string => {
    const what =
        divergence.kind === "added"
            ? `${divergence.pitches.slice(0, 8).map(pitchName).join(" ")}${
                  divergence.pitches.length > 8 ? " …" : ""
              } at ${timestamp(divergence.onsetMs)}`
            : divergence.kind === "replaced"
              ? `At ${timestamp(divergence.onsetMs)}, ${pitchName(divergence.pitches[0])} written, ${pitchName(
                    divergence.pitches[1],
                )} played`
              : `${String(divergence.scoreIds.length)} written`;
    return `${labelOf(divergence)}. ${what}. ${outcome?.because ?? divergence.because}`;
};

// [knowledge] Keep the tooltip non-interactive: placed above, it covers the notation choice and
// would take its click.
/** One small icon button, named by its tooltip. */
const Tool = ({
    name,
    disabled,
    active,
    onClick,
    children,
}: {
    name: string;
    disabled?: boolean;
    /** Pressed in: the tool is one that stays on until its question is answered */
    active?: boolean;
    onClick: () => void;
    children: ReactElement;
}) => (
    <Tooltip title={name} disableInteractive>
        <span>
            <IconButton
                size="small"
                aria-label={name}
                aria-pressed={active}
                color={active ? "primary" : "default"}
                disabled={disabled}
                onClick={onClick}
                sx={active ? { bgcolor: "action.selected" } : undefined}
            >
                {children}
            </IconButton>
        </span>
    </Tooltip>
);

/**
 * One thing the performer did differently, in its bar, with the controls to change how it is
 * written: the notation, its place in the bar, its length and its staff (also by arrow keys and
 * plus and minus).
 */
export const AlterationEditor = ({
    divergence,
    outcome,
    anchor,
    mei,
    paint,
    noteId,
    changed,
    counterparts,
    onHear,
    hearing,
    onChoose,
    onEdit,
    onReset,
    onClose,
}: AlterationEditorProps) => {
    // Placed again whenever its size changes: the bar is engraved after the card opens, and a card
    // opened low would grow past the window's edge.
    const position = useRef<PopoverActions>(null);
    const watching = useRef<ResizeObserver | undefined>(undefined);
    const watch = useCallback((paper: HTMLDivElement | null) => {
        watching.current?.disconnect();
        watching.current = undefined;
        if (!paper || typeof ResizeObserver === "undefined") return;
        watching.current = new ResizeObserver(() => position.current?.updatePosition());
        watching.current.observe(paper);
    }, []);

    // Which alteration is being matched to another note, by id, so that turning to the next
    // alteration leaves the matching behind
    const [matchingFor, setMatchingFor] = useState<string>();

    if (!divergence || !anchor) return null;
    const matching = matchingFor === divergence.id && (counterparts?.length ?? 0) > 0;

    const current = writtenAs(outcome);
    const choices = choicesFor(divergence, outcome);

    // The note the hands are on: the one clicked, or else the first that is not a grace note
    const notes = outcome?.notes ?? [];
    const note: WrittenNoteInfo | undefined =
        notes.find((entry) => entry.id === noteId) ?? notes.find((entry) => !entry.grace);
    const movable = note && !note.grace ? note : undefined;

    const at = movable ? movable.places.findIndex((place) => Math.abs(place - movable.onset) < 1e-6) : -1;
    const earlier = movable && at > 0 ? movable.places[at - 1] : undefined;
    const later = movable && at >= 0 && at < movable.places.length - 1 ? movable.places[at + 1] : undefined;

    const length = movable?.values ? movable.values.indexOf(movable.units ?? NaN) : -1;
    const longer = movable?.values && length > 0 ? movable.values[length - 1] : undefined;
    const shorter =
        movable?.values && length >= 0 && length < movable.values.length - 1
            ? movable.values[length + 1]
            : undefined;

    const otherStaff =
        movable && movable.staves.length > 1
            ? movable.staves[(movable.staves.indexOf(movable.staff) + 1) % movable.staves.length]
            : undefined;

    const move = (onset: number | undefined) => {
        if (movable && onset !== undefined) onEdit(movable.id, { onset });
    };
    const resize = (units: number | undefined) => {
        if (movable && units !== undefined) onEdit(movable.id, { units });
    };

    return (
        <Popover
            open
            action={position}
            anchorEl={anchor as HTMLElement}
            onClose={onClose}
            anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
            transformOrigin={{ vertical: "top", horizontal: "center" }}
            // Clicks pass through to the score, so a click on the next note moves there at once;
            // the score's handler closes this on a click elsewhere.
            sx={{ pointerEvents: "none" }}
            slotProps={{
                paper: {
                    ref: watch,
                    sx: { p: 1.5, minWidth: "17rem", maxWidth: "44rem", pointerEvents: "auto" },
                    onKeyDown: (event: React.KeyboardEvent) => {
                        if (event.key === "ArrowLeft") move(earlier);
                        else if (event.key === "ArrowRight") move(later);
                        else if (event.key === "+" || event.key === "=") resize(longer);
                        else if (event.key === "-") resize(shorter);
                        else return;
                        event.preventDefault();
                    },
                },
            }}
        >
            {mei && outcome?.measure !== undefined && (
                <BarPreview
                    mei={mei}
                    measure={outcome.measure}
                    paint={paint}
                    pickable={matching ? counterparts : undefined}
                    onPick={(picked) => {
                        setMatchingFor(undefined);
                        // The played key and the written note: whichever the card was opened on,
                        // the other is the one picked
                        if (divergence.kind === "added") {
                            const played = movable?.played ?? outcome.notes[0]?.played;
                            if (played) onEdit(played, { is: picked });
                        } else if (divergence.kind === "missing") {
                            const written = noteId && divergence.scoreIds.includes(noteId) ? noteId : divergence.scoreIds[0];
                            onEdit(picked, { is: written });
                        }
                    }}
                />
            )}

            {choices.length > 1 && (
                <ToggleButtonGroup
                    exclusive
                    fullWidth
                    size="small"
                    color="primary"
                    aria-label={choiceHeading(divergence)}
                    value={current}
                    onChange={(_, chosen: Notation | null) => {
                        if (chosen !== null) onChoose(divergence, chosen);
                    }}
                    sx={{ mt: 0.5 }}
                >
                    {choices.map((choice) => (
                        <ToggleButton
                            key={choice}
                            value={choice}
                            sx={{ textTransform: "none", py: 0.25, whiteSpace: "nowrap" }}
                        >
                            {choiceLabel(divergence, choice)}
                        </ToggleButton>
                    ))}
                </ToggleButtonGroup>
            )}

            {/* Which sign; the transcriber's guess is pressed in. */}
            {current === "sign" && (
                <ToggleButtonGroup
                    exclusive
                    fullWidth
                    size="small"
                    color="primary"
                    aria-label="Sign"
                    value={outcome?.sign ?? null}
                    onChange={(_, chosen: SignKind | null) => {
                        if (chosen !== null) onChoose(divergence, "sign", chosen);
                    }}
                    sx={{ mt: 0.5 }}
                >
                    {SIGN_KINDS.map((kind) => (
                        <Tooltip key={kind} title={SIGNS[kind].name} disableInteractive>
                            <ToggleButton
                                value={kind}
                                aria-label={SIGNS[kind].name}
                                sx={{ py: 0, fontFamily: "'Bravura Text'", fontSize: "1.25rem", lineHeight: 1.6 }}
                            >
                                {SIGNS[kind].glyph}
                            </ToggleButton>
                        </Tooltip>
                    ))}
                </ToggleButtonGroup>
            )}

            <Box sx={{ mt: 0.75, display: "flex", alignItems: "center", gap: 0.25 }}>
                {onHear && (
                    <>
                        <Tool name={hearing ? "Stop" : "Hear it"} active={hearing} onClick={onHear}>
                            {hearing ? <Stop fontSize="small" /> : <PlayArrow fontSize="small" />}
                        </Tool>
                        <Box sx={{ width: 12 }} />
                    </>
                )}
                {movable && (
                    <>
                        <Tool name="Earlier" disabled={earlier === undefined} onClick={() => move(earlier)}>
                            <ChevronLeft fontSize="small" />
                        </Tool>
                        <Tool name="Later" disabled={later === undefined} onClick={() => move(later)}>
                            <ChevronRight fontSize="small" />
                        </Tool>
                        <Box sx={{ width: 12 }} />
                        <Tool name="Shorter" disabled={shorter === undefined} onClick={() => resize(shorter)}>
                            <Remove fontSize="small" />
                        </Tool>
                        <Tool name="Longer" disabled={longer === undefined} onClick={() => resize(longer)}>
                            <Add fontSize="small" />
                        </Tool>
                        <Box sx={{ width: 12 }} />
                        <Tool
                            name="Other staff"
                            disabled={otherStaff === undefined}
                            onClick={() => {
                                if (otherStaff) onEdit(movable.id, { staff: otherStaff });
                            }}
                        >
                            <SwapVert fontSize="small" />
                        </Tool>
                    </>
                )}
                {(counterparts?.length ?? 0) > 0 && (
                    <>
                        {movable && <Box sx={{ width: 12 }} />}
                        <Tool
                            name={
                                divergence.kind === "added" ? "Match a written note" : "Match a played note"
                            }
                            active={matching}
                            onClick={() => {
                                setMatchingFor(matching ? undefined : divergence.id);
                            }}
                        >
                            <Link fontSize="small" />
                        </Tool>
                    </>
                )}
                <Box sx={{ flexGrow: 1 }} />
                {changed && (
                    <Tool
                        name="Back to automatic"
                        onClick={() => {
                            onReset(divergence);
                        }}
                    >
                        <RestartAlt fontSize="small" />
                    </Tool>
                )}
                <Tooltip title={accountOf(divergence, outcome)} disableInteractive>
                    <InfoOutlined
                        fontSize="small"
                        aria-label="What this is"
                        sx={{ color: "text.disabled", mx: 0.5 }}
                    />
                </Tooltip>
            </Box>
        </Popover>
    );
};
