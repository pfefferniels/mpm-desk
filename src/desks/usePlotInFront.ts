import { useState } from 'react';
import { useCallSelection } from '../hooks/CallSelection';
import type { Call } from '../model/Work';
import type { Plot } from './PlotSwitch';

// [knowledge] Adjusted during render: an effect would commit the old plot for a frame first.
/**
 * The plot in front on a desk that draws the recording on two, and the switch's setter.
 *
 * When the selection changes (by ids) to a call `plotOf` places, the plot moves to it; the reader
 * can still switch plots afterwards.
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
