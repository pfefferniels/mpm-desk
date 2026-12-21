import { ToolGroup } from '../components/toolbar/ToolGroup';
import { ToolChoice } from './kit/ToolChoice';

/**
 * Which of a recording's two plots is in front: the velocity plot, notes at their score dates,
 * or the timing roll, notes where they were struck, with the pedal lanes beneath.
 */
export type Plot = 'velocity' | 'timing';

const PLOTS = [
    { value: 'velocity', label: 'Velocity' },
    { value: 'timing', label: 'Timing' },
] as const satisfies readonly { value: Plot; label: string }[];

/** The switch between the two plots; `onChange` only ever hears of the other plot. */
export const PlotSwitch = ({ plot, onChange }: { plot: Plot; onChange: (next: Plot) => void }) => (
    <ToolGroup label="Plot">
        <ToolChoice value={plot} choices={PLOTS} onChange={onChange} />
    </ToolGroup>
);
