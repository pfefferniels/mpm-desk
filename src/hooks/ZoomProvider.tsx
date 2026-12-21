import { createContext, useContext } from 'react';

/**
 * The bounds and slider step of the horizontal zoom, in the raw `stretchX` the context carries
 * (pixels per 200 ticks). Pinching is continuous within the bounds.
 */
// [knowledge] Pinch and the zoom slider both read these bounds, so that a pinch cannot reach a
// zoom the slider has no position for.
export const ZOOM_MIN = 1;
export const ZOOM_MAX = 60;
export const ZOOM_STEP = 0.5;

/** The horizontal zoom: physical views scale by `stretchX`, symbolic ones by `stretchX / 200`. */
interface ZoomContextValue {
    stretchX: number
    setStretchX: (value: number) => void
}

export const ZoomContext = createContext<ZoomContextValue>({ stretchX: 20, setStretchX: () => {} });

export const useSymbolicZoom = (): number => useContext(ZoomContext).stretchX / 200;

export const usePhysicalZoom = (): number => useContext(ZoomContext).stretchX;

export const useZoom = (): ZoomContextValue => useContext(ZoomContext);
