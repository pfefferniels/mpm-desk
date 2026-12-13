/** What the worker made of a take, as the lines the desk prints under the drawing. */
import type { TakeResult } from '../../fitting/take/protocol';
import type { Between, Gesture, Placement, Reading } from '../../fitting/take/reading';
import type { Seconds } from '../../fitting/take/units';

const ms = (t: Seconds): string => `${String(Math.round(t * 1000))} ms`;

function tapsLine(r: Reading): string {
    const tapped = `Taps: ${String(r.beats.filter((b) => b.tap !== null).length)} of ${String(r.beats.length)} beats`;
    switch (r.tapLeadFrom) {
        case 'take':
            return `${tapped}, lead ${ms(r.tapLead)}, scatter ${ms(r.tapScatter)}`;
        case 'earlier':
            return `${tapped}, lead ${ms(r.tapLead)} (an earlier take's)`;
        case 'none':
            return `${tapped}, lead unknown`;
    }
}

function betweenLine(v: Between): string {
    const off = v.velocity - v.line;
    const said = !v.voiced
        ? 'silent, on the line'
        : Math.abs(off) < 0.5
          ? 'on the line'
          : `${Math.abs(off).toFixed(1)} ${off > 0 ? 'above' : 'below'} the line`;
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
        (values ? `, ${String(values)} between the notes` : '')
    );
}

/** What the worker made of a take, as text. */
export function report(result: TakeResult): string {
    const { movements: m, reading: r } = result;
    const last = result.misfits.at(-1);
    const placed = (placement: Placement): number => r.spreads.filter((s) => s.placement === placement).length;
    const count = (n: number): string => String(n);
    return [
        `Copy off by ${last ? last.level.toFixed(1) : '?'} dB (median)`,
        `${count(m.phrases.length)} phrases, ${count(m.breaths.length)} breaths, ${count(m.notes.length)} notes, ` +
            `${count(m.turns.length)} turns, ${count(m.openings.length)} openings of the lips`,
        `Voice ${ms(r.lag)} behind the roll`,
        tapsLine(r),
        `Beats tapped where no note sounds: ${count(r.silentOnsets.length)}` +
            (r.silentOnsets.length
                ? ` (${r.silentOnsets.map((o) => `${String(o.date)} at ${o.onset.toFixed(2)} s`).join(', ')})`
                : ''),
        `Dynamics between the notes: ${count(r.betweens.length)}, ${count(r.betweens.filter((v) => v.voiced).length)} voiced ` +
            `(1 dB = ${r.velocity.scale.toFixed(2)} velocity)`,
        ...r.betweens.map(betweenLine),
        `Rubatos: ${count(r.rubatos.length)}` +
            (r.rubatos.length ? ` (${r.rubatos.map((x) => `${String(x.date)}: ${x.intensity.toFixed(2)}`).join(', ')})` : ''),
        `Accents: ${count(r.accents.length)} movements` +
            (r.accents.length ? `, up to ${Math.max(...r.accents.map((a) => a.scale)).toFixed(1)} velocity` : ''),
        `Spread chords: ${count(placed('before-beat'))} tapped on the last note, ${count(placed('on-beat'))} on the first, ` +
            `${count(placed('estimate'))} estimated`,
        `Effort against dynamics: r = ${r.velocity.r.toFixed(2)}`,
        '',
        `${count(r.gestures.length)} movements:`,
        ...r.gestures.map((g) => gestureLine(r, g)),
    ].join('\n');
}
