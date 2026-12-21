import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { VerovioToolkit } from 'verovio/esm';
import { defaultOptions, loadVerovio } from '../../verovio/toolkit';

interface BarPreviewProps {
    mei: string;
    /** Which bar, counted from zero */
    measure: number;
    /** Colours the notes, exactly as the desk's score is coloured. Must be a stable identity. */
    paint: (root: HTMLElement) => void;
    /** Ids of the notes that may be picked: they are ringed, and a click on one is reported. */
    pickable?: readonly string[];
    onPick?: (id: string) => void;
}

// [knowledge] Shared: reading the score in again for every bar is most of a preview's cost.
/** The toolkit all previews share, and the document loaded into it. */
let shared: { toolkit: Promise<VerovioToolkit>; loaded?: string } | undefined;

const OPTIONS = {
    ...defaultOptions,
    performanceAlignment: false,
    scale: 52,
    breaks: 'none' as const,
    adjustPageWidth: true,
    adjustPageHeight: true,
    pageMarginLeft: 30,
    pageMarginRight: 30,
    pageMarginTop: 30,
    pageMarginBottom: 30,
};

/** One bar, engraved by its note values rather than by when its notes were played. */
export const BarPreview = ({ mei, measure, paint, pickable, onPick }: BarPreviewProps) => {
    const container = useRef<HTMLDivElement>(null);
    const [drawn, setDrawn] = useState<{ key: string; svg: string } | null>(null);
    const key = `${String(mei.length)}|${String(measure)}`;

    useEffect(() => {
        let cancelled = false;
        shared ??= { toolkit: loadVerovio() };
        const held = shared;

        held.toolkit
            .then((toolkit) => {
                if (cancelled) return;
                if (held.loaded !== mei) {
                    toolkit.resetOptions();
                    toolkit.setOptions(OPTIONS);
                    if (!toolkit.loadData(mei)) return;
                    held.loaded = mei;
                }
                // Verovio counts bars from one, and lays out only the ones selected
                const bar = String(measure + 1);
                toolkit.select({ measureRange: `${bar}-${bar}` });
                toolkit.redoLayout();
                setDrawn({ key, svg: toolkit.renderToSVG(1) });
            })
            .catch(() => undefined);

        return () => {
            cancelled = true;
        };
    }, [mei, measure, key]);

    // [knowledge] Same object across renders: React resets `innerHTML` on a new one.
    const html = useMemo(() => ({ __html: drawn?.svg ?? '' }), [drawn]);

    useLayoutEffect(() => {
        const root = container.current;
        if (!root || !drawn) return;
        paint(root);
        for (const ringed of root.querySelectorAll('.alignment-pickable')) {
            ringed.classList.remove('alignment-pickable');
        }
        for (const id of pickable ?? []) {
            const escaped = typeof CSS?.escape === 'function' ? CSS.escape(id) : id;
            root.querySelector(`[data-id="${escaped}"]`)?.classList.add('alignment-pickable');
        }
    }, [drawn, paint, pickable]);

    /** The pickable note a click fell on: on its ink, or inside its head, which may be a ring. */
    const pick = (event: React.MouseEvent<HTMLDivElement>) => {
        if (!onPick || !pickable?.length) return;
        const on = (event.target as Element).closest('.alignment-pickable');
        const hit =
            on ??
            [...event.currentTarget.querySelectorAll('.alignment-pickable')].find((note) => {
                const box = note.querySelector('.notehead')?.getBoundingClientRect();
                if (!box || box.width === 0) return false;
                const reach = 4;
                return (
                    event.clientX >= box.left - reach &&
                    event.clientX <= box.right + reach &&
                    event.clientY >= box.top - reach &&
                    event.clientY <= box.bottom + reach
                );
            });
        const id = hit?.getAttribute('data-id');
        if (id) onPick(id);
    };

    return (
        <div
            ref={container}
            className="alignment-score alignment-bar"
            onClick={pick}
            style={{
                minHeight: 150,
                overflowX: 'auto',
                opacity: drawn?.key === key ? 1 : 0.5,
                transition: 'opacity 120ms',
            }}
            dangerouslySetInnerHTML={html}
        />
    );
};
