import { ToggleButton, ToggleButtonGroup } from '@mui/material';
import { ToolGroup } from '../components/toolbar/ToolGroup';

/**
 * Which of a recording's two plots is in front: the velocity plot, every note at its date in the
 * score, or the timing roll, every note where it was struck and released, with the pedalling in
 * the lanes beneath.
 *
 * Base Text and the corrections desk draw the recording on the same two, each being where one
 * property of it is seen best, and what either desk makes on a plot is about what that plot shows.
 */
export type Plot = 'velocity' | 'timing';

/**
 * The switch between the two plots, as both desks put it first on their toolbar.
 *
 * An exclusive group answers a click on the pressed button with `null`, and neither desk has a
 * "no plot": that click leaves the switch where it was, which is what a two-way switch should do.
 * So `onChange` only ever hears of the other plot.
 */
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
