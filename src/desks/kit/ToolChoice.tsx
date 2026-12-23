import { ToggleButton, ToggleButtonGroup } from '@mui/material';

interface ToolChoiceProps<T extends string | number> {
    /** The value pressed, if any. */
    value: T | undefined;
    /** The values offered, each with the word on its button. */
    choices: readonly { value: T; label: string }[];
    /** Hears of a value other than `value`. */
    onChange: (next: T) => void;
    /** What a click on the pressed button does: lets it go. Absent, the click keeps it. */
    onClear?: () => void;
    disabled?: boolean;
}

/** A row of buttons for the app bar, of which one at most is pressed. */
export const ToolChoice = <T extends string | number>({ value, choices, onChange, onClear, disabled }: ToolChoiceProps<T>) => (
    <ToggleButtonGroup
        value={value ?? null}
        exclusive
        disabled={disabled}
        // [knowledge] The group answers a click on the pressed button with `null`.
        onChange={(_, next: T | null) => {
            if (next === null) onClear?.();
            else if (next !== value) onChange(next);
        }}
        size="small"
    >
        {choices.map((choice) => (
            <ToggleButton key={choice.value} value={choice.value}>
                {choice.label}
            </ToggleButton>
        ))}
    </ToggleButtonGroup>
);
