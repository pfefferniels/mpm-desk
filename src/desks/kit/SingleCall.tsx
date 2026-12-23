import type { ReactNode } from 'react';
import { DeleteOutline } from '@mui/icons-material';
import { ToolbarButton } from '../../components/toolbar/ToolbarButton';
import { useCallSelection } from '../../hooks/CallSelection';
import type { Call } from '../../model/Work';

interface SingleCallProps {
    /** The call, where the chain holds it (`useOwnCall`). */
    held: Call | undefined;
    /** Insert's label, and what its hint says once the call is held. */
    insert: { label: string; held: string };
    /** Remove's label, and what its hint says while no call is held. */
    remove: { label: string; absent: string };
    onInsert: () => void;
    /** Why Insert is dead though no call is held; absent where it never is. */
    unavailable?: string;
    primary?: boolean;
    icon?: ReactNode;
}

/**
 * Insert and Remove for a call a desk holds at most one of: Insert is dead while the call is
 * held, Remove while it is not.
 */
export const SingleCall = ({ held, insert, remove, onInsert, unavailable, primary, icon }: SingleCallProps) => {
    const { removeCall } = useCallSelection();
    return (
        <>
            <ToolbarButton
                primary={primary}
                icon={icon}
                label={insert.label}
                tooltip={held ? insert.held : (unavailable ?? '')}
                disabled={held !== undefined || unavailable !== undefined}
                onClick={onInsert}
            >
                {insert.label}
            </ToolbarButton>
            <ToolbarButton
                icon={<DeleteOutline />}
                label={remove.label}
                tooltip={held ? '' : remove.absent}
                disabled={!held}
                onClick={() => {
                    if (held) removeCall(held.id);
                }}
            >
                {remove.label}
            </ToolbarButton>
        </>
    );
};
