/**
 * The take drawn over the roll, in lanes against the roll's time: the roll's notes, the voice's
 * pitch, the body's tracks and turns, the tempo and the dynamics with their fitted curves, and rows
 * for the taps, spread chords, rubatos and gesture boundaries.
 */
import { clip, percentile } from '../../fitting/take/math';
import type { Seconds, Ticks } from '../../fitting/take/units';
import { timeOf } from '../../fitting/take/body';
import type { TakeResult } from '../../fitting/take/protocol';
import type { TakeTiming } from '../../fitting/take/reading';
import { timeAt, type Roll, type Section } from '../../fitting/take/roll';

export interface View {
    readonly roll: Roll;
    readonly section: Section;
    /** The stretch of the roll's time shown. */
    readonly from: Seconds;
    readonly to: Seconds;
    readonly timing: TakeTiming | null;
    readonly result: TakeResult | null;
    readonly playhead: Seconds | null;
}

// the prototype's palette, which the Desk's light theme sits well with; the shades and translucent
// lines are MUTED, LIPS and VOICE
const INK = '#16181d';
const MUTED = '#5b6270';
const RULE = '#e5e7eb';
const SOFT = '#f3f4f6';
const GROUND = '#ffffff';
const VOICE = '#a3232f';
const FOLDS = '#1f4e8c';
const LIPS = '#2f7d4f';
const BREATH_SHADE = 'rgba(91, 98, 112, 0.14)';
const LIPS_SHADE = 'rgba(47, 125, 79, 0.25)';
const PRESSURE_LINE = 'rgba(163, 35, 47, 0.3)';
const FINE_EFFORT_LINE = 'rgba(163, 35, 47, 0.55)';

const LANES = { head: 20, roll: 150, pitch: 90, body: 170, tempo: 110, dynamics: 110, row: 24 } as const;
const ROWS = ['taps', 'spreads', 'rubato', 'take'] as const;
const TOP = (() => {
    const roll = LANES.head;
    const pitch = roll + LANES.roll;
    const body = pitch + LANES.pitch;
    const tempo = body + LANES.body;
    const dynamics = tempo + LANES.tempo;
    const rows = dynamics + LANES.dynamics + 4;
    return { roll, pitch, body, tempo, dynamics, rows, bottom: rows + ROWS.length * LANES.row };
})();
export const VIEW_HEIGHT = TOP.bottom + 4;
/** The margins left and right of the time axis; the labels stand in the left one. */
const LEFT = 104;
const RIGHT = 12;
/** The effort range drawn in the body lane, dB. */
const EFFORT_RANGE = { top: 3, bottom: -30 } as const;
/** The roll's notes are drawn fully opaque from this velocity on. */
const FULL_VELOCITY = 60;
/** Lip openings under this are not drawn. */
const MIN_OPENING = 0.02;

/** The canvas and the scales every lane draws with. */
interface Plot {
    readonly c: CanvasRenderingContext2D;
    readonly width: number;
    readonly view: View;
    /** The x of a moment of the roll's time, and of a score date. */
    x(t: Seconds): number;
    xDate(date: Ticks): number;
    inView(t: Seconds): boolean;
    label(text: string, y: number, colour?: string): void;
    line(x0: number, y0: number, x1: number, y1: number, colour: string, width?: number): void;
    circle(
        x: number,
        y: number,
        radius: number,
        style: { fill?: string; stroke?: string; width?: number },
    ): void;
}

/** What a drawn take holds: its result, and how to place a frame of it in the roll's time. */
interface Drawn {
    readonly result: TakeResult;
    readonly timing: TakeTiming;
    readonly frameTime: (frame: number) => Seconds;
}

const rowY = (k: number): number => TOP.rows + k * LANES.row + LANES.row / 2;

function plotOf(c: CanvasRenderingContext2D, width: number, view: View): Plot {
    const x = (t: Seconds): number => LEFT + ((t - view.from) / (view.to - view.from)) * (width - LEFT - RIGHT);
    return {
        c,
        width,
        view,
        x,
        xDate: (date) => x(timeAt(view.roll, date)),
        inView: (t) => t >= view.from && t <= view.to,
        label(text, y, colour = MUTED) {
            c.fillStyle = colour;
            c.textAlign = 'left';
            c.fillText(text, 6, y);
        },
        line(x0, y0, x1, y1, colour, lineWidth = 1) {
            c.strokeStyle = colour;
            c.lineWidth = lineWidth;
            c.beginPath();
            c.moveTo(x0, y0);
            c.lineTo(x1, y1);
            c.stroke();
        },
        circle(cx, cy, radius, { fill, stroke, width: lineWidth = 1 }) {
            c.beginPath();
            c.arc(cx, cy, radius, 0, 2 * Math.PI);
            if (fill) {
                c.fillStyle = fill;
                c.fill();
            }
            if (stroke) {
                c.strokeStyle = stroke;
                c.lineWidth = lineWidth;
                c.stroke();
            }
        },
    };
}

/** The bars hummed set off from what is around them, the bar lines and numbers, the lanes' rules. */
function drawGrid(p: Plot): void {
    const { c, width, view } = p;
    c.fillStyle = SOFT;
    const sectionFrom = Math.max(LEFT, p.xDate(view.section.from));
    const sectionTo = Math.min(width - RIGHT, p.xDate(view.section.to));
    c.fillRect(LEFT, LANES.head, sectionFrom - LEFT, TOP.bottom - LANES.head);
    c.fillRect(sectionTo, LANES.head, width - RIGHT - sectionTo, TOP.bottom - LANES.head);
    for (const bar of view.roll.bars) {
        const t = timeAt(view.roll, bar.date);
        if (!p.inView(t) || bar.number === 0) continue;
        p.line(p.x(t), LANES.head, p.x(t), TOP.bottom, RULE);
        c.fillStyle = MUTED;
        c.textAlign = 'center';
        c.fillText(String(bar.number), p.x(t), LANES.head / 2);
    }
    for (const y of [TOP.pitch, TOP.body, TOP.tempo, TOP.dynamics, TOP.rows])
        p.line(LEFT, y, width - RIGHT, y, RULE);
}

/** The roll's notes, darker the louder. */
function drawRoll(p: Plot): void {
    const { c, width, view } = p;
    p.label('the roll', TOP.roll + 12, INK);
    const shown = view.roll.notes.filter((n) => n.end >= view.from && n.onset <= view.to);
    const pitches = shown.map((n) => n.pitch);
    const low = Math.min(...pitches, 127) - 1;
    const high = Math.max(...pitches, 0) + 1;
    c.fillStyle = INK;
    for (const n of shown) {
        const y = TOP.roll + LANES.roll - 6 - ((n.pitch - low) / Math.max(1, high - low)) * (LANES.roll - 12);
        c.globalAlpha = 0.25 + 0.75 * Math.min(1, n.velocity / FULL_VELOCITY);
        const x0 = Math.max(LEFT, p.x(n.onset));
        c.fillRect(x0, y - 1.5, Math.max(2, Math.min(width - RIGHT, p.x(n.end)) - x0), 3);
    }
    c.globalAlpha = 1;
}

/** The breaths across the voice's lanes, the pitch, and where each sung note begins. */
function drawPitch(p: Plot, { result, timing, frameTime }: Drawn): void {
    const { c } = p;
    const { tracks, voiced, movements } = result;
    c.fillStyle = BREATH_SHADE;
    for (const b of movements.breaths)
        c.fillRect(
            p.x(b.from + timing.start),
            TOP.pitch,
            p.x(b.to + timing.start) - p.x(b.from + timing.start),
            TOP.tempo - TOP.pitch,
        );

    p.label('pitch', TOP.pitch + 12, INK);
    const semitones = (hz: number): number => 12 * Math.log2(Math.max(hz, 1));
    let lowest = Infinity;
    let highest = -Infinity;
    for (let i = 0; i < tracks.count; i++)
        if (voiced[i]) {
            lowest = Math.min(lowest, semitones(tracks.f0[i]));
            highest = Math.max(highest, semitones(tracks.f0[i]));
        }
    const y = (s: number): number =>
        TOP.pitch + LANES.pitch - 8 - ((s - lowest) / Math.max(1, highest - lowest)) * (LANES.pitch - 16);
    c.fillStyle = VOICE;
    for (let i = 0; i < tracks.count; i++)
        if (voiced[i] && p.inView(frameTime(i)))
            c.fillRect(p.x(frameTime(i)), y(semitones(tracks.f0[i])) - 1, 1.5, 2);
    for (const note of movements.notes) {
        const x = p.x(note.from + timing.start);
        const at = y(note.semitones);
        p.line(x, at - 5, x, at + 5, note.onset === 'slide' ? MUTED : INK);
    }
}

/**
  * The body: the lips' opening, the folds' adduction, the lung pressure and the effort read from it,
  * the values the voice gives between the roll's notes, and the effort's turns.
  */
function drawBody(p: Plot, { result, timing, frameTime }: Drawn): void {
    const { c, view } = p;
    const { tracks, voiced, movements } = result;
    p.label('lungs', TOP.body + 12, VOICE);
    p.label('folds', TOP.body + 28, FOLDS);
    p.label('lips', TOP.body + 44, LIPS);
    const yDb = (db: number): number =>
        TOP.body +
        8 +
        clip((EFFORT_RANGE.top - db) / (EFFORT_RANGE.top - EFFORT_RANGE.bottom), 0, 1) * (LANES.body - 16);
    const yUnit = (v: number): number => TOP.body + LANES.body - 8 - v * (LANES.body - 16);
    const pushed = tracks.pressure.filter((pressure) => pressure > 0);
    const loud = pushed.length > 0 ? percentile(pushed, 0.9) : 1;
    /** A track as a line, broken where `value` gives null or the frame is out of view. */
    const curve = (value: (i: number) => number | null, colour: string, lineWidth: number): void => {
        c.strokeStyle = colour;
        c.lineWidth = lineWidth;
        c.beginPath();
        let pen = false;
        for (let i = 0; i < tracks.count; i++) {
            const v = value(i);
            if (v === null || !p.inView(frameTime(i))) {
                pen = false;
                continue;
            }
            if (pen) c.lineTo(p.x(frameTime(i)), v);
            else c.moveTo(p.x(frameTime(i)), v);
            pen = true;
        }
        c.stroke();
    };
    c.fillStyle = LIPS_SHADE;
    for (let i = 0; i < tracks.count; i++)
        if (voiced[i] && tracks.opening[i] > MIN_OPENING && p.inView(frameTime(i)))
            c.fillRect(p.x(frameTime(i)), yUnit(tracks.opening[i]), 1.5, yUnit(0) - yUnit(tracks.opening[i]));
    curve((i) => (voiced[i] ? yUnit(tracks.adduction[i]) : null), FOLDS, 1);
    curve(
        (i) => (voiced[i] && tracks.pressure[i] > 0 ? yDb(20 * Math.log10(tracks.pressure[i] / loud)) : null),
        PRESSURE_LINE,
        1,
    );
    curve((i) => (Number.isFinite(movements.fine[i]) ? yDb(movements.fine[i]) : null), FINE_EFFORT_LINE, 1.2);
    curve((i) => (Number.isFinite(movements.effort[i]) ? yDb(movements.effort[i]) : null), VOICE, 2.5);
    for (const v of result.reading.betweens) {
        const t = timeAt(view.roll, v.date);
        const frame = Math.round((t - timing.start + result.reading.lag) / timeOf(1));
        const db = frame >= 0 && frame < movements.fine.length ? movements.fine[frame] : NaN;
        if (!v.voiced || !Number.isFinite(db) || !p.inView(t)) continue;
        p.circle(p.x(t), yDb(db), 4, { fill: GROUND, stroke: INK, width: 1.5 });
    }
    c.fillStyle = INK;
    for (const turn of movements.turns) {
        const tx = p.x(turn.at + timing.start);
        const ty = yDb(turn.db);
        const up = turn.kind === 'peak' ? -1 : 1;
        c.beginPath();
        c.moveTo(tx, ty + up * 4);
        c.lineTo(tx - 5, ty + up * 12);
        c.lineTo(tx + 5, ty + up * 12);
        c.fill();
    }
}

/** A lane's vertical scale over `values`, padded, and its range labelled at the left. */
function scaleOf(p: Plot, top: number, height: number, values: readonly number[]): (v: number) => number {
    const finite = values.filter((v) => Number.isFinite(v));
    const lo = Math.min(...finite, Infinity);
    const hi = Math.max(...finite, -Infinity);
    const pad = Math.max(1, 0.12 * (hi - lo));
    const [a, b] = [lo - pad, hi + pad];
    const y = (v: number): number => top + height - 6 - clip((v - a) / (b - a), 0, 1) * (height - 12);
    p.c.fillStyle = MUTED;
    p.c.textAlign = 'right';
    p.c.fillText(String(Math.round(hi)), LEFT - 6, y(hi) + 14);
    p.c.fillText(String(Math.round(lo)), LEFT - 6, y(lo));
    return y;
}

/** A fitted curve, sampled in the roll's time. */
function drawFitted(
    p: Plot,
    points: readonly { time: Seconds; value: number }[],
    y: (v: number) => number,
): void {
    const { c } = p;
    c.strokeStyle = VOICE;
    c.lineWidth = 2.5;
    c.beginPath();
    points.forEach((point, i) => {
        if (i === 0) c.moveTo(p.x(point.time), y(point.value));
        else c.lineTo(p.x(point.time), y(point.value));
    });
    c.stroke();
}

/** The roll's tempo from beat to beat, the beats tapped where no note sounds, and the fitted tempos. */
function drawTempo(p: Plot, { result, timing }: Drawn): void {
    const { clock, fitted, silentOnsets } = result.reading;
    const steps = clock.slice(0, -1).flatMap((point, i) => {
        const next = clock[i + 1];
        const bpm =
            next.time > point.time
                ? ((next.date - point.date) / timing.pulse / (next.time - point.time)) * 60
                : NaN;
        return Number.isFinite(bpm) ? [{ from: point.time, to: next.time, bpm }] : [];
    });
    p.label('tempo (bpm)', TOP.tempo + 12, INK);
    const y = scaleOf(p, TOP.tempo, LANES.tempo, [
        ...steps.map((s) => s.bpm),
        ...fitted.tempo.flatMap((f) => f.points.map((point) => point.value)),
    ]);
    for (const s of steps) p.line(p.x(s.from), y(s.bpm), p.x(s.to), y(s.bpm), MUTED, 1.5);
    for (const o of silentOnsets)
        p.circle(p.x(o.onset), TOP.tempo + LANES.tempo - 8, 3.5, { stroke: INK, width: 1.5 });
    for (const f of fitted.tempo) drawFitted(p, f.points, y);
}

/** The chords' velocities, the values between them, the fitted curves, and each chord's accent. */
function drawDynamics(p: Plot, { result }: Drawn): void {
    const { roll, section } = p.view;
    const { accents, betweens, fitted } = result.reading;
    p.label('dynamics (velocity)', TOP.dynamics + 12, INK);
    const sounded = roll.chords.filter((ch) => ch.date >= section.from && ch.date < section.to);
    const y = scaleOf(p, TOP.dynamics, LANES.dynamics, [
        ...sounded.map((ch) => ch.velocity),
        ...betweens.map((v) => v.velocity),
    ]);
    for (const f of fitted.dynamics) drawFitted(p, f.points, y);
    for (const a of accents)
        for (const v of a.values) {
            const ch = sounded.find((chord) => chord.date === v.date);
            if (ch)
                p.line(p.x(ch.first), y(ch.velocity - v.value * a.scale), p.x(ch.first), y(ch.velocity), MUTED, 1);
        }
    for (const ch of sounded) p.circle(p.x(ch.first), y(ch.velocity), 2.5, { fill: MUTED });
    for (const v of betweens)
        p.circle(p.xDate(v.date), y(v.velocity), 4, { fill: GROUND, stroke: v.voiced ? INK : MUTED, width: 1.5 });
}

/** The rows: beats and taps, spread chords and their placed beats, rubatos, gesture boundaries. */
function drawRows(p: Plot, { result, timing }: Drawn): void {
    const { beats, boundaries, rubatos, spreads } = result.reading;
    for (const beat of beats) p.circle(p.x(beat.expected), rowY(0), 3, { stroke: MUTED });
    for (const tap of timing.taps) {
        const x = p.x(tap + timing.start);
        p.line(x, rowY(0) - 8, x, rowY(0) + 8, INK, 1.5);
    }
    for (const s of spreads) {
        p.line(p.x(s.first), rowY(1), p.x(s.last), rowY(1), MUTED, 4);
        const colour = s.placement === 'on-beat' ? FOLDS : s.placement === 'before-beat' ? VOICE : INK;
        p.line(p.x(s.beat), rowY(1) - 9, p.x(s.beat), rowY(1) + 9, colour, s.position === null ? 1 : 2.5);
    }
    // each rubato's beat, and where the middle of the beat comes to lie
    for (const rubato of rubatos) {
        const [x0, x1] = [p.xDate(rubato.date), p.xDate(rubato.date + rubato.length)];
        p.line(x0, rowY(2), x1, rowY(2), MUTED, 1);
        p.line(x0, rowY(2) - 4, x0, rowY(2) + 4, MUTED, 1);
        p.line(x1, rowY(2) - 4, x1, rowY(2) + 4, MUTED, 1);
        const middle = x0 + 0.5 ** rubato.intensity * (x1 - x0);
        p.line(middle, rowY(2) - 8, middle, rowY(2) + 8, rubato.intensity > 1 ? FOLDS : VOICE, 2.5);
    }
    for (const b of boundaries) {
        const colour =
            b.kind === 'breath' ? INK : b.kind === 'peak' ? VOICE : b.kind === 'trough' ? FOLDS : MUTED;
        p.line(p.xDate(b.date), rowY(3) - 9, p.xDate(b.date), rowY(3) + 9, colour, 2.5);
    }
}

export function draw(canvas: HTMLCanvasElement, view: View): void {
    const scale = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(VIEW_HEIGHT * scale)) {
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(VIEW_HEIGHT * scale);
    }
    const c = canvas.getContext('2d');
    if (!c) return;
    c.setTransform(scale, 0, 0, scale, 0, 0);
    c.clearRect(0, 0, width, VIEW_HEIGHT);
    c.font = '12px Helvetica, Arial, sans-serif';
    c.textBaseline = 'middle';
    const p = plotOf(c, width, view);
    drawGrid(p);
    drawRoll(p);
    const { result, timing } = view;
    if (result && timing) {
        const drawn: Drawn = { result, timing, frameTime: (frame) => timeOf(frame) + timing.start };
        drawPitch(p, drawn);
        drawBody(p, drawn);
        drawTempo(p, drawn);
        drawDynamics(p, drawn);
        drawRows(p, drawn);
    }
    ROWS.forEach((name, k) => {
        p.label(name, rowY(k), INK);
    });
    if (view.playhead !== null && p.inView(view.playhead))
        p.line(p.x(view.playhead), LANES.head, p.x(view.playhead), TOP.bottom, VOICE, 1.5);
}
