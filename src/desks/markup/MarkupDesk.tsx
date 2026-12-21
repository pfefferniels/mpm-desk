import {
    memo,
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
} from 'react';
import { Box, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { Download } from '@mui/icons-material';
import { DeskToolbar } from '../../components/DeskToolbar';
import { APP_BAR_HEIGHT } from '../../components/toolbar/EditorAppBar';
import { ToolCheckbox } from '../../components/toolbar/ToolCheckbox';
import { ToolGroup } from '../../components/toolbar/ToolGroup';
import { ToolStatus } from '../../components/toolbar/ToolStatus';
import { ToolbarButton } from '../../components/toolbar/ToolbarButton';
import { useCallSelection } from '../../hooks/CallSelection';
import { useWorkDocument } from '../../hooks/WorkDocument';
import { renderPerformance } from '../../utils/espressivo';
import { documentSlug, downloadAsFile } from '../../utils/utils';
import { indexMarkup } from './markupIndex';
import { SilentOrnaments } from '../SilentOrnaments';
import type { ViewProps } from '../TransformerViewProps';

/** Which of the two documents is on screen. */
type Pane = 'MPM' | 'MSM';

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

// The gray ramp of `theme.ts`, written out because the rows are raw elements rather than `sx`:
// over a thousand of them.
const GRAY_200 = '#e5e7eb';
const GRAY_400 = '#9ca3af';
const GRAY_100 = '#f3f4f6';

/**
 * One colour per MPM element type, for the rule at the left of the line that opens one; a type
 * with no entry answers `#666`. `movement` is neutral: the pedal is a condition, not a gesture.
 */
const TYPE_COLORS: Record<string, string> = {
    dynamics: '#8e44ad',
    tempo: '#16a085',
    ornament: '#d35400',
    articulation: '#2c3e50',
    rubato: '#e74c3c',
    accentuationPattern: '#2980b9',
    movement: '#475569',
};

/**
 * Two shapes, because the row's width and the wrap setting are one decision.
 *
 * Unwrapped, the row is as wide as its longest line, so a selected line's background reaches
 * across what is scrolled out to the right. Wrapped, it is the pane's width and the text shrinks
 * into it (`min-width: 0`).
 */
const ROW: CSSProperties = {
    display: 'flex',
    alignItems: 'flex-start',
    width: 'max-content',
    minWidth: '100%',
};
const ROW_WRAPPED: CSSProperties = { display: 'flex', alignItems: 'flex-start' };

const TEXT: CSSProperties = { whiteSpace: 'pre' };
const TEXT_WRAPPED: CSSProperties = {
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    minWidth: 0,
};

interface RowProps {
    line: number;
    text: string;
    /** The element this line opens, where it carries an id: the type colour's key. */
    type?: string;
    id?: string;
    /** One of the selected calls wrote this element. */
    active: boolean;
    wrap: boolean;
    onOpen: (id: string) => void;
}

/**
 * One line, and every state it can be in.
 *
 * `memo`, since the list is over a thousand long; every prop but the stable `onOpen` is a
 * primitive. The line number is drawn by the container as a CSS counter.
 */
const Row = memo(({ line, text, type, id, active, wrap, onOpen }: RowProps) => {
    const style: CSSProperties = {
        ...(wrap ? ROW_WRAPPED : ROW),
        borderLeft: `3px solid ${type === undefined ? 'transparent' : (TYPE_COLORS[type] ?? '#666')}`,
        ...(active && { background: GRAY_200 }),
    };

    return (
        <div
            data-line={line}
            {...(id !== undefined && {
                'data-id': id,
                title: id,
            })}
            {...(active && { 'data-active': '' })}
            onClick={id === undefined ? undefined : () => onOpen(id)}
            style={style}
        >
            <span style={wrap ? TEXT_WRAPPED : TEXT}>{text}</span>
        </div>
    );
});
Row.displayName = 'Row';

/**
 * The document, as text: what every other desk writes, read back.
 *
 * Selecting a call lands on its elements, and clicking an instruction opens the desk that wrote
 * it. The browser's own find searches it, since every line is in the DOM. It joins no
 * `ScrollSyncProvider` domain: its axis is a document, neither ticks nor seconds.
 */
export const MarkupDesk = ({ msm, mpm, performanceXml }: ViewProps) => {
    const { metadata } = useWorkDocument();
    const { activeElements, callForElement, focusCall } = useCallSelection();
    const [pane, setPane] = useState<Pane>('MPM');
    const [wrap, setWrap] = useState(false);
    const [exported, setExported] = useState<'' | 'saved' | 'failed'>('');

    const viewRef = useRef<HTMLDivElement>(null);

    // The MSM is built by espressivo from the alignment, so it is derived only when it is the
    // pane being shown; the MPM is the string the fit already produced.
    const source = useMemo(
        () => (pane === 'MPM' ? performanceXml : (msm.serialize() ?? '')),
        [pane, performanceXml, msm],
    );
    const doc = useMemo(() => indexMarkup(source), [source]);

    const activeLines = useMemo(() => {
        const set = new Set<number>();
        for (const id of activeElements) {
            const line = doc.lineOf.get(id);
            if (line !== undefined) set.add(line);
        }
        return set;
    }, [activeElements, doc]);

    const firstActive = activeLines.size === 0 ? undefined : Math.min(...activeLines);

    useEffect(() => {
        if (firstActive === undefined) return;
        // `nearest`, so the playhead passing through a selection nudges the pane into range
        // rather than yanking it to the middle.
        viewRef.current
            ?.querySelector(`[data-line="${firstActive}"]`)
            ?.scrollIntoView({ block: 'nearest' });
    }, [firstActive, doc]);

    /**
     * Opens the desk that wrote this element, through `focusCall`. An element no call answers
     * for leaves the editor where it was; the question is asked only on the click.
     */
    const open = useCallback(
        (id: string) => {
            const call = callForElement(id);
            if (call) focusCall(call);
        },
        [callForElement, focusCall],
    );

    /**
     * The performance as MIDI, a plain render through `renderPerformance`: the document as it
     * stands, not as the playback knob colours it.
     */
    const downloadMidi = useCallback(() => {
        try {
            const midi = renderPerformance({
                // The score half only: with the recording's timing as well, the document would be
                // ambiguous about which it means.
                msm: msm.serializeScore() ?? '',
                mpm: performanceXml,
            });
            downloadAsFile(
                new Blob([midi as BlobPart]),
                `${documentSlug(metadata.title)}.mid`,
                'audio/midi',
            );
            setExported('saved');
        } catch (error) {
            console.error('Failed to render the performance to MIDI:', error);
            setExported('failed');
        }
    }, [msm, performanceXml, metadata.title]);

    return (
        <div>
            <DeskToolbar>
                <ToolGroup label='View'>
                    <ToggleButtonGroup
                        value={pane}
                        exclusive
                        // The pressed button answers a click with `null`, typed `any`; that click
                        // keeps the pane.
                        onChange={(_, next: Pane | null) => {
                            if (next === null || next === pane) return;
                            setPane(next);
                        }}
                        size='small'
                    >
                        <ToggleButton value='MPM'>MPM</ToggleButton>
                        <ToggleButton value='MSM'>MSM</ToggleButton>
                    </ToggleButtonGroup>
                    <ToolCheckbox
                        checked={wrap}
                        onChange={setWrap}
                        label='Wrap'
                    />
                </ToolGroup>

                <ToolGroup label='Document'>
                    <ToolbarButton
                        primary
                        icon={<Download fontSize='small' />}
                        label='Download MIDI'
                        tooltip=''
                        onClick={downloadMidi}
                    >
                        Download MIDI
                    </ToolbarButton>
                    <ToolStatus width={52} tone='warning'>
                        {exported === 'failed' ? 'failed' : ''}
                    </ToolStatus>
                </ToolGroup>

                {/* The whole document, not a scope: the markup is read and exported whole. */}
                <ToolGroup>
                    <SilentOrnaments mpm={mpm} />
                </ToolGroup>
            </DeskToolbar>

            <Box
                sx={{
                    display: 'flex',
                    flexDirection: 'column',
                    // The bar is `position: sticky`, so it takes its height out of the viewport
                    // without any layout saying so. This desk is the one that fills what is left.
                    height: `calc(100dvh - ${APP_BAR_HEIGHT}px)`,
                }}
            >
                <Box
                    ref={viewRef}
                    sx={{
                        flex: 1,
                        minHeight: 0,
                        overflow: 'auto',
                        fontFamily: MONO,
                        fontSize: 12,
                        lineHeight: 1.55,
                        py: 1,
                        counterReset: 'markup-line',
                        // One serialisation for the whole list rather than one per line, and the
                        // only way a raw element gets a hover state at all.
                        '& [data-id]': { cursor: 'pointer' },
                        '& [data-id]:hover': { background: GRAY_100 },
                        '& [data-line]': { counterIncrement: 'markup-line' },
                        // [knowledge] Generated content, not text: find-in-page must not match
                        // line numbers. Sticky works because the row is a flex container.
                        '& [data-line]::before': {
                            content: 'counter(markup-line)',
                            position: 'sticky',
                            left: 0,
                            flexShrink: 0,
                            width: '4.5ch',
                            pr: '1.5ch',
                            textAlign: 'right',
                            color: GRAY_400,
                            background: '#ffffff',
                            userSelect: 'none',
                            fontVariantNumeric: 'tabular-nums',
                        },
                    }}
                >
                    {doc.lines.map((line, index) => (
                        <Row
                            key={index}
                            line={index}
                            text={line.text}
                            {...(line.type !== undefined && { type: line.type })}
                            {...(pane === 'MPM' && line.id !== undefined && { id: line.id })}
                            active={activeLines.has(index)}
                            wrap={wrap}
                            onOpen={open}
                        />
                    ))}
                </Box>
            </Box>
        </div>
    );
};
