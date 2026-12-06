import type { Ref } from 'react';
import {
    AppBar,
    Box,
    CircularProgress,
    Divider,
    MenuItem,
    Select,
    Slider,
    Stack,
    Typography,
} from '@mui/material';
import type { Theme } from '@mui/material/styles';
import { PlayArrow, Redo, Save, Stop, Undo, UploadFile, ZoomIn } from '@mui/icons-material';
import type { Scope } from '../../fitting/instructions/index';
import type { DeskHelp } from '../../desks/DeskSwitch';
import type { PartOption, ScopeLock } from '../../desks/scopeLock';
import { usePlayback } from '../../hooks/PlaybackProvider';
import { useWorkDocument } from '../../hooks/WorkDocument';
import { useEditable } from '../../hooks/Editing';
import { ZOOM_MAX, ZOOM_MIN, ZOOM_STEP, useZoom } from '../../hooks/ZoomProvider';
import { sampleLoadingHint, useSampleLoading } from '../../performance/piano';
import { shortcut } from '../../utils/shortcut';
import { SampleProgress } from '../SampleLoading';
import { DeskHelpButton } from './DeskHelpButton';
import { ToolbarButton } from './ToolbarButton';

interface EditorAppBarProps {
    /**
     * Row two's node, as a callback ref. The desks portal their controls into it — see the
     * note beside `deskRow` in `App.tsx` for why it reaches them through state and not a ref.
     */
    deskRowRef: Ref<HTMLDivElement>;
    /** What the open desk calls itself, off the registry — `displayName ?? aspect`. */
    deskName: string;
    /**
     * What that desk is for and what can be done on it, off the registry too.
     *
     * Optional only because `deskName` falls back to a selection the registry does not hold, and
     * there is nothing to describe about a desk that is not there.
     */
    help?: DeskHelp;
    /**
     * The parts of the score, ascending, for the scope picker — each with the name the voice
     * layout gives it, or `Part n` where nothing has named it.
     */
    parts: readonly PartOption[];
    scope: Scope;
    setScope: (scope: Scope) => void;
    /**
     * Which scopes the open desk may not write into — see `scopeLock.ts`. Those options are
     * offered but unselectable, each with a note saying which scope was set in its place. Not
     * hidden: a picker that loses its options teaches nothing.
     */
    scopeLock: ScopeLock;
    /** True while the chain is refitting. */
    pending: boolean;
    /** True when the document has changed since the last save. */
    dirty: boolean;
    /** Whether the reconstruction has anything to hear yet. */
    canPlay: boolean;
    /** False where there is nothing to write — no MEI, or an empty chain. */
    canSave: boolean;
    onSave: () => void;
    onOpen: () => void;
}

/** How wide the fit indicator's slot is, occupied or not. See the note where it is rendered. */
const STATUS_WIDTH = 92;

/**
 * Where the bar is laid out for a phone: below `sm`, which is 600px, so every phone held upright
 * and none of the windows the bar was drawn for.
 *
 * Row one does not fit there as it stands. Its fixed slots alone come to some 430px against a
 * phone's 390, so the one slot that shrinks, the title, shrank to nothing, and the author, which
 * does not shrink, spilled out of it over the Play button. Below this the row gives up what a
 * reader of a phone can spare (see each slot), and what still does not fit scrolls sideways, as
 * row two always has, rather than shrinking the title away.
 */
const PHONE = (theme: Theme) => theme.breakpoints.down('sm');

/** Out of sight and still read out, which is what a word in a live region has to stay. */
const visuallyHidden = {
    position: 'absolute',
    width: 1,
    height: 1,
    overflow: 'hidden',
    clip: 'rect(0 0 0 0)',
    whiteSpace: 'nowrap',
} as const;

/** One row of the bar. Both rows are this tall, and neither ever changes height — see below. */
const ROW_HEIGHT = 44;

/**
 * How much of the window the bar occupies, for a desk that has to size itself against what is
 * left. It is `position: sticky`, so it takes its height out of the desk's share of the viewport
 * without any layout saying so — a desk written as `height: 70vh` overflows a short window and
 * leaves a wide one part empty, which is what the markup desk did before it read this.
 */
export const APP_BAR_HEIGHT = 2 * ROW_HEIGHT;

/**
 * One line of the scope picker: the scope's name, and — where it is locked — the scope that has
 * been set in its place, in the free space at the right of the row.
 *
 * The note stands with the option it explains rather than under the list, and says only which
 * scope took it: the reader picking a part for a tempo knows what a part map does to a global
 * one, and a sentence that has to be read to the end explains nothing on the second visit.
 *
 * A fragment, not a component wrapping the `MenuItem`. MUI's `Select` reads its children's
 * `value` and clones them to make the list, so the `MenuItem` has to stay the direct child.
 */
const ScopeOption = ({ label, note }: { label: string; note?: string }) => (
    <>
        {label}
        {note !== undefined && (
            <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto', pl: 2 }}>
                {note}
            </Typography>
        )}
    </>
);

/**
 * The editor's chrome, in two rows.
 *
 * Row one is what is true of the **document**: what it is called, whether it is saved, what can
 * be undone, what is playing, which part is in scope, how far it is zoomed, and whether the
 * chain is still running. Row two is what is true of the **open desk**, and is where every desk
 * portals its own controls.
 *
 * The split is what says where the app ends and the desk begins.
 *
 * ## Nothing here changes shape
 *
 * Every slot in row one is fixed-width except the title, which truncates. The dirty dot fades
 * rather than mounting, the fit indicator holds its width whether or not it has anything to say,
 * and Play is disabled rather than hidden when there is nothing to hear. A control that mounts
 * and unmounts moves every control to the right of it, and changes the bar's height, which
 * pushes the plot below up and down while you work.
 *
 * On a phone a few of those widths are smaller and the author is left out, and the row scrolls
 * sideways where it still does not fit (see `PHONE`). Each width is still fixed there, and both
 * rows keep their height.
 *
 * ## In the viewer
 *
 * What edits the document goes — the unsaved dot, Undo and Redo, Open and Save — and what reads
 * it stays: the title, playback, the scope, the zoom. Removed rather than disabled, unlike the
 * rule above: those controls are not unavailable for a moment, they are not part of a viewer.
 *
 * ## Why row one places its own rules and row two does not
 *
 * `ToolGroup` draws its own left border unless it is first, which is right for a row whose
 * contents are unknown until a desk arrives. Row one is a fixed composition with a `flexGrow`
 * spacer in the middle of it, and an automatic rule would land immediately after that gap. So
 * the rules here are `<Divider>`s placed by hand, and only row two's are automatic.
 */
export const EditorAppBar = ({
    deskRowRef,
    deskName,
    help,
    parts,
    scope,
    setScope,
    scopeLock,
    pending,
    dirty,
    canPlay,
    canSave,
    onSave,
    onOpen,
}: EditorAppBarProps) => {
    const { metadata, undo, redo, canUndo, canRedo } = useWorkDocument();
    const { isPlaying, isPending, play, stop } = usePlayback();
    const samples = useSampleLoading();
    const { stretchX, setStretchX } = useZoom();
    const editable = useEditable();

    return (
        <AppBar
            position="sticky"
            color="transparent"
            elevation={0}
            sx={{
                bgcolor: 'background.paper',
                // Not `inherit`. `color="transparent"` sets `color: inherit`, and the page's
                // own colour is whatever the document root says — which is not this bar's
                // business to depend on.
                color: 'text.primary',
                borderBottom: 1,
                borderColor: 'divider',
            }}
        >
            <Stack
                direction="row"
                alignItems="center"
                spacing={1}
                sx={(theme) => ({
                    minHeight: ROW_HEIGHT,
                    px: 1,
                    // Sideways, as row two does, and only on a phone: on a wider window
                    // nothing here overflows and a scroll container would only clip. `height`
                    // as well as `minHeight`, because a scrollbar that takes up room is added
                    // to an auto height, and this row is not to change it.
                    [PHONE(theme)]: {
                        height: ROW_HEIGHT,
                        overflowX: 'auto',
                        overflowY: 'hidden',
                        scrollbarWidth: 'thin',
                    },
                })}
            >
                <Stack
                    direction="row"
                    alignItems="baseline"
                    spacing={0.75}
                    // `minWidth: 0` is what lets `noWrap`'s ellipsis fire at all: a flex item
                    // defaults to `min-width: auto`, so without this the title refuses to
                    // shrink and pushes the actions off the end instead of truncating.
                    //
                    // 30% of the row rather than a fixed width, because a title here is a
                    // sentence — `MetadataDesk` holds it in a growing textarea for that reason —
                    // so no pixel count is ever the right one and the honest question is how much
                    // of the bar it may claim. Truncating is fine: the whole title is one click
                    // away on the metadata desk.
                    //
                    // On a phone it keeps a few words however little room there is: a title
                    // squeezed to nothing names no document, and the row scrolls there instead.
                    sx={{ minWidth: { xs: 64, sm: 0 }, maxWidth: '30%', flexShrink: 1 }}
                >
                    <Typography variant="subtitle2" noWrap sx={{ minWidth: 0 }}>
                        {metadata.title || 'Untitled'}
                    </Typography>
                    {metadata.author && (
                        <Typography
                            variant="caption"
                            color="text.secondary"
                            noWrap
                            // The author does not shrink, and the title absorbs all of it. A name
                            // is short and bounded where a title is neither, and splitting the
                            // squeeze between them spent it on the half that had none to give —
                            // it rendered as `Niel…`, which is worse than absent.
                            //
                            // And absent is what it is on a phone, where there is room for one of
                            // the two at most and the title is the one that names the document.
                            // The author is on the metadata desk with it.
                            sx={{ flexShrink: 0, display: { xs: 'none', sm: 'block' } }}
                        >
                            {metadata.author}
                        </Typography>
                    )}
                </Stack>

                {/* Faded rather than unmounted, so the two controls after it never move. It is
                    `aria-hidden` because a coloured dot is not an announcement; what the state
                    is reaches a reader through the Save button's own description below. */}
                {editable && (
                    <>
                        <Box
                            aria-hidden
                            sx={{
                                flexShrink: 0,
                                width: 7,
                                height: 7,
                                borderRadius: '50%',
                                bgcolor: 'warning.main',
                                opacity: dirty ? 1 : 0,
                                transition: 'opacity 150ms',
                            }}
                        />

                        <Divider orientation="vertical" flexItem sx={{ my: 1 }} />

                        <ToolbarButton
                            icon={<Undo fontSize="small" />}
                            label="Undo"
                            tooltip={`Undo (${shortcut('Z')})`}
                            disabled={!canUndo}
                            onClick={undo}
                        />
                        <ToolbarButton
                            icon={<Redo fontSize="small" />}
                            label="Redo"
                            tooltip={`Redo (${shortcut('Z', true)})`}
                            disabled={!canRedo}
                            onClick={redo}
                        />
                    </>
                )}

                <Divider orientation="vertical" flexItem sx={{ my: 1 }} />

                {/* Stop, not Pause: `PlaybackProvider` has no pause, and the button used to
                    show one for a handler that called `stop()`. And rendered always rather
                    than only when the MPM has something in it — a control that disappears
                    teaches nothing about why it is unavailable. A press waiting for the
                    samples is stopped like a sounding one, so the button offers Stop for it. */}
                <ToolbarButton
                    icon={
                        samples.loading
                            ? <SampleProgress size={18} />
                            : isPlaying ? <Stop fontSize="small" /> : <PlayArrow fontSize="small" />
                    }
                    label={isPlaying || isPending ? 'Stop' : 'Play'}
                    tooltip={
                        samples.loading || samples.failed
                            ? sampleLoadingHint(samples, isPending)
                            : canPlay
                                ? isPlaying
                                    ? 'Stop (Space)'
                                    : 'Play (Space)'
                                : 'Nothing to play yet — the chain has written no instructions'
                    }
                    disabled={!canPlay || samples.failed}
                    onClick={() => {
                        if (isPlaying || isPending) stop();
                        else play();
                    }}
                />

                <Divider orientation="vertical" flexItem sx={{ my: 1 }} />

                {/*
                    A `Select`, where this was a `ToggleButtonGroup` with one button per part.

                    Three things follow from the change. It cannot be deselected, and MUI's
                    exclusive group answered a click on the already-selected button with
                    `null` — which is not a `Scope`, emptied every plot, and still went into
                    the saved call, where `scope + 1` landed it in part one. It is one width
                    whatever the score, where the group grew a button per part. And it says
                    `Part 1` where the group showed the raw index `0`, while the desks have
                    always captioned the same value `Part ${part + 1}`.
                */}
                <Select<Scope>
                    size="small"
                    value={scope}
                    // The disabled options are the visible half of the lock; this is the enforcing
                    // half. MUI disables a `MenuItem` with `pointer-events: none`, which is a
                    // style and not a rule.
                    onChange={(event) => {
                        const next = event.target.value as Scope;
                        if (scopeLock.locked.has(next)) return;
                        setScope(next);
                    }}
                    inputProps={{ 'aria-label': 'Scope' }}
                    sx={{ minWidth: 108, flexShrink: 0 }}
                >
                    <MenuItem value="global" disabled={scopeLock.locked.has('global')}>
                        <ScopeOption label="Global" note={scopeLock.locked.get('global')} />
                    </MenuItem>
                    {parts.map(({ scope: part, label }) => (
                        <MenuItem key={part} value={part} disabled={scopeLock.locked.has(part)}>
                            <ScopeOption label={label} note={scopeLock.locked.get(part)} />
                        </MenuItem>
                    ))}
                </Select>

                <Divider orientation="vertical" flexItem sx={{ my: 1 }} />

                {/* On a phone the slider goes without its magnifier and with less travel. The
                    slider is named for a screen reader either way, and two fingers zoom the
                    plot there too (`usePinchZoom`). */}
                <ZoomIn
                    fontSize="small"
                    sx={{
                        color: 'text.disabled',
                        flexShrink: 0,
                        display: { xs: 'none', sm: 'inline-block' },
                    }}
                />
                <Slider
                    size="small"
                    aria-label="Zoom"
                    value={stretchX}
                    min={ZOOM_MIN}
                    max={ZOOM_MAX}
                    step={ZOOM_STEP}
                    onChange={(_, value) => setStretchX(value as number)}
                    sx={{ width: { xs: 64, sm: 110 }, flexShrink: 0 }}
                />

                <Box sx={{ flexGrow: 1 }} />

                {/*
                    Present whether or not it has anything to say, at a width that does not
                    depend on what it says. Two reasons. A slot that appears shoves everything
                    beside it, and this one appears on every gesture. And a live region that is
                    unmounted while idle announces nothing when it comes back — the region has
                    to already be in the accessibility tree for a change inside it to be seen.

                    On a phone the slot is the spinner's width and the word is out of sight,
                    though not out of the region, which is what is announced.
                */}
                <Box
                    role="status"
                    aria-live="polite"
                    sx={{
                        width: { xs: 16, sm: STATUS_WIDTH },
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'flex-end',
                        gap: 0.5,
                        color: 'warning.main',
                    }}
                >
                    {pending && (
                        <>
                            <CircularProgress size={13} color="inherit" />
                            <Typography
                                variant="caption"
                                sx={(theme) => ({ [PHONE(theme)]: visuallyHidden })}
                            >
                                refitting
                            </Typography>
                        </>
                    )}
                </Box>

                {editable && (
                    <>
                        <ToolbarButton
                            icon={<UploadFile fontSize="small" />}
                            tooltip={`Open a ZIP, or an MEI with its work JSON (${shortcut('O')})`}
                            onClick={onOpen}
                        >
                            Open
                        </ToolbarButton>
                        <ToolbarButton
                            primary
                            icon={<Save fontSize="small" />}
                            label="Save"
                            tooltip={
                                canSave
                                    ? dirty
                                        ? `Save — unsaved changes (${shortcut('S')})`
                                        : `Save (${shortcut('S')})`
                                    : 'Nothing to save yet'
                            }
                            disabled={!canSave}
                            onClick={onSave}
                        />
                    </>
                )}
            </Stack>

            <Box
                role="group"
                aria-label={`${deskName} desk`}
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    minHeight: ROW_HEIGHT,
                    px: 1,
                    gap: 1,
                    borderTop: 1,
                    borderColor: 'divider',
                    // The tempo desk alone contributes four groups on top of a desk name, which
                    // a narrow window would otherwise put out of reach entirely.
                    overflowX: 'auto',
                    overflowY: 'hidden',
                    scrollbarWidth: 'thin',
                    '&::-webkit-scrollbar': { height: 5 },
                }}
            >
                <Typography
                    variant="subtitle2"
                    noWrap
                    // The registry's aspects are lowercase — 'tempo', 'source choice'.
                    sx={{ flexShrink: 0, fontWeight: 600, textTransform: 'capitalize', pr: 0.5 }}
                >
                    {deskName}
                </Typography>

                {help && <DeskHelpButton deskName={deskName} help={help} />}

                {/*
                    The portal target, and it holds nothing that React owns.

                    React inserts a child of its own into a parent by looking for the next host
                    sibling it *tracks* and calling `insertBefore`; where every other child came
                    from a portal there is no such sibling, so it appends. A desk name rendered
                    into this box would therefore land after every desk's controls rather than
                    before them — which is exactly what the old `{pending && <span>refitting…
                    </span>}` did in the bar it shared with nine portals, and why that span
                    always appeared at the far right.

                    `:not(:empty)` rather than a `borderRight` on the name above, so the rule
                    between the two exists only when there is something on the other side of
                    it — the dangling-divider problem `ToolGroup` exists to solve, one level up.
                */}
                <Box
                    ref={deskRowRef}
                    sx={{
                        display: 'flex',
                        alignItems: 'center',
                        flexShrink: 0,
                        '&:not(:empty)': { borderLeft: 1, borderColor: 'divider' },
                    }}
                />
            </Box>
        </AppBar>
    );
};
