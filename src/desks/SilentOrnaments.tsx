import { useMemo } from 'react';
import { silentOrnaments, type Mpm, type Scope } from '../fitting/instructions/index';
import { ToolStatus } from '../components/toolbar/ToolStatus';

// [knowledge] Toolbar controls stay mounted, disabled or empty, rather than hidden: one that
// appears or vanishes shifts the rest of its row.
/**
 * How many ornaments in `scope` the renderer will pass over (`silentOrnaments`), as a status on
 * the toolbar; empty when there are none.
 */
export const SilentOrnaments = ({ mpm, scope }: { mpm: Mpm; scope?: Scope }) => {
    // [knowledge] Memoised: the desks around it repaint on every frame of a zoom drag.
    const silent = useMemo(() => silentOrnaments(mpm, scope).length, [mpm, scope]);

    return (
        <ToolStatus width={104} tone={silent ? 'warning' : 'default'}>
            {silent ? `${silent} unstylized` : ''}
        </ToolStatus>
    );
};
