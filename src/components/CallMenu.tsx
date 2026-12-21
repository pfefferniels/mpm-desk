import {
    createContext,
    useCallback,
    useContext,
    useMemo,
    useState,
    type MouseEvent,
    type ReactNode,
} from 'react';
import { ListItemText, Menu, MenuItem, Typography } from '@mui/material';
import { useCallSelection } from '../hooks/CallSelection';
import { useEditable } from '../hooks/Editing';
import { callAddress } from '../model/callAddress';

/** An entry a desk adds to a call's menu, above the ones every call has. */
export interface CallMenuItem {
    label: string;
    onClick: () => void;
}

type Opener = (event: MouseEvent) => void;

interface CallMenuValue {
    /** The menu of the call answerable for a drawn MPM element, as `onContextMenu`. */
    forElement: (elementId: string | undefined, extra?: readonly CallMenuItem[]) => Opener;
    /** The menu of a call, as `onContextMenu`. */
    forCall: (callId: string | undefined, extra?: readonly CallMenuItem[]) => Opener;
}

/** Outside a provider: no menu, so the browser's own opens. */
const NONE: CallMenuValue = { forElement: () => () => undefined, forCall: () => () => undefined };

const CallMenuContext = createContext<CallMenuValue>(NONE);

export const useCallMenu = (): CallMenuValue => useContext(CallMenuContext);

interface CallMenuProviderProps {
    children: ReactNode;
    /** Open the markup desk at a call, or undefined where it is already open or not offered. */
    showInMarkup?: (id: string) => void;
}

interface Opened {
    call: string;
    x: number;
    y: number;
    extra: readonly CallMenuItem[];
}

/**
 * A call's context menu wherever a desk draws one. A right-click selects the call and opens the
 * menu at the pointer: the desk's own entries, then Delete in the editor, Show in markup, and Copy
 * link in the viewer. Where no call answers, the browser's own menu opens.
 */
export const CallMenuProvider = ({ children, showInMarkup }: CallMenuProviderProps) => {
    const editable = useEditable();
    const { calls, callForElement, setActiveCallIds, removeCall } = useCallSelection();
    const [opened, setOpened] = useState<Opened | null>(null);

    const forCall = useCallback(
        (callId: string | undefined, extra: readonly CallMenuItem[] = []): Opener =>
            (event) => {
                if (callId === undefined) return;
                event.preventDefault();
                event.stopPropagation();
                setActiveCallIds(new Set([callId]));
                setOpened({ call: callId, x: event.clientX, y: event.clientY, extra });
            },
        [setActiveCallIds],
    );

    const forElement = useCallback(
        (elementId: string | undefined, extra?: readonly CallMenuItem[]): Opener =>
            (event) => {
                forCall(elementId === undefined ? undefined : callForElement(elementId), extra)(event);
            },
        [forCall, callForElement],
    );

    const value = useMemo(() => ({ forElement, forCall }), [forElement, forCall]);

    const close = () => setOpened(null);
    const act = (action: () => void) => () => {
        close();
        action();
    };

    const items: { label: string; shortcut?: string; onClick: () => void }[] = opened
        ? [
              ...opened.extra,
              ...(editable ? [{ label: 'Delete', shortcut: '⌫', onClick: () => removeCall(opened.call) }] : []),
              ...(showInMarkup ? [{ label: 'Show in markup', onClick: () => showInMarkup(opened.call) }] : []),
              ...(!editable
                  ? [
                        {
                            label: 'Copy link',
                            onClick: () => {
                                const address = callAddress(
                                    opened.call,
                                    calls.map((call) => call.id),
                                );
                                const { origin, pathname } = window.location;
                                void navigator.clipboard?.writeText(`${origin}${pathname}#${address}`);
                            },
                        },
                    ]
                  : []),
          ]
        : [];

    return (
        <CallMenuContext.Provider value={value}>
            {children}
            <Menu
                data-call-menu
                open={opened !== null && items.length > 0}
                onClose={close}
                anchorReference='anchorPosition'
                anchorPosition={opened ? { top: opened.y, left: opened.x } : undefined}
                onContextMenu={(event) => {
                    event.preventDefault();
                    close();
                }}
                slotProps={{ paper: { sx: { minWidth: 180 } } }}
            >
                {items.map(({ label, shortcut, onClick }) => (
                    <MenuItem key={label} dense onClick={act(onClick)}>
                        <ListItemText>{label}</ListItemText>
                        {shortcut && (
                            <Typography variant='body2' color='text.secondary' sx={{ ml: 2 }}>
                                {shortcut}
                            </Typography>
                        )}
                    </MenuItem>
                ))}
            </Menu>
        </CallMenuContext.Provider>
    );
};
