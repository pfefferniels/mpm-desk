import { useTheme } from '@mui/material/styles';
import { theme } from '../../../theme';

/** The roll's colours and type: its chrome from the theme, its data palette stated here. */

// The hands, a grace note, and described tempo on the ruler.
export const RIGHT_HAND = '#2c47cf';
export const LEFT_HAND = '#bf5412';
export const GRACE = '#7a3fb0';
/** Also the badge of a remark the expert asks back about. */
export const DESCRIBED = '#0b7566';

/** Remark words: the Desk's own face, a size up from its labels. */
export const WORDS_FAMILY = theme.typography.fontFamily ?? 'sans-serif';
export const WORDS_SIZE = 13;
/** As CSS states a font, for measuring the words before they are drawn. */
export const WORDS_FONT = `${String(WORDS_SIZE)}px ${WORDS_FAMILY}`;

/** The theme's tokens, under the names the drawing has for them. */
export interface Tones {
    paper: string;
    ink: string;
    /** The second ink: bar lines, the key signature, and the shadows. */
    soft: string;
    /** The third: whatever is only assumed, a remark that is set aside, the names in the gutter. */
    faint: string;
    rule: string;
    pencil: string;
    /** A remark that could not be carried out, and how far a note is from where it was played. */
    trouble: string;
    /** The Desk's own face, for numbers and names. */
    type: string | undefined;
}

export const useTones = (): Tones => {
    const { palette, typography } = useTheme();
    return {
        paper: palette.background.paper,
        ink: palette.text.primary,
        soft: palette.text.secondary,
        faint: palette.text.disabled,
        rule: palette.divider,
        pencil: palette.primary.light,
        trouble: palette.error.main,
        type: typography.fontFamily,
    };
};
