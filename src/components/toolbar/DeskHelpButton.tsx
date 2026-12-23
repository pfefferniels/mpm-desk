import { Fragment, useRef, useState } from 'react';
import { useHotkeys } from 'react-hotkeys-hook';
import { Box, IconButton, Popover, Tooltip, Typography } from '@mui/material';
import { InfoOutlined } from '@mui/icons-material';
import type { DeskHelp } from '../../desks/DeskSwitch';
import { useEditable } from '../../hooks/Editing';

// [knowledge] The help comes from the registry (`DeskHelp`), not the desk module: the button is
// drawn before the desk module loads.
interface DeskHelpButtonProps {
    /** The open desk's name, the popover's heading. */
    deskName: string;
    help: DeskHelp;
}

/**
 * A button whose popover says what the open desk is for and what can be done on it; `?` opens it
 * too. Lists the gestures the mode offers (no `DeskAction.edits` in the viewer, no
 * `DeskAction.viewOnly` in the editor), then the desk's key to its marks where it has one.
 */
export const DeskHelpButton = ({ deskName, help }: DeskHelpButtonProps) => {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const button = useRef<HTMLButtonElement>(null);
    const label = `About the ${deskName} desk`;
    const editable = useEditable();
    const actions = help.actions?.filter((action) => (editable ? !action.viewOnly : !action.edits));

    // [knowledge] Match `?` as typed: layouts put it on different keys, with or without Shift.
    useHotkeys(
        '?',
        (event) => {
            if (event.metaKey || event.ctrlKey) return;
            event.preventDefault();
            setAnchor(button.current);
        },
        { useKey: true, ignoreModifiers: true },
    );

    return (
        <>
            <Tooltip title={`${label} (?)`}>
                <IconButton
                    ref={button}
                    aria-label={label}
                    onClick={(event) => {
                        setAnchor(event.currentTarget);
                    }}
                    sx={{ flexShrink: 0, color: 'text.disabled' }}
                >
                    <InfoOutlined fontSize='small' />
                </IconButton>
            </Tooltip>

            <Popover
                open={anchor !== null}
                anchorEl={anchor}
                onClose={() => {
                    setAnchor(null);
                }}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
                slotProps={{
                    paper: {
                        sx: { maxWidth: 460, p: 2, border: 1, borderColor: 'divider' },
                    },
                }}
            >
                <Typography variant='subtitle2' sx={{ textTransform: 'capitalize' }}>
                    {deskName}
                </Typography>
                <Typography variant='body2' color='text.secondary' sx={{ mt: 0.5 }}>
                    {help.summary}
                </Typography>

                {actions !== undefined && actions.length > 0 && (
                    <Box
                        sx={{
                            mt: 1.5,
                            display: 'grid',
                            gridTemplateColumns: 'auto 1fr',
                            columnGap: 1.5,
                            rowGap: 0.75,
                            alignItems: 'baseline',
                        }}
                    >
                        {actions.map(({ gesture, does }) => (
                            <Fragment key={gesture}>
                                <Typography
                                    variant='caption'
                                    sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}
                                >
                                    {gesture}
                                </Typography>
                                <Typography variant='caption' color='text.secondary'>
                                    {does}
                                </Typography>
                            </Fragment>
                        ))}
                    </Box>
                )}

                {help.key !== undefined && help.key.length > 0 && (
                    <>
                        <Typography variant='caption' component='div' sx={{ mt: 1.5, fontWeight: 600, color: 'text.secondary', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                            Key
                        </Typography>
                        <Box
                            data-key
                            sx={{
                                mt: 0.5,
                                display: 'grid',
                                gridTemplateColumns: 'auto 1fr',
                                columnGap: 1.5,
                                rowGap: 0.75,
                                alignItems: 'baseline',
                            }}
                        >
                            {help.key.map(({ mark, means }) => (
                                <Fragment key={mark}>
                                    <Typography variant='caption' sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                                        {mark}
                                    </Typography>
                                    <Typography variant='caption' color='text.secondary'>
                                        {means}
                                    </Typography>
                                </Fragment>
                            ))}
                        </Box>
                    </>
                )}
            </Popover>
        </>
    );
};
