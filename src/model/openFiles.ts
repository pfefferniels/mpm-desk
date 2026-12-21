/**
 * What a set of picked files opens as: one project zip, or a score with the work JSON made
 * against it and any recordings of it.
 */

type Kind = 'zip' | 'mei' | 'work' | 'midi';

/** A file's kind by suffix, ignoring case, matching the pickers' filters. */
const kindOf = (name: string): Kind | undefined => {
    const lower = name.toLowerCase();
    if (lower.endsWith('.zip')) return 'zip';
    if (lower.endsWith('.mei') || lower.endsWith('.xml')) return 'mei';
    if (lower.endsWith('.json')) return 'work';
    if (lower.endsWith('.mid') || lower.endsWith('.midi')) return 'midi';
    return undefined;
};

/** The kinds a set holds at most one of, by the name a refusal uses. */
const SINGLE = { zip: 'project', mei: 'score', work: 'work JSON' } as const;

interface OpenPlan<F> {
    /** A whole project, which is opened alone. */
    zip?: F;
    mei?: F;
    work?: F;
    recordings: F[];
}

/**
 * Sorts the picked files into what each opens as, or says why they cannot open together; reads
 * none of them. `scoreOpen` says whether a score is open already: a work JSON or recording picked
 * without a score is fitted to, or aligned with, that one.
 */
export function planOpen<F extends { name: string }>(
    files: readonly F[],
    scoreOpen: boolean,
): OpenPlan<F> | { problem: string } {
    const unknown = files.filter((file) => kindOf(file.name) === undefined);
    if (unknown.length > 0)
        return {
            problem: `Cannot open ${unknown.map((file) => file.name).join(', ')}. Open a .zip, .mei, .xml, .json or .mid file.`,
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
