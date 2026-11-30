/** What the worker made of a take, as the lines the desk prints under the drawing. */
import type { TakeResult } from '../../fitting/take/protocol';
import type { Between, Gesture, Placement, Reading } from '../../fitting/take/reading';
import type { Seconds } from '../../fitting/take/units';

const ms = (t: Seconds): string => `${String(Math.round(t * 1000))} ms`;

function tapsLine(r: Reading): string {
    const tapped = `${String(r.beats.filter((b) => b.tap !== null).length)} of ${String(r.beats.length)} beats tapped`;
    switch (r.tapLeadFrom) {
        case 'take':
            return `${tapped}, ${ms(r.tapLead)} against the chords struck at once, scattered by ${ms(r.tapScatter)}.`;
        case 'earlier':
            return `${tapped}; too few on chords struck at once here, so the lead of an earlier take is used (${ms(r.tapLead)}).`;
        case 'none':
            return `${tapped}; too few on chords struck at once to say how early or late you tap: the spreads are placed by the taps as they are.`;
    }
}

function betweenLine(v: Between): string {
    const off = v.velocity - v.line;
    const said = !v.voiced
        ? 'the voice is silent: a straight line between the chords'
        : Math.abs(off) < 0.5
          ? 'as a straight line between the chords'
          : `${Math.abs(off).toFixed(1)} ${off > 0 ? 'above' : 'below'} a straight line between the chords`;
    return `  ${String(v.date).padStart(6)}  velocity ${String(v.velocity).padStart(3)}  ${said}`;
}

function gestureLine(r: Reading, g: Gesture): string {
    const dynamics = r.calls.find((c) => c.name === 'InsertDynamics' && c.range.from === g.from);
    const guides = dynamics?.options['guides'];
    const values = guides instanceof Map ? guides.size : 0;
    const tempo = r.calls.find((c) => c.name === 'InsertTempo' && c.range.from === g.from)?.options;
    const bpm = (v: unknown): string => (typeof v === 'number' ? v.toFixed(1) : '?');
    const pace = tempo
        ? tempo['transitionTo'] === undefined
            ? `${bpm(tempo['bpm'])} bpm`
            : `${bpm(tempo['bpm'])} → ${bpm(tempo['transitionTo'])} bpm`
        : 'no tempo (too few notes)';
    return (
        `  ${String(g.from).padStart(6)}–${String(g.to).padEnd(6)} ${g.kind.padEnd(6)} ${pace}` +
        (values ? `, ${String(values)} ${values === 1 ? 'value' : 'values'} between the notes` : '')
    );
}

/** What the worker made of a take, as text. */
export function report(result: TakeResult): string {
    const { movements: m, reading: r } = result;
    const last = result.misfits.at(-1);
    const placed = (placement: Placement): number => r.spreads.filter((s) => s.placement === placement).length;
    const count = (n: number): string => String(n);
    return [
        `The model's copy lies ${last ? last.level.toFixed(1) : '?'} dB (median) from the take in level.`,
        `The body: ${count(m.phrases.length)} phrases, ${count(m.breaths.length)} breaths between them, ` +
            `${count(m.notes.length)} notes, ${count(m.turns.length)} turns of the effort, ` +
            `the lips parted ${count(m.openings.length)} times.`,
        `Against the roll the voice's notes lie ${ms(r.lag)} behind.`,
        tapsLine(r),
        `Between the notes, in time: ${count(r.silentOnsets.length)} beats tapped where no note sounds` +
            (r.silentOnsets.length
                ? ` (${r.silentOnsets.map((o) => `${String(o.date)} at ${o.onset.toFixed(2)} s`).join(', ')}).`
                : '.'),
        `Between the notes, in dynamics: ${count(r.betweens.length)} values, ` +
            `${count(r.betweens.filter((v) => v.voiced).length)} of them the voice's ` +
            `(a dB of its effort counted as ${r.velocity.scale.toFixed(2)} velocity steps):`,
        ...r.betweens.map(betweenLine),
        `Within the beats, against the tempo: ${count(r.rubatos.length)} rubatos` +
            (r.rubatos.length
                ? ` (${r.rubatos.map((x) => `${String(x.date)}: ${x.intensity.toFixed(2)}`).join(', ')}; under 1 later than written, over 1 sooner).`
                : '.'),
        `At the chords, against the dynamics: accents in ${count(r.accents.length)} movements` +
            (r.accents.length ? `, up to ${Math.max(...r.accents.map((a) => a.scale)).toFixed(1)} velocity steps.` : '.'),
        `Spread chords: ${count(placed('before-beat'))} tapped on the last note, ${count(placed('on-beat'))} on the first, ` +
            `${count(placed('estimate'))} between or not tapped.`,
        `The voice's effort and the roll's dynamics at the chords go together by r = ${r.velocity.r.toFixed(2)}.`,
        '',
        `${count(r.gestures.length)} movements, each a tempo and a dynamics call:`,
        ...r.gestures.map((g) => gestureLine(r, g)),
    ].join('\n');
}
