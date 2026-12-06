/**
 * What a set of picked files opens as.
 *
 * A project travels as one zip, but the files it holds are worth opening on their own: the score
 * and the chain as a checkout of welte225.org keeps them, or as they were unpacked to be looked
 * at. So they can be picked together instead — a score, the work JSON made against it, and any
 * recordings of it.
 *
 * Planned before anything is read, so that a set that cannot open together is refused whole
 * rather than half opened: a work JSON with no score to run against leaves the start screen
 * standing with nothing to say it was read.
 */

type Kind = 'zip' | 'mei' | 'work' | 'midi';

/** By suffix, as the pickers filter; case aside, since `.MID` is how many instruments write it. */
const kindOf = (name: string): Kind | undefined => {
    const lower = name.toLowerCase();
    if (lower.endsWith('.zip')) return 'zip';
    if (lower.endsWith('.mei') || lower.endsWith('.xml')) return 'mei';
    if (lower.endsWith('.json')) return 'work';
    if (lower.endsWith('.mid') || lower.endsWith('.midi')) return 'midi';
    return undefined;
};

/** What there is one of at most, and what a second one is called when refused. */
const SINGLE = { zip: 'project', mei: 'score', work: 'work JSON' } as const;

interface OpenPlan<F> {
    /** A whole project, which is opened alone. */
    zip?: F;
    mei?: F;
    work?: F;
    recordings: F[];
}

/**
 * Sort the picked files into what each opens as, or say why they cannot be opened together.
 *
 * `scoreOpen` is whether a score is in hand already: a work JSON or a recording picked without
 * one is fitted to, or aligned with, that one.
 */
export function planOpen<F extends { name: string }>(
    files: readonly F[],
    scoreOpen: boolean,
): OpenPlan<F> | { problem: string } {
    const unknown = files.filter((file) => kindOf(file.name) === undefined);
    if (unknown.length > 0)
        return {
            problem: `Cannot open ${unknown.map((file) => file.name).join(', ')} — expected a .zip, .mei, .xml, .json or .mid.`,
        };

    const of = (kind: Kind) => files.filter((file) => kindOf(file.name) === kind);
    for (const kind of ['zip', 'mei', 'work'] as const)
        if (of(kind).length > 1) return { problem: `Open one ${SINGLE[kind]} at a time.` };

    const [zip] = of('zip');
    if (zip && files.length > 1)
        return { problem: `${zip.name} is a whole project: open it on its own.` };
    if (zip) return { zip, recordings: [] };

    const [mei] = of('mei');
    const [work] = of('work');
    const recordings = of('midi');
    if (!mei && !scoreOpen) {
        const [first] = [...(work ? [work] : []), ...recordings];
        if (first)
            return { problem: `${first.name} needs its score: pick the .mei along with it.` };
    }
    return { mei, work, recordings };
}
