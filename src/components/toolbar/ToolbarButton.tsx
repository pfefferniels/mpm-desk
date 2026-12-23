import { Button, IconButton, ToggleButton, Tooltip } from '@mui/material';
import type { ReactElement, ReactNode } from 'react';

interface ToolControlProps {
    /** The button's text; omitted, the button is an icon-only `IconButton`. */
    children?: ReactNode;
    icon?: ReactNode;
    /** The tooltip, required so that a disabled control can say why. */
    tooltip: string;
    /** The accessible name, where the tooltip makes a poor one; defaults to `tooltip`. */
    label?: string;
    disabled?: boolean;
}

/** Wraps a control in its tooltip, given as a description rather than as its name. */
// [knowledge] Keep the `<span>` unconditional: a disabled button fires no hover, and wrapping
// only when disabled remounts the button and loses its focus.
const Hinted = ({ tooltip, children }: { tooltip: string; children: ReactElement }) => (
    <Tooltip describeChild title={tooltip}>
        <span style={{ display: 'inline-flex' }}>{children}</span>
    </Tooltip>
);

interface ToolbarButtonProps extends ToolControlProps {
    /** The one filled button of a desk: the action the desk exists to perform. */
    primary?: boolean;
    onClick: () => void;
}

/** A button in the app bar: outlined, or filled where `primary`. */
// [knowledge] No `variant` prop: a desk has one filled button, its principal action, and
// `primary` keeps that searchable. Nothing enforces the count.
export const ToolbarButton = ({
    children,
    icon,
    tooltip,
    label,
    disabled,
    primary,
    onClick,
}: ToolbarButtonProps) => (
    <Hinted tooltip={tooltip}>
        {children === undefined ? (
            <IconButton
                size='small'
                color={primary ? 'primary' : 'default'}
                aria-label={label ?? tooltip}
                disabled={disabled}
                onClick={onClick}
            >
                {icon}
            </IconButton>
        ) : (
            <Button
                size='small'
                disableElevation
                startIcon={icon}
                variant={primary ? 'contained' : 'outlined'}
                color={primary ? 'primary' : 'inherit'}
                aria-label={label ?? tooltip}
                disabled={disabled}
                onClick={onClick}
            >
                {children}
            </Button>
        )}
    </Hinted>
);

interface ToolbarToggleProps extends ToolControlProps {
    selected: boolean;
    /** Called with what the toggle is about to become. */
    onChange: (selected: boolean) => void;
}

/** A control that is either on or off, and says so by staying pressed. */
export const ToolbarToggle = ({
    children,
    icon,
    tooltip,
    label,
    disabled,
    selected,
    onChange,
}: ToolbarToggleProps) => (
    <Hinted tooltip={tooltip}>
        <ToggleButton
            size='small'
            value='on'
            selected={selected}
            disabled={disabled}
            aria-label={label ?? tooltip}
            onChange={() => onChange(!selected)}
            sx={{ gap: 0.5 }}
        >
            {icon}
            {children}
        </ToggleButton>
    </Hinted>
);
