import { Box, IconButton, Tooltip } from '@mui/material';
import { Close, EditOutlined } from '@mui/icons-material';
import { editLabel, saidOf, type Correction } from './describeCorrection';
import { useCallMenu } from '../../components/CallMenu';

interface CorrectionsListProps {
    /** The corrections that reach the scope on the picker and are drawn on the roll. */
    corrections: readonly Correction[];
    active: ReadonlySet<string>;
    /** False in the viewer: a correction can be selected and read, and nothing else. */
    editable: boolean;
    /** @param additive the selection is to grow or shrink by this call rather than be replaced */
    onSelect: (id: string, additive: boolean) => void;
    onEdit: (correction: Correction) => void;
    onRemove: (id: string) => void;
}

/**
 * The corrections the roll draws, each selectable and, where `editable`, with Edit… and ✕.
 * Renders nothing when there are none.
 */
export const CorrectionsList = ({
    corrections,
    active,
    editable,
    onSelect,
    onEdit,
    onRemove,
}: CorrectionsListProps) => {
    const { forCall } = useCallMenu();

    if (corrections.length === 0) return null;

    return (
        <Box
            data-corrections="timing"
            sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, fontSize: '0.875rem' }}
        >
            <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, maxHeight: 240, overflowY: 'auto' }}>
                {corrections.map((correction) => {
                    const { call, edit } = correction;
                    const selected = active.has(call.id);
                    const said = saidOf(correction);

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
                                onClick={(event) =>
                                    onSelect(call.id, event.metaKey || event.ctrlKey || event.shiftKey)
                                }
                                onContextMenu={forCall(
                                    call.id,
                                    editable && edit
                                        ? [{ label: `${editLabel(edit)}…`, onClick: () => onEdit(correction) }]
                                        : [],
                                )}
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
                                <Tooltip title={editLabel(edit)}>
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
                                <Tooltip title="Remove">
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
        </Box>
    );
};
