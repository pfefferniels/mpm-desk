import React, { createContext, useContext, useRef, useMemo, useCallback } from 'react';
import { useLatest } from './useLatest';

type ScrollDomain ='symbolic' | 'physical';

interface ScrollSyncContextValue {
    register: (id: string, element: HTMLElement, domain?: ScrollDomain) => void;
    unregister: (id: string) => void;
    scrollToDate: (date: number) => void;
    adjustScrollForZoom: (clientX: number, ratio: number) => void;
}

const ScrollSyncContext = createContext<ScrollSyncContextValue | undefined>(undefined);

interface ScrollSyncProviderProps {
    children: React.ReactNode;
    symbolicZoom: number;
    /** Needed only once a physical scroller registers; the three default to inert. */
    physicalZoom?: number;
    tickToSeconds?: ((tick: number) => number) | null;
    secondsToTick?: ((seconds: number) => number) | null;
}

interface RegistryEntry {
    element: HTMLElement;
    domain: ScrollDomain;
}

/**
 * Horizontal scroll position, synchronized across registered elements over two domains: symbolic
 * (`tick * zoom`) and physical (`seconds * zoom`), converted only where the two meet.
 *
 * Scrolling writes the DOM directly and re-renders nothing.
 */
export const ScrollSyncProvider: React.FC<ScrollSyncProviderProps> = ({
    children,
    symbolicZoom,
    physicalZoom = 1,
    tickToSeconds = null,
    secondsToTick = null,
}) => {
    const registryRef = useRef<Map<string, RegistryEntry>>(new Map());

    // The scrollLeft each element was set to, to recognise and suppress its echo scroll event
    const expectedScrollRef = useRef<Map<string, number>>(new Map());

    const rafIdRef = useRef<number | null>(null);

    const symbolicZoomRef = useLatest(symbolicZoom);
    const physicalZoomRef = useLatest(physicalZoom);
    const tickToSecondsRef = useLatest(tickToSeconds);
    const secondsToTickRef = useLatest(secondsToTick);

    // Tolerance in pixels to avoid floating-point precision issues
    const SCROLL_TOLERANCE = 2;

    const syncScroll = useCallback((sourceId: string, scrollLeft: number) => {
        if (rafIdRef.current !== null) {
            cancelAnimationFrame(rafIdRef.current);
        }

        rafIdRef.current = requestAnimationFrame(() => {
            const sourceEntry = registryRef.current.get(sourceId);
            if (!sourceEntry) return;

            const sourceDomain = sourceEntry.domain;

            registryRef.current.forEach((entry, id) => {
                if (id === sourceId) return;

                let targetScrollLeft: number;

                if (entry.domain === sourceDomain) {
                    targetScrollLeft = scrollLeft;
                } else if (sourceDomain === 'symbolic' && tickToSecondsRef.current) {
                    const tick = scrollLeft / symbolicZoomRef.current;
                    const seconds = tickToSecondsRef.current(tick);
                    targetScrollLeft = seconds * physicalZoomRef.current;
                } else if (sourceDomain === 'physical' && secondsToTickRef.current) {
                    const seconds = scrollLeft / physicalZoomRef.current;
                    const tick = secondsToTickRef.current(seconds);
                    targetScrollLeft = tick * symbolicZoomRef.current;
                } else {
                    return;
                }

                if (Math.abs(entry.element.scrollLeft - targetScrollLeft) > SCROLL_TOLERANCE) {
                    expectedScrollRef.current.set(id, targetScrollLeft);
                    entry.element.scrollLeft = targetScrollLeft;
                }
            });

            rafIdRef.current = null;
        });
    }, [physicalZoomRef, secondsToTickRef, symbolicZoomRef, tickToSecondsRef]);

    const handleScroll = useCallback((sourceId: string, element: HTMLElement) => {
        const expected = expectedScrollRef.current.get(sourceId);
        if (expected !== undefined) {
            // An echo of our own write
            if (Math.abs(element.scrollLeft - expected) <= SCROLL_TOLERANCE) {
                expectedScrollRef.current.delete(sourceId);
                return;
            }
            // A real scroll
            expectedScrollRef.current.delete(sourceId);
        }

        syncScroll(sourceId, element.scrollLeft);
    }, [syncScroll]);

    const scrollToDate = useCallback((date: number) => {
        if (rafIdRef.current !== null) {
            cancelAnimationFrame(rafIdRef.current);
        }

        rafIdRef.current = requestAnimationFrame(() => {
            registryRef.current.forEach((entry, id) => {
                let targetScrollLeft: number;

                if (entry.domain === 'symbolic') {
                    targetScrollLeft = date * symbolicZoomRef.current - entry.element.clientWidth / 2;
                } else if (tickToSecondsRef.current) {
                    const seconds = tickToSecondsRef.current(date);
                    targetScrollLeft = seconds * physicalZoomRef.current - entry.element.clientWidth / 2;
                } else {
                    return;
                }

                targetScrollLeft = Math.max(0, targetScrollLeft);

                if (Math.abs(entry.element.scrollLeft - targetScrollLeft) > SCROLL_TOLERANCE) {
                    expectedScrollRef.current.set(id, targetScrollLeft);
                    entry.element.scrollTo({ left: targetScrollLeft, behavior: 'smooth' });
                }
            });

            rafIdRef.current = null;
        });
    }, [physicalZoomRef, symbolicZoomRef, tickToSecondsRef]);

    const adjustScrollForZoom = useCallback((clientX: number, ratio: number) => {
        registryRef.current.forEach((entry, id) => {
            const rect = entry.element.getBoundingClientRect();
            const localX = clientX - rect.left;
            const newScrollLeft = (entry.element.scrollLeft + localX) * ratio - localX;
            expectedScrollRef.current.set(id, newScrollLeft);
            entry.element.scrollLeft = newScrollLeft;
        });
    }, []);

    // Defaults to ticks, the domain of every desk that reads the score.
    const register = useCallback((id: string, element: HTMLElement, domain: ScrollDomain = 'symbolic') => {
        // Start where the domain's other scrollers are
        for (const entry of registryRef.current.values()) {
            if (entry.domain === domain) {
                element.scrollLeft = entry.element.scrollLeft;
                break;
            }
        }

        registryRef.current.set(id, { element, domain });

        const scrollHandler = () => handleScroll(id, element);
        element.addEventListener('scroll', scrollHandler, { passive: true });

        (element as HTMLElement & { __scrollSyncHandler?: () => void }).__scrollSyncHandler = scrollHandler;
    }, [handleScroll]);

    const unregister = useCallback((id: string) => {
        const entry = registryRef.current.get(id);
        if (entry) {
            const handler = (entry.element as HTMLElement & { __scrollSyncHandler?: () => void }).__scrollSyncHandler;
            if (handler) {
                entry.element.removeEventListener('scroll', handler);
                delete (entry.element as HTMLElement & { __scrollSyncHandler?: () => void }).__scrollSyncHandler;
            }
        }
        registryRef.current.delete(id);
    }, []);

    // Stable after the first render
    const contextValue = useMemo(() => ({
        register,
        unregister,
        scrollToDate,
        adjustScrollForZoom,
    }), [register, unregister, scrollToDate, adjustScrollForZoom]);

    return (
        <ScrollSyncContext value={contextValue}>
            {children}
        </ScrollSyncContext>
    );
};

/** The scroll sync, whose functions are stable across renders. */
export const useScrollSync = (): ScrollSyncContextValue => {
    const context = useContext(ScrollSyncContext);
    if (!context) {
        throw new Error('useScrollSync must be used within a ScrollSyncProvider');
    }
    return context;
};
