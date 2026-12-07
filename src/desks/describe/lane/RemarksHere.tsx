import { createContext, useCallback, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Where the remark lane (`RemarkLane`) is drawn: under the open desk, unless the desk says where.
 *
 * Under the whole desk is under its plot for every desk that ends with its plot. One that has more
 * below it, as the corrections desk has its list of corrections under the timing plot, puts
 * `RemarksHere` where its plot ends, so that the remarks stay against the plot they are about.
 */
const RemarkPlaceContext = createContext<((place: HTMLElement | null) => void) | null>(null);

/** Lets the desk inside it say where the lane goes, and tells `place` where that is. */
export const RemarkPlaceProvider = ({ place, children }: { place: (place: HTMLElement | null) => void; children: ReactNode }) => (
    <RemarkPlaceContext value={place}>{children}</RemarkPlaceContext>
);

/** Put where a desk's plot ends, when the desk has more under it: the lane is drawn here. */
export const RemarksHere = () => {
    const place = useContext(RemarkPlaceContext);
    const ref = useCallback(
        (element: HTMLDivElement | null) => {
            if (!place || !element) return;
            place(element);
            return () => place(null);
        },
        [place],
    );
    return <div ref={ref} />;
};

/** The lane where the open desk put it, or, where it put none, here. */
export const RemarksPlaced = ({ place, children }: { place: HTMLElement | null; children: ReactNode }) =>
    place ? createPortal(children, place) : children;
