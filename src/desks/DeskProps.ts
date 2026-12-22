import type { Alignment } from '../fitting/alignment';
import type { Mpm } from '../fitting/instructions/index';
import type { Residual } from '../fitting/residual';
import type { Scope } from '../fitting/instructions/index';
import type { Call } from '../model/Work';
import type { TempoSecondaryData } from './tempo/secondary';

export interface SecondaryData {
    tempo?: TempoSecondaryData;
}

// [knowledge] Only what the fit produced belongs here; a desk reaches the document, the selection
// and the toolbar through contexts. No `setMSM`/`setMPM`: the next fit overwrites both, so a desk
// edits by adding a call.
/** What every desk is handed: what the fit produced. */
export interface ViewProps {
    /** The score with the recording laid on it, as the chain left it. */
    msm: Alignment;

    /** The performance as the chain has written it so far. */
    mpm: Mpm;

    /**
     * The performance as it stood just before this desk's own call ran, for a desk with
     * `plotsInput`; null where the chain holds no such call yet, and absent for other desks.
     */
    found?: Mpm | null;

    /**
     * The recording as the choice between its readings left it, before any correction; absent
     * where nothing has been fitted.
     */
    chosen?: Alignment | null;

    /**
     * The recording as the corrections left it, before any fitter wrote back into it; absent
     * where nothing has been fitted.
     */
    corrected?: Alignment | null;

    /**
     * What the MPM does not yet explain, with this desk's own dimension held out; derived once
     * per fit and shared.
     *
     * Null while the readings still stand side by side; the desks that read one stay closed until
     * a base text is chosen (`needsChoice`).
     */
    residual: Residual | null;

    /** The finished performance as XML, for the drawings that sample the document directly. */
    performanceXml: string;

    /** Desk state that is editorial input and not derivable from the chain. */
    secondary: SecondaryData;
    setSecondary: React.Dispatch<React.SetStateAction<SecondaryData>>;
}

export type { Scope };

/** What a desk that makes calls is handed: the fit, the part it works on, and a way to add a call. */
export interface DeskProps extends ViewProps {
    /** The part the picker names, which the desk's calls apply to. */
    part: Scope;

    /**
     * Adds `call` to the document, in place of the calls `replacing` names, as one edit; the
     * editor selects it.
     */
    addCall: (call: Call, replacing?: readonly string[]) => void;
}
