import { Box, IconButton, Tooltip } from '@mui/material';
import { Close, EditOutlined } from '@mui/icons-material';
import type { Correction, CorrectionPlot } from './describeCorrection';

interface CorrectionsListProps {
    /** The corrections that reach the scope on the picker and are drawn on the plot in front. */
    corrections: readonly Correction[];
    plot: CorrectionPlot;
    /** How many more reach the scope, drawn on the other plot. */
    elsewhere: number;
    active: ReadonlySet<string>;
    /** False in the viewer: a correction can be selected and read, and nothing else. */
    editable: boolean;
    /** @param additive the selection is to grow or shrink by this call rather than be replaced */
    onSelect: (id: string, additive: boolean) => void;
    onEdit: (correction: Correction) => void;
    onRemove: (id: string) => void;
}

const OTHER: Record<CorrectionPlot, string> = { velocity: 'Timing', timing: 'Velocity' };

const count = (n: number, what: string) => `${String(n)} ${what}${n === 1 ? '' : 's'}`;

/**
 * Every correction the document holds that the plot in front draws, and the handles on each.
 *
 * A correction writes nothing into the performance, so no desk draws it as an instruction to
 * click; what it changed is drawn only as the grey ghosts it left, which do not say which call
 * left them. This is where a correction can be reached at all: clicking one selects it, which
 * rings what it changed, and beside it are the two things to do with it — say something else
 * (Edit…) or take it back (✕), each one step of undo.
 *
 * A pedal's line has no Edit…: it is a line, redrawn on the roll, which then states it again.
 */
export const CorrectionsList = ({
    corrections,
    plot,
    elsewhere,
    active,
    editable,
    onSelect,
    onEdit,
    onRemove,
}: CorrectionsListProps) => (
    <Box
        data-corrections={plot}
        sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, fontSize: '0.875rem' }}
    >
        <Box component="span" sx={{ fontWeight: 600 }}>
            {corrections.length === 0
                ? `No ${plot} corrections yet`
                : `${count(corrections.length, `${plot} correction`)}, in the order they run`}
        </Box>

        {corrections.length === 0 && editable && (
            <Box component="span" sx={{ color: 'text.secondary', fontSize: '0.75rem' }}>
                {plot === 'velocity'
                    ? 'Press a dot, drag it up or down, and Apply. ' +
                      'Or Expand… to map the recorded range onto another.'
                    : 'Press a note or pedal, drag it sideways, and Apply. ' +
                      'Or draw on a pedal line, or Expand….'}
            </Box>
        )}

        {corrections.length > 0 && (
            <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, maxHeight: 240, overflowY: 'auto' }}>
                {corrections.map((correction) => {
                    const { call, what, about, scope, edit } = correction;
                    const selected = active.has(call.id);
                    const said = [what, about, scope].filter(Boolean).join(' · ');

                    return (
                        <Box
                            component="li"
                            key={call.id}
                            data-call={call.id}
                            sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minHeight: 28 }}
                        >
                            <Box
                                component="button"
                                type="button"
                                aria-pressed={selected}
                                title={
                                    selected
                                        ? 'Selected: what it changed is ringed on the plot. Click to let go.'
                                        : 'Select it, and ring what it changed'
                                }
                                onClick={(event) =>
                                    onSelect(call.id, event.metaKey || event.ctrlKey || event.shiftKey)
                                }
                                sx={{
                                    font: 'inherit',
                                    color: 'inherit',
                                    textAlign: 'left',
                                    border: 0,
                                    borderRadius: '4px',
                                    px: 0.5,
                                    py: 0.25,
                                    cursor: 'pointer',
                                    fontVariantNumeric: 'tabular-nums',
                                    bgcolor: selected ? '#e5e7eb' : 'transparent',
                                    fontWeight: selected ? 600 : 400,
                                    '&:hover': { bgcolor: selected ? '#e5e7eb' : '#f3f4f6' },
                                }}
                            >
                                {said}
                            </Box>

                            {editable && edit && (
                                <Tooltip
                                    title={
                                        edit === 'points'
                                            ? 'Retype the points of the expansion'
                                            : 'Change the amount'
                                    }
                                >
                                    <IconButton
                                        size="small"
                                        aria-label={`Edit ${said}`}
                                        onClick={() => onEdit(correction)}
                                    >
                                        <EditOutlined fontSize="inherit" />
                                    </IconButton>
                                </Tooltip>
                            )}
                            {editable && (
                                <Tooltip title="Take this correction back (undo brings it back)">
                                    <IconButton
                                        size="small"
                                        aria-label={`Remove ${said}`}
                                        onClick={() => onRemove(call.id)}
                                    >
                                        <Close fontSize="inherit" />
                                    </IconButton>
                                </Tooltip>
                            )}
                        </Box>
                    );
                })}
            </Box>
        )}

        {elsewhere > 0 && (
            <Box component="span" sx={{ color: 'text.secondary', fontSize: '0.75rem' }}>
                {`${String(elsewhere)} more on the ${OTHER[plot]} plot.`}
            </Box>
        )}
    </Box>
);
