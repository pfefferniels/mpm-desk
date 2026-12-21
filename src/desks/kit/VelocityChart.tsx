import type { ReactNode, Ref, SVGProps } from 'react';
import { useScrollRegistration } from '../../hooks/useScrollRegistration';
import { VerticalScale } from '../dynamics/VerticalScale';
import type { VelocityAxis } from '../velocityAxis';

/** How far in from the chart's left edge its `x = 0`, the score's tick 0, stands. */
export const CHART_MARGIN = 20;

/** How tall a velocity chart is. */
export const CHART_HEIGHT = 300 + CHART_MARGIN;

/** Wide enough for the tick, its gap and a three-digit velocity at font size 8. */
const SCALE_WIDTH = 34;

/** How far the scale's viewBox reaches past the axis line, so its stroke is not clipped. */
const AXIS_BLEED = 1;

interface VelocityChartProps extends Omit<SVGProps<SVGSVGElement>, 'ref' | 'width' | 'height' | 'viewBox'> {
    axis: VelocityAxis;
    /** How far the chart runs right of x = 0, in its own units. */
    width: number;
    /** The id the scroller joins the scroll sync under. */
    scrollId: string;
    svgRef?: Ref<SVGSVGElement>;
    /** What scrolls with the chart, under it. */
    below?: ReactNode;
}

/**
 * A plot of velocities over score dates, `CHART_HEIGHT` tall: the scale in a column of its own,
 * and the chart in a scroller beside it, so that a dot scrolls past the axis.
 *
 * Both have viewBoxes of the same height, so a tick meets the velocity it names.
 */
export const VelocityChart = ({ axis, width, scrollId, svgRef, below, children, ...svgProps }: VelocityChartProps) => {
    const scrollContainerRef = useScrollRegistration(scrollId, 'symbolic');

    return (
        <div style={{ display: 'flex', alignItems: 'flex-start' }}>
            <svg
                style={{ flex: '0 0 auto' }}
                width={SCALE_WIDTH}
                height={CHART_HEIGHT}
                viewBox={`${String(-SCALE_WIDTH + AXIS_BLEED)} 0 ${String(SCALE_WIDTH)} ${String(CHART_HEIGHT)}`}
            >
                <VerticalScale axis={axis} />
            </svg>

            <div ref={scrollContainerRef} style={{ flex: 1, minWidth: 0, overflowX: 'auto', overflowY: 'hidden' }}>
                <svg
                    {...svgProps}
                    ref={svgRef}
                    width={width + CHART_MARGIN}
                    height={CHART_HEIGHT}
                    viewBox={[-CHART_MARGIN, 0, width + CHART_MARGIN, CHART_HEIGHT].join(' ')}
                >
                    {children}
                </svg>
                {below}
            </div>
        </div>
    );
};
