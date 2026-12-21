import { Box } from "@mui/material";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useWorkDocument } from "../../hooks/WorkDocument";
import { useEditable } from "../../hooks/Editing";
import { describesPerformance } from "../../model/workReducer";
import { count } from "../../utils/utils";

interface Metadata {
    author: string
    title: string
}

interface MetadataDeskProps {
    metadata: Metadata
    setMetadata: React.Dispatch<React.SetStateAction<Metadata>>
    /** False in the viewer, where the two fields are set type rather than a form. */
    editable: boolean
    callCount: number
}

const UI_FONT_FAMILY = 'Inter, system-ui, sans-serif';

/** The title and author are set in a serif; see `index.css` for the faces. */
const TITLE_FONT_FAMILY = '"EB Garamond", Garamond, "Times New Roman", serif';

/**
 * The column. `content-box`, so that the 46rem is the measure of the text without the side
 * padding (`CssBaseline` sets `border-box` app-wide).
 */
const page = {
    boxSizing: 'content-box',
    padding: '5rem 3rem 4rem 3rem',
    maxWidth: '46rem',
} as const;

const titleType = {
    fontFamily: TITLE_FONT_FAMILY,
    fontSize: 'clamp(1.5rem, 3vw, 2rem)',
    fontWeight: 400,
    lineHeight: 1.15,
    color: '#111827',
} as const;

const authorType = {
    fontFamily: TITLE_FONT_FAMILY,
    fontSize: '1.125rem',
    fontWeight: 400,
    lineHeight: 1.4,
    color: '#6b7280',
} as const;

/** The gap the title and author keep between them. */
const authorGap = { marginTop: '0.75rem' } as const;

/**
 * Holds a `textarea` at exactly the height its text needs, so a wrapped title stays in sight.
 * Measured again when the text or the width changes.
 */
const useAutoHeight = (text: string) => {
    const ref = useRef<HTMLTextAreaElement>(null);

    useLayoutEffect(() => {
        const fit = () => {
            const element = ref.current;
            if (!element) return;
            element.style.height = 'auto';
            element.style.height = `${element.scrollHeight}px`;
        };
        fit();
        window.addEventListener('resize', fit);
        return () => window.removeEventListener('resize', fit);
    }, [text]);

    return ref;
};

/**
 * A field that reads as set type until hovered: the block is drawn wider than the glyphs
 * (padding out, margin back in), so the text does not move. The viewer's `<span>` lands in the
 * same place.
 */
const field = {
    display: 'block',
    width: 'calc(100% + 12px)',
    marginLeft: '-6px',
    marginBlock: '-2px',
    padding: '2px 6px',
    border: 'none',
    outline: 'none',
    borderRadius: '4px',
    backgroundColor: 'transparent',
    // The height is the hook's to set, and a scrollbar would only appear between its two writes.
    resize: 'none',
    overflow: 'hidden',
    transition: 'background-color 120ms ease, box-shadow 120ms ease',
    '&::placeholder': { color: '#9ca3af', fontStyle: 'italic', opacity: 1 },
    '&:hover': { backgroundColor: '#f3f4f6' },
    '&:focus': { backgroundColor: '#ffffff', boxShadow: 'inset 0 -1px 0 #e5e7eb' },
} as const;

export const MetadataDesk = ({
    metadata,
    setMetadata,
    editable,
    callCount,
}: MetadataDeskProps) => {
    // Typing stays local and reaches the document on blur: a commit rebuilds the chain's
    // `InsertMetadata` call, and refitting between keystrokes would be three seconds each.
    const [draft, setDraft] = useState(metadata);

    // What the document last said, compared by value: a document replaced from outside replaces
    // the draft, while committing our own edit does not count as one.
    const [seen, setSeen] = useState(metadata);
    if (metadata.title !== seen.title || metadata.author !== seen.author) {
        setSeen(metadata);
        setDraft(metadata);
    }

    // Escape reverts and blurs at once, and `blur()` is synchronous: the flag keeps the blur
    // handler from committing the edited draft.
    const reverting = useRef(false);

    const titleRef = useAutoHeight(draft.title);
    const authorRef = useAutoHeight(draft.author);

    const commit = () => {
        if (reverting.current) {
            reverting.current = false;
            return;
        }
        if (draft.title === metadata.title && draft.author === metadata.author) return;
        setMetadata(draft);
    };

    const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.key === 'Enter') {
            // A title wraps, but it is still one line of text: Enter ends the edit, not the line.
            event.preventDefault();
            event.currentTarget.blur();
        } else if (event.key === 'Escape') {
            reverting.current = true;
            setDraft(metadata);
            event.currentTarget.blur();
        }
    };

    return (
        <Box sx={page}>
            {editable ? (
                <Box
                    component="textarea"
                    ref={titleRef}
                    rows={1}
                    aria-label="Title"
                    placeholder="Untitled"
                    value={draft.title}
                    onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => {
                        setDraft((current) => ({ ...current, title: event.target.value }));
                    }}
                    onKeyDown={handleKeyDown}
                    onBlur={commit}
                    sx={{ ...titleType, ...field }}
                />
            ) : (
                <Box component="span" sx={{ ...titleType, display: 'block' }}>
                    {metadata.title || 'Untitled'}
                </Box>
            )}

            {editable ? (
                <Box
                    component="textarea"
                    ref={authorRef}
                    rows={1}
                    aria-label="Author"
                    placeholder="Unattributed"
                    value={draft.author}
                    onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => {
                        setDraft((current) => ({ ...current, author: event.target.value }));
                    }}
                    onKeyDown={handleKeyDown}
                    onBlur={commit}
                    sx={{ ...authorType, ...field, ...authorGap }}
                />
            ) : (
                <Box component="span" sx={{ ...authorType, ...authorGap, display: 'block' }}>
                    {metadata.author || 'Unattributed'}
                </Box>
            )}

            <Box
                sx={{
                    marginTop: '2.5rem',
                    fontFamily: UI_FONT_FAMILY,
                    fontSize: 12,
                    color: '#9ca3af',
                }}
            >
                {count(callCount, 'call')}
            </Box>
        </Box>
    )
}

/**
 * The metadata desk as the registry dispatches it: connects the page above to the document, the
 * one desk that needs no fit.
 */
export const MetadataDeskEntry = () => {
    const { metadata, setMetadata, calls } = useWorkDocument();
    const editable = useEditable();

    // `InsertMetadata` writes `<metadata>` rather than an instruction, so counting it would make
    // an otherwise empty document report a call it does not have.
    const callCount = useMemo(() => calls.filter(describesPerformance).length, [calls]);

    return (
        <MetadataDesk
            metadata={metadata}
            setMetadata={setMetadata}
            editable={editable}
            callCount={callCount}
        />
    );
};
