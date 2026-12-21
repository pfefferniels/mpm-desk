import { Box } from '@mui/material';
import { WORDS_FAMILY } from './roll/tones';

interface PenProps {
    value: string;
    onChange: (value: string) => void;
    /** What it asks for while nothing is written: what the remark will be about. */
    placeholder: string;
    /** Enter. */
    onSend: () => void;
    /** Esc. */
    onDrop: () => void;
}

const type = { fontFamily: WORDS_FAMILY, fontSize: 14, lineHeight: 1.3 } as const;

/** The field a remark is written in, as wide as its text; Shift-Enter breaks the line. */
export const Pen = ({ value, onChange, placeholder, onSend, onDrop }: PenProps) => (
    <Box data-pen sx={{ display: 'flex', alignItems: 'flex-start' }}>
        <Box
            data-sized={value || placeholder}
            sx={{
                display: 'inline-grid',
                minWidth: 150,
                maxWidth: 320,
                bgcolor: 'rgba(255, 255, 255, 0.92)',
                borderBottom: '1.5px solid',
                borderColor: 'primary.light',
                // [knowledge] Sized by an unseen copy of the text in the same grid cell.
                '&::after': {
                    content: 'attr(data-sized) " "',
                    visibility: 'hidden',
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'anywhere',
                },
                '& > textarea, &::after': { ...type, gridArea: '1 / 1 / 2 / 2', padding: '1px 3px 2px', margin: 0, border: 0 },
                '& > textarea': {
                    resize: 'none',
                    overflow: 'hidden',
                    outline: 'none',
                    background: 'none',
                    color: 'text.primary',
                    minWidth: 0,
                    '&::placeholder': { color: 'text.disabled' },
                },
            }}
        >
            <textarea
                // The reader has just pointed at what this is about, and is about to say it.
                autoFocus
                rows={1}
                aria-label="Your remark"
                autoComplete="off"
                spellCheck={false}
                placeholder={placeholder}
                value={value}
                onChange={(event) => onChange(event.target.value)}
                // After what is already written: a pen opened by a keystroke holds that letter.
                onFocus={(event) => event.target.setSelectionRange(event.target.value.length, event.target.value.length)}
                onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault();
                        onSend();
                    } else if (event.key === 'Escape') {
                        event.preventDefault();
                        event.stopPropagation();
                        onDrop();
                    }
                }}
            />
        </Box>
    </Box>
);
