import { ToggleButton, ToggleButtonGroup } from '@mui/material';
import { ToolGroup } from '../components/toolbar/ToolGroup';

/**
 * Which of a recording's two plots is in front: the velocity plot, every note at its date in the
 * score, or the timing roll, every note where it was struck and released, with the pedalling in
 * the lanes beneath.
 *
 * The corrections desk draws the recording on both, each being where one property of it is seen
 * best, and what it makes on a plot is about what that plot shows. Base Text drew its readings on
 * the same two, and now draws them on one roll, where their velocity is the height of a bar.
 */
export type Plot = 'velocity' | 'timing';

/**
 * The switch between the two plots, as the corrections desk puts it first on its toolbar.
 *
 * An exclusive group answers a click on the pressed button with `null`, and the desk has no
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
