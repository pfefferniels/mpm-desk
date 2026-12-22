import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { VerovioToolkit } from 'verovio/esm';
import { loadVerovio, renderScore, type ScoreOptions } from './toolkit';
import { clearExtenders, drawExtenders } from './extenders';
import { clearExtraNotes, drawExtraNotes, type ExtraNote } from './extraNotes';
import { clearOmissionMarks, drawOmissionMarks, type OmittedGroup } from './omissionMarks';
import { messageOf } from '../utils/messageOf';

/** The classes drawn onto the score here, which the observer below must not react to. */
const DRAWN = ['performanceExtender', 'performanceExtraNote', 'performanceOmission'];

const isOurs = (node: Node) =>
    node.nodeType === 1 && DRAWN.some((name) => (node as Element).classList.contains(name));

/** Whether a mutation is this component's own drawing rather than a new render. */
const isDrawing = (record: MutationRecord) =>
    [...record.addedNodes].every(isOurs) && [...record.removedNodes].every(isOurs);

interface ScoreProps {
    mei: string;
    options?: Partial<ScoreOptions>;
    /**
     * Draws a desk's additions on the engraving, after the overlays, on every render and every
     * replacement of the SVG. A new identity repaints without re-engraving.
     */
    paint?: (root: HTMLElement) => void;
    /** Draw a line from each notehead to the point the note was released at. */
    extenders?: boolean;
    /** Played notes with no note in the score, drawn as crosses where they were played. */
    extraNotes?: readonly ExtraNote[];
    /** Written notes the recording passes over, bracketed where they are too crowded to show. */
    omissions?: readonly OmittedGroup[];
    /** The key the extra notes are spelled in. */
    tonic?: string;
    onNoteClick?: (id: string, event: React.MouseEvent) => void;
    className?: string;
    style?: React.CSSProperties;
}

/**
 * A score, engraved by verovio and handed to a desk to draw on.
 *
 * Re-engraves only when the MEI or the content of the options changes; all else repaints.
 */
export const Score = ({
    mei,
    options,
    paint,
    extenders,
    extraNotes,
    omissions,
    tonic,
    onNoteClick,
    className,
    style,
}: ScoreProps) => {
    const container = useRef<HTMLDivElement>(null);
    const toolkit = useRef<Promise<VerovioToolkit> | null>(null);

    const optionsKey = JSON.stringify(options ?? {});
    const key = `${String(mei.length)}|${optionsKey}`;

    /** The last finished engraving, and the key it was made for. */
    const [done, setDone] = useState<{ key: string; pages: string[] } | null>(null);
    const [error, setError] = useState<string | null>(null);

    const rendering = done?.key !== key;

    useEffect(() => {
        let cancelled = false;

        toolkit.current ??= loadVerovio();
        toolkit.current
            .then((tk) => {
                if (cancelled) return;
                setDone({
                    key,
                    pages: renderScore(tk, mei, JSON.parse(optionsKey) as Partial<ScoreOptions>),
                });
                setError(null);
            })
            .catch((reason: unknown) => {
                if (cancelled) return;
                setError(messageOf(reason));
            });

        return () => {
            cancelled = true;
        };
    }, [mei, optionsKey, key]);

    useLayoutEffect(() => {
        const root = container.current;
        if (!root) return;

        const drawn = JSON.parse(optionsKey) as Partial<ScoreOptions>;

        const draw = () => {
            if (extenders) drawExtenders(root, drawn);
            else clearExtenders(root);

            // Before the crosses: a hidden bracketed note still has a position to measure from.
            if (omissions?.length) drawOmissionMarks(root, omissions, drawn);
            else clearOmissionMarks(root);

            if (extraNotes?.length) drawExtraNotes(root, extraNotes, { ...drawn, tonic });
            else clearExtraNotes(root);

            paint?.(root);
        };

        draw();

        // [knowledge] React re-inserts the SVG when the document changes. The overlays add nodes,
        // so the observer must ignore their mutations or it retriggers forever.
        const observer = new MutationObserver((records) => {
            if (records.every(isDrawing)) return;
            draw();
        });
        observer.observe(root, { childList: true, subtree: true });
        return () => {
            observer.disconnect();
        };
        // `done`, not `done?.pages ?? []`, which is a fresh array every render.
    }, [done, paint, extenders, extraNotes, omissions, tonic, optionsKey]);

    /** The pages as `dangerouslySetInnerHTML` takes them, the same objects across renders. */
    // [knowledge] React 19 resets `innerHTML` whenever it gets a new object, which detaches the
    // elements a click or a popover is anchored to.
    const pages = useMemo(() => (done?.pages ?? []).map((page) => ({ __html: page })), [done]);

    if (error) {
        return <div style={{ padding: '1rem', color: '#b91c1c' }}>{error}</div>;
    }

    return (
        <div
            ref={container}
            className={className}
            style={{ opacity: rendering ? 0.5 : 1, transition: 'opacity 120ms', ...style }}
            onClick={(event) => {
                if (!onNoteClick) return;
                const note = (event.target as Element).closest('g.note');
                const id = note?.getAttribute('data-id');
                if (id) onNoteClick(id, event);
            }}
        >
            {pages.map((page, index) => (
                <div key={index} dangerouslySetInnerHTML={page} />
            ))}
        </div>
    );
};
