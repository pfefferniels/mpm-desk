import { useCallback } from 'react';
import { useScrollSync } from './ScrollSyncProvider';

type ScrollDomain = 'symbolic' | 'physical';

/**
 * Joins the scroll sync, as a ref; leaves it when the element unmounts.
 *
 * ```tsx
 * const scrollRef = useScrollRegistration('tempo-desk', 'physical');
 * return <div ref={scrollRef}>…</div>;
 * ```
 */
export const useScrollRegistration = (id: string, domain: ScrollDomain = 'symbolic') => {
    const { register, unregister } = useScrollSync();

    return useCallback(
        (element: HTMLElement | null) => {
            if (!element) return;
            register(id, element, domain);
            return () => unregister(id);
        },
        [register, unregister, id, domain],
    );
};
