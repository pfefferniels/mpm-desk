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
import { Redo, Save, Undo, UploadFile, ZoomIn } from '@mui/icons-material';
import type { Scope } from '../../fitting/instructions/index';
import type { DeskHelp } from '../../desks/DeskSwitch';
import type { PartOption, ScopeLock } from '../../desks/scopeLock';
import { useWorkDocument } from '../../hooks/WorkDocument';
import { useEditable } from '../../hooks/Editing';
import { ZOOM_MAX, ZOOM_MIN, ZOOM_STEP, useZoom } from '../../hooks/ZoomProvider';
import { shortcut } from '../../utils/shortcut';
import { DeskHelpButton } from './DeskHelpButton';
import { ToolbarButton } from './ToolbarButton';
import { TransportButton } from './TransportButton';

interface EditorAppBarProps {
    /** Row two's node, as a callback ref, which desks portal their controls into. */
    deskRowRef: Ref<HTMLDivElement>;
    /** The node a desk's settings portal into, beside its help. */
    deskSettingsRef?: Ref<HTMLSpanElement>;
    /** What the open desk calls itself (`displayName ?? aspect`). */
    deskName: string;
    /** The open desk's help, absent where the registry lacks the desk. */
    help?: DeskHelp;
    /** The score's parts, ascending, each named by the voice layout or `Part n`. */
    parts: readonly PartOption[];
    scope: Scope;
    setScope: (scope: Scope) => void;
    /** The scopes the open desk may not write into, offered disabled with a note on each. */
    scopeLock: ScopeLock;
    /** True while the chain is refitting. */
    pending: boolean;
    /** True when the document has changed since the last save. */
    dirty: boolean;
    /** False where there is nothing to write: no MEI, or an empty chain. */
    canSave: boolean;
    onSave: () => void;
    onOpen: () => void;
}

/** Below `sm` (600px), where row one sheds some slots and scrolls sideways. */
const PHONE = (theme: Theme) => theme.breakpoints.down('sm');

/** Out of sight but still read out by screen readers. */
const visuallyHidden = {
    position: 'absolute',
    width: 1,
    height: 1,
    overflow: 'hidden',
    clip: 'rect(0 0 0 0)',
    whiteSpace: 'nowrap',
} as const;

/** The height of each of the bar's two rows, which never changes. */
const ROW_HEIGHT = 44;

/** The sticky bar's height, for a desk that sizes itself against the rest of the window. */
export const APP_BAR_HEIGHT = 2 * ROW_HEIGHT;

/** A scope picker line: the scope's name and, where locked, the scope set in its place. */
// [knowledge] Keep this a fragment inside the `MenuItem`: `Select` clones its direct children,
// reading their `value`.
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
 * The editor's chrome: row one for the document, row two for the open desk's portaled controls.
 *
 * The viewer omits the controls that edit the document.
 */
// [knowledge] Keep row one's slots fixed-width and mounted (fade or disable instead): a slot that
// changes moves its neighbours and the plot. Its rules are placed by hand, unlike `ToolGroup`'s.
export const EditorAppBar = ({
    deskRowRef,
    deskSettingsRef,
    deskName,
    help,
    parts,
    scope,
    setScope,
    scopeLock,
    pending,
    dirty,
    canSave,
    onSave,
    onOpen,
}: EditorAppBarProps) => {
    const { metadata, undo, redo, canUndo, canRedo } = useWorkDocument();
    const { stretchX, setStretchX } = useZoom();
    const editable = useEditable();

    return (
        <AppBar
            position="sticky"
            color="transparent"
            elevation={0}
            sx={{
                bgcolor: 'background.paper',
                // `color="transparent"` would inherit the page's colour.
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
                    // Only on a phone; `height` too, so a scrollbar does not add to it.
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
                    // `minWidth: 0` lets `noWrap` truncate the title. On a phone it keeps a few
                    // words and the row scrolls instead.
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
                            // The title absorbs the squeeze; the author is hidden on a phone.
                            sx={{ flexShrink: 0, display: { xs: 'none', sm: 'block' } }}
                        >
                            {metadata.author}
                        </Typography>
                    )}
                </Stack>

                {/* Faded rather than unmounted; Save's description carries the state. */}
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

                {/* Disabled rather than hidden where there is nothing to hear. */}
                <TransportButton deskName={deskName} />

                <Divider orientation="vertical" flexItem sx={{ my: 1 }} />

                <Select<Scope>
                    size="small"
                    value={scope}
                    // Enforces the lock, which a disabled `MenuItem` does only by style.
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

                {/* On a phone the slider has no magnifier and less travel. */}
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

                {/* [knowledge] Keep this live region mounted and fixed-width: a region mounted
                    on change announces nothing, and a growing slot shoves its neighbours. */}
                <Box
                    role="status"
                    aria-live="polite"
                    sx={{
                        width: 16,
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
                            <Box component="span" sx={visuallyHidden}>
                                refitting
                            </Box>
                        </>
                    )}
                </Box>

                {editable && (
                    <>
                        <ToolbarButton
                            icon={<UploadFile fontSize="small" />}
                            label="Open"
                            tooltip={`Open (${shortcut('O')})`}
                            onClick={onOpen}
                        >
                            Open
                        </ToolbarButton>
                        <ToolbarButton
                            primary
                            icon={<Save fontSize="small" />}
                            label="Save"
                            tooltip={canSave ? `Save (${shortcut('S')})` : 'Nothing to save yet'}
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
                    overflowX: 'auto',
                    overflowY: 'hidden',
                    scrollbarWidth: 'thin',
                    '&::-webkit-scrollbar': { height: 5 },
                }}
            >
                <Typography
                    variant="subtitle2"
                    noWrap
                    // The registry's aspects are lowercase.
                    sx={{ flexShrink: 0, fontWeight: 600, textTransform: 'capitalize', pr: 0.5 }}
                >
                    {deskName}
                </Typography>

                {help && <DeskHelpButton deskName={deskName} help={help} />}
                <Box component="span" ref={deskSettingsRef} sx={{ display: 'inline-flex', flexShrink: 0 }} />

                {/* [knowledge] The portal target: anything else rendered into it lands after
                    every desk's controls. */}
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
