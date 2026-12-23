import type { DatedTimeSignature } from '../fitting/timeSignature';

/** What a score that states no signature is counted in, and what espressivo renders it under. */
const COMMON_TIME_DENOMINATOR = 4;

/** The entries of the score's first `<timeSignatureMap>` that states any signature, in order. */
// [knowledge] Return the whole map, not its first entry: a score with an anacrusis states the
// upbeat bar first.
export const readTimeSignatures = (msm: Document): DatedTimeSignature[] => {
    const map = [...msm.querySelectorAll('timeSignatureMap')]
        .find(candidate => candidate.querySelector('timeSignature'));

    return [...(map?.querySelectorAll('timeSignature') ?? [])].map(element => ({
        date: Number(element.getAttribute('date') || 0),
        numerator: Number(element.getAttribute('numerator') || 4),
        denominator: Number(element.getAttribute('denominator') || COMMON_TIME_DENOMINATOR),
    }));
};

/** Note `xml:id` ⇒ symbolic date, read from the score MSM. */
export const readNoteDates = (msmXml: string): Map<string, number> => {
    const doc = new DOMParser().parseFromString(msmXml, 'application/xml');
    const dates = new Map<string, number>();
    for (const note of doc.querySelectorAll('note')) {
        const id = note.getAttribute('xml:id');
        const date = note.getAttribute('date');
        if (id && date !== null) dates.set(id, Number(date));
    }
    return dates;
};
