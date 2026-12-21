import { useState } from 'react';
import { Box, InputBase, Typography } from '@mui/material';
import { colorForPart } from './partColors';
import type { LegendPart } from './legendParts';
import { voiceLabel } from './voiceLabel';

interface PartsLegendProps {
    parts: readonly LegendPart[];
    selected: ReadonlySet<number>;
    /** The voice picked out of a part, so it can be sent somewhere else on its own. */
    selectedVoice: string | undefined;
    onSelect: (part: number, additive: boolean) => void;
    onSelectVoice: (key: string | undefined) => void;
    onRename: (part: number, name: string) => void;
    onIsolate: (part: number | undefined) => void;
    /** False in the viewer: names are text, voices are labels, and rows are not picked. */
    editable?: boolean;
}

/**
 * What the colours mean, and where a part is named.
 *
 * Each row states its voices in words, since hue alone is not accessible, and hovering one dims
 * every other part in the score.
 */
export const PartsLegend = ({
    parts,
    selected,
    selectedVoice,
    onSelect,
    onSelectVoice,
    onRename,
    onIsolate,
    editable = true,
}: PartsLegendProps) => (
    <Box
        sx={{
            width: 232,
            flexShrink: 0,
            borderRight: '1px solid #e5e7eb',
            bgcolor: '#ffffff',
            overflowY: 'auto',
        }}
        onMouseLeave={() => {
            onIsolate(undefined);
        }}
    >
        <Typography variant="subtitle2" sx={{ px: 1.5, py: 1, fontWeight: 'bold' }}>
            Parts
        </Typography>

        {parts.map((part) => (
            <PartRow
                key={part.number}
                part={part}
                selected={selected.has(part.number)}
                selectedVoice={selectedVoice}
                onSelect={onSelect}
                onSelectVoice={onSelectVoice}
                onRename={onRename}
                onIsolate={onIsolate}
                editable={editable}
            />
        ))}
    </Box>
);

interface PartRowProps {
    part: LegendPart;
    selected: boolean;
    selectedVoice: string | undefined;
    onSelect: (part: number, additive: boolean) => void;
    onSelectVoice: (key: string | undefined) => void;
    onRename: (part: number, name: string) => void;
    onIsolate: (part: number | undefined) => void;
    editable: boolean;
}

const PartRow = ({
    part,
    selected,
    selectedVoice,
    onSelect,
    onSelectVoice,
    onRename,
    onIsolate,
    editable,
}: PartRowProps) => {
    // The field is uncontrolled between commits and commits on blur and Enter. The reducer
    // answers an unchanged layout by reference, so tabbing through names adds no undo steps.
    const [draft, setDraft] = useState<string | null>(null);
    const value = draft ?? part.name;

    const commit = () => {
        setDraft(null);
        if (draft !== null && draft !== part.name) onRename(part.number, draft);
    };

    return (
        <Box
            onMouseEnter={() => {
                onIsolate(part.number);
            }}
            onClick={
                editable
                    ? (event) => {
                          onSelect(part.number, event.metaKey || event.ctrlKey);
                      }
                    : undefined
            }
            sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                px: 1.5,
                py: 0.75,
                cursor: editable ? 'pointer' : 'default',
                bgcolor: selected ? '#f3f4f6' : 'transparent',
                boxShadow: selected ? 'inset 3px 0 0 #111827' : 'none',
                '&:hover': { bgcolor: '#f3f4f6' },
            }}
        >
            <Box
                sx={{
                    width: 12,
                    height: 12,
                    flexShrink: 0,
                    borderRadius: '2px',
                    bgcolor: colorForPart(part.number),
                }}
            />
            <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                {editable ? (
                    <InputBase
                        value={value}
                        placeholder={`Part ${String(part.number)}`}
                        onChange={(event) => {
                            setDraft(event.target.value);
                        }}
                        onBlur={commit}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter') event.currentTarget.blur();
                            if (event.key === 'Escape') setDraft(null);
                        }}
                        onClick={(event) => {
                            event.stopPropagation();
                        }}
                        inputProps={{ 'aria-label': `Name of part ${String(part.number)}` }}
                        sx={{ fontSize: '0.875rem', width: '100%' }}
                    />
                ) : (
                    <Typography sx={{ fontSize: '0.875rem' }} noWrap>
                        {part.name || `Part ${String(part.number)}`}
                    </Typography>
                )}
                {/* The voices, each selectable on its own, which is how a part is taken apart. */}
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, alignItems: 'center' }}>
                    {part.voices.length === 0 && (
                        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                            no voice
                        </Typography>
                    )}
                    {!editable && part.voices.map((voice) => (
                        <Typography
                            key={voice.key}
                            variant="caption"
                            sx={{
                                fontSize: '0.72rem',
                                px: 0.6,
                                py: 0.1,
                                borderRadius: '3px',
                                border: '1px solid #e5e7eb',
                                color: 'text.secondary',
                            }}
                        >
                            {voiceLabel(voice)}
                        </Typography>
                    ))}
                    {editable && part.voices.map((voice) => (
                        <Box
                            key={voice.key}
                            component="button"
                            aria-label={`Voice ${voiceLabel(voice)}`}
                            aria-pressed={selectedVoice === voice.key}
                            onClick={(event: React.MouseEvent) => {
                                event.stopPropagation();
                                onSelectVoice(selectedVoice === voice.key ? undefined : voice.key);
                            }}
                            sx={{
                                font: 'inherit',
                                fontSize: '0.72rem',
                                cursor: 'pointer',
                                px: 0.6,
                                py: 0.1,
                                borderRadius: '3px',
                                border: '1px solid',
                                borderColor: selectedVoice === voice.key ? '#111827' : '#e5e7eb',
                                bgcolor: selectedVoice === voice.key ? '#111827' : '#ffffff',
                                color: selectedVoice === voice.key ? '#ffffff' : 'text.secondary',
                            }}
                        >
                            {voiceLabel(voice)}
                        </Box>
                    ))}
                </Box>
            </Box>
        </Box>
    );
};
