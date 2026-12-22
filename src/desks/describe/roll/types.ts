/**
 * What the roll is handed and hands back. Score positions are in ticks (`date`, `duration`,
 * `from`, `to`), sounds in ms of the recording (`ms`, `msEnd`); only `beats` converts between them.
 */

/** One sounding of a note: when it began, when it ended, how hard it was struck. */
export interface Sounded {
    ms: number;
    msEnd: number;
    velocity: number;
}

export interface RollNote {
    id: string;
    part: number;
    /** MIDI pitch, and the score's spelling where given: letter and alteration in semitones. */
    pitch: number;
    letter?: string;
    alter?: number;
    /** Ticks. */
    date: number;
    duration: number;
    /** The base text, the readings chosen and corrected, on the recording's clock: the shadow. */
    played: Sounded;
    /** What the MPM so far renders, on the recording's clock: the note. */
    rendered: Sounded;
}

/** A grace note as it was recorded, and as the score spells it; the score gives it no date. */
export interface RollGrace {
    id: string;
    pitch: number;
    letter?: string;
    alter?: number;
    ms: number;
}

export type PedalKind = 'sustain' | 'soft';

export interface RollPedals {
    played: readonly { kind: PedalKind; ms: number; msEnd: number }[];
    /** The moves the MPM's rendering makes; `value` is 0–127 and holds until the next move. */
    rendered: readonly { kind: PedalKind; ms: number; value: number }[];
}

/** What a remark is about. `from` and `to` are ticks, `to` exclusive. */
export interface About {
    kind: 'piece' | 'span' | 'notes' | 'box' | 'arrow';
    from: number;
    to: number;
    /** A set's or a box's notes; an arrow's two, the earlier first. */
    notes: string[];
}

/** Where whole-piece words are written: a date in ticks, and a staff position (middle C is 28). */
export interface WrittenAt {
    date: number;
    step: number;
}

export type RemarkState = 'done' | 'pending' | 'question' | 'trouble' | 'muted';

export interface RollRemark {
    id: string;
    text: string;
    about: About;
    state: RemarkState;
    /** Where a whole-piece remark was written; one without a place is written at the start. */
    at?: WrittenAt | null;
}

export interface RollView {
    loudnessGain: number;
}
