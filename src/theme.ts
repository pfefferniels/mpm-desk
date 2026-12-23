import { createTheme } from '@mui/material/styles';

/** The chrome's neutral grays. */
// [knowledge] Keep data palettes such as the markup desk's `TYPE_COLORS` out of the theme, and the
// ground white and neutral: plotted colours are read against it.
const gray = {
    50: '#f9fafb',
    100: '#f3f4f6',
    200: '#e5e7eb',
    300: '#d1d5db',
    400: '#9ca3af',
    500: '#6b7280',
    700: '#374151',
    900: '#111827',
};

export const theme = createTheme({
    palette: {
        mode: 'light',
        /** Near-black, for contrast with white. */
        // [knowledge] Keep `light` set: MUI's derived hover for a near-black main is invisible, so
        // `containedPrimary` below hovers up into `light`.
        primary: {
            main: gray[900],
            light: gray[700],
            dark: '#000000',
            contrastText: '#ffffff',
        },
        // The "needs attention" amber.
        warning: {
            main: '#b45309',
            contrastText: '#ffffff',
        },
        background: {
            default: '#ffffff',
            paper: '#ffffff',
        },
        divider: gray[200],
        text: {
            primary: gray[900],
            secondary: gray[500],
            disabled: gray[400],
        },
        /** Only `hover`: buttons compute their own hover and ignore the rest of `action`. */
        action: {
            hover: gray[100],
        },
    },
    shape: {
        borderRadius: 6,
    },
    typography: {
        fontFamily: 'Inter, system-ui, Avenir, Helvetica, Arial, sans-serif',
        /** No uppercase on buttons and toggle buttons; the tool-group labels carry it. */
        button: {
            textTransform: 'none',
        },
        /** The caption naming a run of toolbar controls (`ToolLabel`), sized for a 44px row. */
        overline: {
            display: 'inline',
            fontSize: 10,
            fontWeight: 600,
            lineHeight: 1,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            color: gray[400],
        },
    },
    components: {
        MuiCssBaseline: {
            styleOverrides: {
                /** Bravura Text has one weight and EB Garamond a real italic: never synthesise. */
                html: {
                    fontSynthesis: 'none',
                    textRendering: 'optimizeLegibility',
                },
                /** Form controls take the page's font rather than the platform's. */
                'button, input, optgroup, select, textarea': {
                    fontFamily: 'inherit',
                },
            },
        },
        MuiButton: {
            defaultProps: {
                size: 'small',
                disableElevation: true,
            },
            styleOverrides: {
                // Neutral outlined buttons: near-black label on a divider-grey rule.
                outlinedPrimary: ({ theme }) => ({
                    color: theme.palette.text.primary,
                    borderColor: theme.palette.divider,
                    '&:hover': {
                        borderColor: theme.palette.text.disabled,
                        backgroundColor: theme.palette.action.hover,
                    },
                }),
                // `hover: none` keeps a touch device from showing a stuck hover after a tap.
                containedPrimary: ({ theme }) => ({
                    '&:hover': {
                        backgroundColor: theme.palette.primary.light,
                        '@media (hover: none)': {
                            backgroundColor: theme.palette.primary.main,
                        },
                    },
                }),
            },
        },
        MuiIconButton: {
            defaultProps: {
                size: 'small',
            },
        },
        // Both: some desks use a `ToggleButton` outside any group.
        MuiToggleButton: {
            defaultProps: {
                size: 'small',
            },
        },
        MuiToggleButtonGroup: {
            defaultProps: {
                size: 'small',
            },
        },
        MuiTooltip: {
            defaultProps: {
                arrow: true,
            },
        },
    },
});
