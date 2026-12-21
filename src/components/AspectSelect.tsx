import React, { useState, type ReactElement } from 'react';
import {
    Card,
    Collapse,
    Divider,
    IconButton,
    List,
    ListItemButton,
    ListItemText,
    Tooltip,
    Typography,
    useMediaQuery,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { ChevronRight, ExpandLess, ExpandMore, InfoOutlined } from '@mui/icons-material';
import { correspondingDesks, type DocumentFacts } from '../desks/DeskSwitch';
import { useEditable } from '../hooks/Editing';

/** A menu row, with a tooltip giving `reason` where it is disabled. */
// [knowledge] Always wrap in the `<div>`: a disabled button fires no hover, and wrapping only
// when disabled would remount the row. Give a disabled row no `onClick`: only styling blocks it.
const Row = ({ reason, children }: { reason?: string; children: ReactElement }) => (
    <Tooltip describeChild title={reason ?? ''} placement='left'>
        <div>{children}</div>
    </Tooltip>
);

/** The mark on a disabled row saying that hovering it gives the reason. */
const Unmet = () => <InfoOutlined sx={{ fontSize: 16, flexShrink: 0 }} />;

/** A row at the height a 14px label needs, capitalised as the app bar spells desk names. */
const rowStyle = { minHeight: 32, textTransform: 'capitalize', '& .MuiListItemText-root': { my: 0 } };

/** An aspect as the menu lists it: the desks that share it, and whether it opens a group. */
interface AspectRow {
    aspect: string;
    /**
     * The row's text: for an aspect of one desk, that desk's name (`displayName ?? aspect`), which
     * a click selects; for several, the aspect.
     */
    label: string;
    desks: typeof correspondingDesks;
    startsGroup: boolean;
}

/**
 * The registry as the menu draws it: one row per aspect, in registry order, grouped by runs of
 * neighbouring entries sharing a `group`. The viewer's menu leaves out `editOnly` desks.
 */
const readAspectRows = (editable: boolean): AspectRow[] => {
    const desks = editable ? correspondingDesks : correspondingDesks.filter((desk) => !desk.editOnly);
    const byAspect = [...Map.groupBy(desks, (desk) => desk.aspect)];
    const groupAt = (index: number) => byAspect[index][1][0].group;

    return byAspect.map(([aspect, desks], index) => ({
        aspect,
        label: desks.length === 1 ? (desks[0].displayName ?? aspect) : aspect,
        desks,
        startsGroup: index > 0 && groupAt(index) !== groupAt(index - 1),
    }));
};

/** Read once per mode, as nothing edits `correspondingDesks`. */
const editorRows = readAspectRows(true);
const viewerRows = readAspectRows(false);

interface AspectSelectProps {
    selectedDesk: string;
    setSelectedDesk: (desk: string) => void;
    /** What the desks answer `unavailable` against. */
    documentFacts: DocumentFacts;
}

export const AspectSelect: React.FC<AspectSelectProps> = ({
    selectedDesk,
    setSelectedDesk,
    documentFacts,
}) => {
    const [toExpand, setToExpand] = useState<string>();

    /** A phone, where the card starts folded and folds again once a desk is picked. */
    // [knowledge] `useTheme` rather than a query on the theme: tests render this without a
    // `ThemeProvider`.
    const { breakpoints } = useTheme();
    const narrow = useMediaQuery(breakpoints.down('sm'), { noSsr: true });
    const [collapsed, setCollapsed] = useState(narrow);
    const aspectRows = useEditable() ? editorRows : viewerRows;

    const pick = (desk: string) => {
        setSelectedDesk(desk);
        if (narrow) setCollapsed(true);
    };

    return (
        <Card
            elevation={0}
            // Found by desks that measure how much of their width this card covers
            data-aspect-select
            sx={{
                // Against the positioned box `App` wraps the desk in.
                position: 'absolute',
                top: 0,
                right: 0,
                marginTop: '1rem',
                marginRight: '1rem',
                // Above the desks' own overlays (`zIndex` 1 and 5), below the bar.
                zIndex: (theme) => theme.zIndex.appBar - 1,
                // Opaque: a blurred plot behind the list would vary its contrast with the scroll.
                bgcolor: 'background.paper',
                border: 1,
                borderColor: 'divider',
                width: 'fit-content',
                minWidth: collapsed ? undefined : '180px',
                // The selected tint is barely distinct from hover, so a rule marks the selection.
                '& .Mui-selected': {
                    bgcolor: 'action.hover',
                    boxShadow: (theme) => `inset 3px 0 0 ${theme.palette.primary.main}`,
                },
            }}
        >
            {collapsed ? (
                <IconButton
                    onClick={() => setCollapsed(false)}
                    size="small"
                    aria-label="Show the aspect list"
                    sx={{ m: 0.5 }}
                >
                    <ChevronRight fontSize="small" />
                </IconButton>
            ) : (
                <>
                    <ListItemButton onClick={() => setCollapsed(true)} dense>
                        <Typography variant="subtitle2" sx={{ flexGrow: 1, fontWeight: 'bold' }}>
                            Aspects
                        </Typography>
                        <ExpandMore fontSize="small" sx={{ transform: 'rotate(90deg)' }} />
                    </ListItemButton>
                    <Divider />
                    <List dense disablePadding>
                        {aspectRows.map(({ aspect, label, desks, startsGroup }) => {
                            const reason = desks[0].unavailable?.(documentFacts);

                            return (
                                <React.Fragment key={aspect}>
                                    {startsGroup && <Divider sx={{ my: 0.5 }} />}
                                    {desks.length === 1 ? (
                                        <Row reason={reason}>
                                            <ListItemButton
                                                sx={rowStyle}
                                                selected={label === selectedDesk}
                                                disabled={reason !== undefined}
                                                onClick={
                                                    reason === undefined
                                                        ? () => {
                                                              pick(label);
                                                              setToExpand(undefined);
                                                          }
                                                        : undefined
                                                }
                                            >
                                                <ListItemText>{label}</ListItemText>
                                                {reason !== undefined && <Unmet />}
                                            </ListItemButton>
                                        </Row>
                                    ) : (
                                        <ListItemButton
                                            sx={rowStyle}
                                            selected={aspect === toExpand}
                                            onClick={() => {
                                                setToExpand(aspect === toExpand ? undefined : aspect);
                                            }}
                                        >
                                            <ListItemText>{aspect}</ListItemText>
                                            {aspect === toExpand ? (
                                                <ExpandLess fontSize="small" />
                                            ) : (
                                                <ExpandMore fontSize="small" />
                                            )}
                                        </ListItemButton>
                                    )}

                                    {desks.length > 1 && (
                                        <Collapse in={toExpand === aspect} timeout="auto" unmountOnExit>
                                            <List dense component='div' disablePadding sx={{ pl: 2 }}>
                                                {desks.map(({ displayName, unavailable }) => {
                                                    if (!displayName) return null;

                                                    const childReason = unavailable?.(documentFacts);

                                                    return (
                                                        <Row key={displayName} reason={childReason}>
                                                            <ListItemButton
                                                                sx={rowStyle}
                                                                selected={displayName === selectedDesk}
                                                                disabled={childReason !== undefined}
                                                                onClick={
                                                                    childReason === undefined
                                                                        ? () => pick(displayName)
                                                                        : undefined
                                                                }
                                                            >
                                                                <ListItemText>{displayName}</ListItemText>
                                                                {childReason !== undefined && <Unmet />}
                                                            </ListItemButton>
                                                        </Row>
                                                    );
                                                })}
                                            </List>
                                        </Collapse>
                                    )}
                                </React.Fragment>
                            );
                        })}
                    </List>
                </>
            )}
        </Card>
    );
};
