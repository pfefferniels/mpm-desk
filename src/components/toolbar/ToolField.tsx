import { Clear } from '@mui/icons-material';
import { Box, IconButton, InputAdornment, TextField } from '@mui/material';
import { ToolLabel } from './ToolGroup';

interface ToolFieldProps {
    /** Shown beside the field, and used as the field's accessible name. */
    label: string;
    value: string | number;
    /** Called with the raw string, even for `type='number'`; the caller parses and handles `''`. */
    onChange: (value: string) => void;
    type?: 'text' | 'number';
    width?: number;
    placeholder?: string;
    clearable?: boolean;
}

/** A text or number field with its name beside it, 30px tall to fit a toolbar row. */
// [knowledge] No `InputLabel`: its notch does not fit a 30px field. `InputProps`/`inputProps`, not
// `slotProps`, which MUI 5.18's `TextField` lacks and passes on to the DOM.
export const ToolField = ({
    label,
    value,
    onChange,
    type = 'text',
    width = 96,
    placeholder,
    clearable,
}: ToolFieldProps) => (
    <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
        <ToolLabel>{label}</ToolLabel>
        <TextField
            size='small'
            variant='outlined'
            type={type}
            value={value}
            placeholder={placeholder}
            onChange={(event) => onChange(event.target.value)}
            inputProps={{ 'aria-label': label }}
            InputProps={
                clearable && String(value) !== ''
                    ? {
                          endAdornment: (
                              <InputAdornment position='end'>
                                  <IconButton
                                      size='small'
                                      edge='end'
                                      // Named for its field, which "button" alone does not say
                                      aria-label={`Clear ${label}`}
                                      onClick={() => onChange('')}
                                      sx={{ p: 0.25 }}
                                  >
                                      <Clear sx={{ fontSize: 16 }} />
                                  </IconButton>
                              </InputAdornment>
                          ),
                      }
                    : undefined
            }
            sx={{ width, '& .MuiInputBase-root': { height: 30 } }}
        />
    </Box>
);
