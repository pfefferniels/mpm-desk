import { useState } from 'react';
import type { OptionsOf } from '../../fitting/calls';
import { useEditable } from '../../hooks/Editing';
import { useOwnCall } from '../kit/calls';

/** The transformers that cluster the document's instructions into shared definitions. */
type Stylizer = 'StylizeArticulation' | 'StylizeOrnamentation';

/**
 * The chain's call of `name`, and the tolerances a style desk clusters at: that call's where the
 * chain holds one, else the drafts the sliders `adjust` in the editor, else `defaults`, where the
 * drafts also start.
 */
// [knowledge] Found by name alone: a style call has no `scope`, as one covers the whole document.
export const useTolerances = <N extends Stylizer>(name: N, defaults: OptionsOf<N> & object) => {
    const editable = useEditable();
    const held = useOwnCall(name);
    const [draft, setDraft] = useState(defaults);
    const tolerances: OptionsOf<N> = held ? { ...defaults, ...held.options } : editable ? draft : defaults;
    const adjust = (key: keyof OptionsOf<N>, value: number) => setDraft((draft) => ({ ...draft, [key]: value }));
    return { held, tolerances, adjust };
};
