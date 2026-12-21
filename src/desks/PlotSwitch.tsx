import { ToggleButton, ToggleButtonGroup } from '@mui/material';
import { ToolGroup } from '../components/toolbar/ToolGroup';

/**
 * Which of a recording's two plots is in front: the velocity plot, notes at their score dates,
 * or the timing roll, notes where they were struck, with the pedal lanes beneath.
 */
export type Plot = 'velocity' | 'timing';

/** The switch between the two plots; `onChange` only ever hears of the other plot. */
export const PlotSwitch = ({ plot, onChange }: { plot: Plot; onChange: (next: Plot) => void }) => (
    <ToolGroup label="Plot">
        <ToggleButtonGroup
            value={plot}
            exclusive
            onChange={(_, next: Plot | null) => {
                if (next !== null && next !== plot) onChange(next);
            }}
            size="small"
        >
            <ToggleButton value="velocity">Velocity</ToggleButton>
            <ToggleButton value="timing">Timing</ToggleButton>
        </ToggleButtonGroup>
    </ToolGroup>
);
