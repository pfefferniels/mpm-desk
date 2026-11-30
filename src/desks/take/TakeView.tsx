import { Box } from '@mui/material';
import { useEffect, useRef } from 'react';
import { draw, VIEW_HEIGHT, type View } from './draw';

interface TakeViewProps extends Omit<View, 'playhead'> {
    /** Where what is heard lies in the roll's time, asked every frame while `playing`. */
    playhead: () => number | null;
    playing: boolean;
}

/**
 * The take drawn over the roll (`draw.ts`), on a canvas as wide as the desk.
 *
 * A canvas rather than SVG: the body's tracks are a point every 5 ms, some thousands a lane, and
 * the line where the playing is moves every frame while it plays.
 */
export const TakeView = ({ playhead, playing, roll, section, from, to, timing, result }: TakeViewProps) => {
    const canvas = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const element = canvas.current;
        if (!element) return;
        const paint = () => draw(element, { roll, section, from, to, timing, result, playhead: playhead() });
        paint();
        let frame = 0;
        const follow = () => {
            paint();
            frame = requestAnimationFrame(follow);
        };
        if (playing) frame = requestAnimationFrame(follow);
        const resized = new ResizeObserver(paint);
        resized.observe(element);
        return () => {
            cancelAnimationFrame(frame);
            resized.disconnect();
        };
    }, [roll, section, from, to, timing, result, playing, playhead]);

    return (
        <Box
            component='canvas'
            ref={canvas}
            aria-label='The take over the roll'
            sx={{ display: 'block', width: '100%', height: VIEW_HEIGHT, border: 1, borderColor: 'divider', borderRadius: 1 }}
        />
    );
};
