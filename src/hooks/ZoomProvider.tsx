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

interface ZoomContextValue {
    symbolic: {
        stretchX: number
    },
    physical: {
        stretchX: number
    },
    setStretchX: (value: number) => void
}

export const ZoomContext = createContext<ZoomContextValue>({
    symbolic: {
        stretchX: 20
    },
    physical: {
        stretchX: 20
    },
    setStretchX: () => {}
});

export const useSymbolicZoom = (): number => {
    const context = useContext(ZoomContext);
    if (!context) {
        throw new Error('useZoom must be used within a ZoomProvider');
    }
    return context.symbolic.stretchX;
};

export const usePhysicalZoom = (): number => {
    const context = useContext(ZoomContext);
    if (!context) {
        throw new Error('useZoom must be used within a ZoomProvider');
    }
    return context.physical.stretchX;
};

export const useZoom = () => {
    const context = useContext(ZoomContext);
    if (!context) {
        throw new Error('useZoom must be used within a ZoomProvider');
    }
    return { stretchX: context.physical.stretchX, setStretchX: context.setStretchX };
};

