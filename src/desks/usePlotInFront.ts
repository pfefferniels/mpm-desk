import { useState } from 'react';
import { useCallSelection } from '../hooks/CallSelection';
import type { Call } from '../model/Work';
import type { Plot } from './PlotSwitch';

/**
 * The plot in front on a desk that draws the recording on two, and the switch's setter.
 *
 * It moves to the plot the selected call is drawn on, so that a link to a call opens where the
 * call can be seen: a choice of the velocity on the velocity plot, a press's line on the roll.
 * Taken when the selection changes rather than held to it, so the reader can still switch plots
 * with a call selected; compared by the ids, not by the set that holds them.
 *
 * Adjusted during render, React's way of reacting to a changed prop, rather than in an effect,
 * which would commit the old plot for a frame first.
 *
 * @param plotOf the plot a call is drawn on, or `undefined` for a call the desk did not make.
 * @param initial the plot in front when nothing the desk made is selected.
 */
export const usePlotInFront = (plotOf: (call: Call) => Plot | undefined, initial: Plot) => {
    const { activeCallIds, calls } = useCallSelection();
    const selectedPlot = calls.filter((call) => activeCallIds.has(call.id)).map(plotOf).find(Boolean);
    const selectedCalls = [...activeCallIds].sort().join(' ');
    const [plot, setPlot] = useState<Plot>(selectedPlot ?? initial);
    const [lastSelectedCalls, setLastSelectedCalls] = useState(selectedCalls);
    if (lastSelectedCalls !== selectedCalls) {
        setLastSelectedCalls(selectedCalls);
        if (selectedPlot) setPlot(selectedPlot);
    }
    return [plot, setPlot] as const;
};
