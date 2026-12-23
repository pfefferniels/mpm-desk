import { Box, Typography } from '@mui/material';
import { Children, type ReactNode } from 'react';

/** The caption that names a run of controls, or a field (`ToolField`). */
export const ToolLabel = ({ children }: { children: ReactNode }) => (
    // `overline` carries the type; this keeps the caption unselectable, unwrapped and unshrunk.
    <Typography
        component='span'
        variant='overline'
        sx={{
            userSelect: 'none',
            whiteSpace: 'nowrap',
            flexShrink: 0,
            mr: 0.25,
        }}
    >
        {children}
    </Typography>
);

interface ToolGroupProps {
    /** Omit for a run of controls that needs no name, such as a lone Play button. */
    label?: string;
    children: ReactNode;
}

/**
 * One run of related controls in the app bar, ruled off from the run before it.
 *
 * Renders nothing when every child is `null`, `undefined` or a boolean. A child component that
 * renders `null` still counts.
 */
// [knowledge] The rule is `& + &`, a left border between sibling groups, which survives the
// portal; `:first-child` would trip Emotion's unsafe-selector warning.
export const ToolGroup = ({ label, children }: ToolGroupProps) => {
    if (Children.toArray(children).length === 0) return null;

    return (
        <Box
            role='group'
            // Omitted when undefined: an unnamed group reads as plain grouping.
            aria-label={label}
            sx={{
                display: 'flex',
                alignItems: 'center',
                flexShrink: 0,
                gap: 0.75,
                px: 1.25,
                '& + &': { borderLeft: 1, borderColor: 'divider' },
            }}
        >
            {label !== undefined && <ToolLabel>{label}</ToolLabel>}
            {children}
        </Box>
    );
};
