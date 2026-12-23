import { Typography } from '@mui/material';
import type { ReactNode } from 'react';

interface ToolStatusProps {
    /** The readout's minimum width in pixels; size it for the widest value it will show. */
    width: number;
    tone?: 'default' | 'warning';
    children: ReactNode;
}

/**
 * A live number beside a button rather than inside its label, held at a fixed width with tabular
 * digits so that the controls after it do not move as it changes.
 */
// [knowledge] Keep it `aria-hidden`: it updates on every drag frame. Put the information in the
// tooltip of the button the count is about.
export const ToolStatus = ({ width, tone = 'default', children }: ToolStatusProps) => (
    <Typography
        variant='caption'
        aria-hidden
        sx={{
            minWidth: width,
            flexShrink: 0,
            fontVariantNumeric: 'tabular-nums',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            color: tone === 'warning' ? 'warning.main' : 'text.secondary',
        }}
    >
        {children}
    </Typography>
);
