import { useId, useState } from 'react';
import { Box, Button, Divider, ListItemIcon, ListItemText, ListSubheader, Menu, MenuItem } from '@mui/material';
import { ArrowDropDown, PlayArrow, Stop, VolumeUp } from '@mui/icons-material';
import { useTransport, type Offered } from '../../hooks/Transport';
import { sampleLoadingHint, useSampleLoading } from '../../performance/piano';
import { SampleProgress } from '../SampleLoading';
import { ToolbarButton } from './ToolbarButton';

/** How wide the slot that names what plays is, on a window that has room for it. */
const NAME_WIDTH = 168;

/** `The MPM` as it reads after `Play`: `Play the MPM`. */
const inSentence = (label: string) => label.charAt(0).toLowerCase() + label.slice(1);

/** What sits before an option's name in the menu: that it sounds, or the colour it is drawn in. */
const Mark = ({ option }: { option: Offered }) =>
    option.sounding ? (
        <VolumeUp fontSize="small" color="primary" />
    ) : option.colour ? (
        <Box
            component="span"
            aria-hidden
            sx={{
                width: 10,
                height: 10,
                ml: 0.5,
                borderRadius: '50%',
                bgcolor: option.colour,
                border: 1,
                borderColor: 'rgba(0, 0, 0, 0.35)',
            }}
        />
    ) : null;

interface TransportButtonProps {
    /** What the open desk calls itself: the heading of its options in the menu. */
    deskName: string;
}

/**
 * The app bar's one Play, and what it plays.
 *
 * Two controls side by side: Play, which plays what is chosen or stops whatever sounds, and the
 * name of what is chosen, which opens the menu of everything there is to hear. The document's MPM
 * heads the menu, and the open desk's options follow under its name; see `Transport.tsx` for who
 * offers them and what is chosen when.
 *
 * ## Picking from the menu plays
 *
 * An item is a thing to hear, so picking one is hearing it, rather than readying the button to.
 * Where something sounds already that is a turn from it to the item picked: a desk that has the
 * same passage in another version takes it up at the same place, as its number keys do. An item
 * that sounds already sounds on.
 *
 * ## The width holds
 *
 * The name is cut short rather than let grow, for the reason everything in row one holds its
 * width: what moves pushes everything beside it. On a phone the name is left out, and the arrow
 * alone opens the menu, which says what is chosen by marking it.
 */
export const TransportButton = ({ deskName }: TransportButtonProps) => {
    const { offered, chosen, sounding, pending, play, toggle } = useTransport();
    const samples = useSampleLoading();
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const menuId = useId();

    const unavailable = chosen ? chosen.unavailable : 'There is nothing to play';
    const playing = sounding && !pending;

    const tooltip =
        samples.loading || samples.failed
            ? sampleLoadingHint(samples, sounding)
            : sounding
              ? 'Stop (Space)'
              : (unavailable ?? `Play ${inSentence(chosen?.label ?? '')} (Space)`);

    const item = (option: Offered) => (
        <MenuItem
            key={option.id}
            selected={option.id === chosen?.id}
            disabled={option.unavailable !== undefined}
            onClick={() => {
                setAnchor(null);
                play(option.id);
            }}
        >
            <ListItemIcon>
                <Mark option={option} />
            </ListItemIcon>
            <ListItemText
                primary={option.label}
                // Disabled, an item takes no pointer and so shows no tooltip: why it cannot be
                // played is said under it instead of what it is.
                secondary={option.unavailable ?? option.detail}
                secondaryTypographyProps={{ sx: { maxWidth: 320, whiteSpace: 'normal' } }}
            />
        </MenuItem>
    );

    const ofDocument = offered.filter((option) => option.document);
    const ofDesk = offered.filter((option) => !option.document);

    return (
        <>
            {/* Stop, not Pause: no player here has a pause. And a press waiting for the samples
                is stopped like a sounding one, so the button offers Stop for it. */}
            <ToolbarButton
                icon={
                    samples.loading ? (
                        <SampleProgress size={18} />
                    ) : playing ? (
                        <Stop fontSize="small" />
                    ) : (
                        <PlayArrow fontSize="small" />
                    )
                }
                label={sounding ? 'Stop' : 'Play'}
                tooltip={tooltip}
                disabled={(!sounding && unavailable !== undefined) || samples.failed}
                onClick={toggle}
            />
            <Button
                size="small"
                color="inherit"
                endIcon={<ArrowDropDown />}
                aria-label={`What plays: ${chosen?.label ?? 'nothing'}`}
                aria-haspopup="menu"
                aria-expanded={anchor !== null}
                aria-controls={anchor ? menuId : undefined}
                // Off the focus, so that Space after picking plays rather than opening the menu
                // again. The keyboard still reaches it with Tab.
                onMouseDown={(event) => event.preventDefault()}
                onClick={(event) => setAnchor(event.currentTarget)}
                sx={{
                    flexShrink: 0,
                    width: { xs: 32, sm: NAME_WIDTH },
                    minWidth: 0,
                    px: { xs: 0, sm: 1 },
                    ml: -0.5,
                    justifyContent: 'space-between',
                    textTransform: 'none',
                    fontWeight: 400,
                    '& .MuiButton-endIcon': { ml: { xs: 0, sm: 0.5 } },
                }}
            >
                <Box
                    component="span"
                    sx={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        display: { xs: 'none', sm: 'block' },
                    }}
                >
                    {chosen?.label}
                </Box>
            </Button>
            <Menu
                id={menuId}
                anchorEl={anchor}
                open={anchor !== null}
                onClose={() => setAnchor(null)}
                MenuListProps={{ dense: true, 'aria-label': 'What to play' }}
            >
                {/* Arrays, not fragments: MUI's `Menu` reads its children to move the focus, and
                    does not look inside a fragment. */}
                {ofDocument.map(item)}
                {ofDesk.length > 0 && [
                    ...(ofDocument.length > 0 ? [<Divider key="rule" />] : []),
                    <ListSubheader key="desk" sx={{ lineHeight: '28px', textTransform: 'capitalize' }}>
                        {deskName}
                    </ListSubheader>,
                    ...ofDesk.map(item),
                ]}
            </Menu>
        </>
    );
};
