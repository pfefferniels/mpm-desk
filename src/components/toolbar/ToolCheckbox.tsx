import { Checkbox, FormControlLabel, Tooltip } from '@mui/material';

interface ToolCheckboxProps {
    checked: boolean;
    onChange: (checked: boolean) => void;
    label: string;
    tooltip?: string;
}

/** A checkbox sized for a toolbar row: tighter padding, no negative margin, a `caption` label. */
// [knowledge] Keep the `Tooltip` unconditional: a conditional one remounts the checkbox once a
// caller passes a hint. MUI never opens a tooltip with an empty title.
export const ToolCheckbox = ({ checked, onChange, label, tooltip }: ToolCheckboxProps) => (
    <Tooltip describeChild title={tooltip ?? ''}>
        <FormControlLabel
            control={
                <Checkbox
                    size='small'
                    checked={checked}
                    onChange={(event) => onChange(event.target.checked)}
                    sx={{ p: 0.5 }}
                />
            }
            label={label}
            sx={{
                flexShrink: 0,
                ml: 0,
                mr: 0.25,
                '& .MuiFormControlLabel-label': { typography: 'caption', whiteSpace: 'nowrap' },
            }}
        />
    </Tooltip>
);
