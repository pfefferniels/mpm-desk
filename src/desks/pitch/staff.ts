/*
 * Spelling and staff positions: where a spelled pitch sits on one continuous system of diatonic
 * steps, both hands on it alike and no lines drawn, as welte225.org's roll lays the piece out; and
 * the key signature its accidentals are drawn against.
 */

const LETTERS = ['c', 'd', 'e', 'f', 'g', 'a', 'b'];
const NATURAL = [0, 2, 4, 5, 7, 9, 11];

/** A pitch as it is written: its letter, its alteration in semitones, and the MIDI number. */
export interface Spelled {
    letter: string;
    alter: number;
    pitch: number;
}

/** A key signature: letter to alteration, for the altered letters only. */
export type Signature = ReadonlyMap<string, number>;

/** The order in which a key signature takes its flats, and its sharps. */
const FLATS = ['b', 'e', 'a', 'd', 'g', 'c', 'f'];
const SHARPS = ['f', 'c', 'g', 'd', 'a', 'e', 'b'];

/** The key signature of `count` sharps, or of as many flats where it is negative. */
const keySignature = (count: number): Map<string, number> =>
    new Map(count < 0 ? FLATS.slice(0, -count).map((letter) => [letter, -1]) : SHARPS.slice(0, count).map((letter) => [letter, 1]));

/**
 * Staff position of a spelled pitch, in diatonic steps: middle C is 28, and every line of the
 * grand staff, ledger lines included, is an even number (the bass staff's 18 to 26, the
 * treble's 30 to 38).
 *
 * @param spelled `pitch` is the MIDI number
 */
export const stepOf = ({ letter, alter, pitch }: Spelled): number =>
    (Math.floor((pitch - alter) / 12) - 1) * 7 + LETTERS.indexOf(letter);

/** Whether a letter and an alteration write a pitch: a spelling that sounds another key is none. */
export const writes = ({ letter, alter, pitch }: Spelled): boolean => {
    const natural = NATURAL[LETTERS.indexOf(letter)];
    return natural !== undefined && Number.isInteger(alter) && (((natural + alter - pitch) % 12) + 12) % 12 === 0;
};

/**
 * The key signature, read off the notes: of the signatures from seven flats to seven sharps, the
 * one that leaves the fewest notes to be written with an accidental, and of two that leave as
 * many, the one with fewer of its own.
 *
 * Always a signature a score could have. Read letter by letter, a minor key's raised seventh
 * would be one, a G sharp on its own: no G sharp would then be marked, and the one sharp the
 * signature has would be read as F's.
 *
 * @returns letter to alteration, for the altered letters only
 */
export const signatureOf = (spelled: readonly Pick<Spelled, 'letter' | 'alter'>[]): Map<string, number> => {
    let best = keySignature(0);
    let fewest = Infinity;
    for (const count of [0, -1, 1, -2, 2, -3, 3, -4, 4, -5, 5, -6, 6, -7, 7]) {
        const signature = keySignature(count);
        const marked = spelled.filter((note) => note.alter !== (signature.get(note.letter) ?? 0)).length;
        if (marked < fewest) {
            best = signature;
            fewest = marked;
        }
    }
    return best;
};

/** A spelling for a pitch that has none: a black key as a flat in a flat key, a sharp in a sharp one. */
export const spell = (pitch: number, signature: Signature): Spelled => {
    const sharps = [...signature.values()].some((alter) => alter > 0);
    const pitchClass = ((pitch % 12) + 12) % 12;
    const natural = NATURAL.indexOf(pitchClass);
    if (natural !== -1) return { letter: LETTERS[natural], alter: 0, pitch };
    const alter = sharps ? 1 : -1;
    return { letter: LETTERS[NATURAL.indexOf(pitchClass - alter)], alter, pitch };
};

/** The accidental a note is drawn with: its alteration where that departs from the key signature, else none. */
export const accidentalOf = ({ letter, alter }: Pick<Spelled, 'letter' | 'alter'>, signature: Signature): number | null =>
    alter !== (signature.get(letter) ?? 0) ? alter : null;
