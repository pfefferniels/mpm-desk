import { describe, expect, test } from 'vitest';
import { createMpm, exportMPM } from '../../../src/fitting/instructions/index';
import { buildChain } from '../../../src/fitting/chain';
import { validate } from '../../../src/fitting/transformers/Order';
import { Describe, type DescribeOptions } from '../../../src/fitting/transformers/index';
import { evidenceOf, runCall } from '../../../src/fitting/transformers/Transformer';
import { call, isCallOf } from '../../../src/fitting/calls';
import { Alignment, type AlignedNote } from '../../../src/fitting/alignment';
import { runFit } from '../../../src/fitting/fit';
import { parseWorkFile, serializeWorkFile, type Call } from '../../../src/model/Work';
import { EMPTY_WORK } from '../../../src/model/workReducer';

const note = (id: string, date: number): AlignedNote =>
  ({ 'xml:id': id, part: 1, date, duration: 720, 'midi.pitch': 60, 'milliseconds.date': date, 'milliseconds.date.end': date + 500, velocity: 40 }) as AlignedNote;

const score = () => new Alignment([note('a', 0), note('b', 720), note('c', 1440), note('d', 2160)], []);

const remark = (about: DescribeOptions['about']): DescribeOptions => ({
  text: 'pressing forward',
  about,
  model: 'claude-opus-5-5',
  date: '2026-11-27T12:00:00.000Z',
  steps: [{ name: 'FitTempo', options: { from: 0, to: 1440, shape: 'transition' } }],
  calls: ['r1.0.0'],
});

describe('Describe', () => {
  test('writes nothing', () => {
    const mpm = createMpm();
    const before = exportMPM(mpm);
    const step = call('Describe', remark({ kind: 'span', from: 0, to: 1440, notes: [] }));
    const created = runCall(Describe, step, score(), mpm);

    expect(exportMPM(mpm)).toBe(before);
    expect(created).toEqual([]);
  });

  test('is about the passage it was said of, its end excluded', () => {
    const span = remark({ kind: 'span', from: 0, to: 1440, notes: [] });
    expect(Describe.range(span, score())).toEqual({ from: 0, to: 1440 });
    expect(evidenceOf(Describe, span, score())).toEqual(['a', 'b']);

    // An arrow names its two ends and is about everything between them.
    const arrow = remark({ kind: 'arrow', from: 720, to: 2160, notes: ['b', 'c'] });
    expect(evidenceOf(Describe, arrow, score())).toEqual(['b', 'c']);
  });

  test('is about the notes it names, and about no place where it is said of the piece', () => {
    const set = remark({ kind: 'box', from: 0, to: 2160, notes: ['a', 'c'] });
    expect(evidenceOf(Describe, set, score())).toEqual(['a', 'c']);

    const piece = remark({ kind: 'piece', from: 0, to: 2880, notes: [] });
    expect(Describe.range(piece, score())).toBeUndefined();
    expect(evidenceOf(Describe, piece, score())).toEqual([]);
  });

  test('is a step the chain knows, and asks nothing of the steps before it', () => {
    const saved = { id: 'r1', name: 'Describe', options: { ...remark({ kind: 'piece', from: 0, to: 2880, notes: [] }) } };
    const { calls, unknown } = buildChain([saved]);
    const step = calls.find(isCallOf('Describe'));

    expect(unknown).toEqual([]);
    expect(step?.id).toBe('r1');
    expect(step?.options).toMatchObject({ text: 'pressing forward', model: 'claude-opus-5-5', calls: ['r1.0.0'] });
    expect(validate(calls)).toEqual([]);
  });

  test('keeps the steps the remark became, and runs none of them', () => {
    const mpm = createMpm();
    const before = exportMPM(mpm);
    const step = call('Describe', remark({ kind: 'span', from: 0, to: 1440, notes: [] }));
    Describe.run(step.options, score(), mpm);

    // `FitTempo` is no step of this chain: it is resolved by `src/fitting/description`.
    expect(step.options.steps).toEqual([{ name: 'FitTempo', options: { from: 0, to: 1440, shape: 'transition' } }]);
    expect(exportMPM(mpm)).toBe(before);
  });

  test('carries its steps through a work file as they were written, envelopes and all', () => {
    const guided = { name: 'InsertDynamics', options: { from: 0, to: 720, guides: new Map([[0, 40]]) } };
    const options = { ...remark({ kind: 'piece', from: 0, to: 2880, notes: [] }), steps: [guided] };
    const file = serializeWorkFile({ name: '', mei: '', mpm: '', provenance: [{ id: 'r1', name: 'Describe', options }] });

    expect(file).toContain('"dataType": "Map"');
    expect(parseWorkFile(file).provenance[0]?.options['steps']).toEqual([guided]);
  });

  test('still loads and runs where it was saved without steps', () => {
    const { steps: _steps, ...saved } = remark({ kind: 'span', from: 0, to: 1440, notes: [] });
    void _steps;
    const file = JSON.stringify({ name: '', mei: '', mpm: '', provenance: [{ id: 'r1', name: 'Describe', options: saved }] });
    const { calls, unknown } = buildChain(parseWorkFile(file).provenance);
    const step = calls.find(isCallOf('Describe'));
    const mpm = createMpm();
    const before = exportMPM(mpm);

    expect(unknown).toEqual([]);
    expect(step).toBeDefined();
    const options = step!.options;
    expect(() => Describe.run(options, score(), mpm)).not.toThrow();
    expect(exportMPM(mpm)).toBe(before);
    expect(Describe.range(options, score())).toEqual({ from: 0, to: 1440 });
    expect(evidenceOf(Describe, options, score())).toEqual(['a', 'b']);
  });
});

describe('a remark said of calls made by hand', () => {
  const tempo = (id: string, from: number, to?: number): Call => ({
    id,
    name: 'InsertTempo',
    options: { scope: 'global', from, ...(to !== undefined && { to }), bpm: 60, beatLength: 0.25 },
  });
  const said = (pointsTo: string[], about?: DescribeOptions['about']): Call => ({
    id: 'r1',
    name: 'Describe',
    options: { text: 'held back', ...(about && { about }), model: null, date: null, steps: [], calls: [], pointsTo },
  });
  const outcomes = (calls: Call[]) =>
    new Map(runFit({ ...EMPTY_WORK, provenance: calls }, score()).outcomes.map((outcome) => [outcome.id, outcome]));

  test('holds no place of its own, and is nowhere where it was drawn nowhere', () => {
    const remark: DescribeOptions = { text: 'held back', model: null, date: null, steps: [], calls: [], pointsTo: ['t1'] };
    expect(Describe.range(remark, score())).toBeUndefined();
    expect(evidenceOf(Describe, remark, score())).toEqual([]);
  });

  test('is where those calls are in a fit, from the first to the last, and was fitted to what they were', () => {
    const fitted = outcomes([tempo('t1', 0, 720), tempo('t2', 1440, 2160), said(['t2', 't1'])]);
    const [t1, t2, r1] = ['t1', 't2', 'r1'].map((id) => fitted.get(id)!);

    expect(t1.range).toEqual({ from: 0, to: 720 });
    expect(r1.range).toEqual({ from: 0, to: 2160 });
    expect(r1.evidence.length).toBeGreaterThan(0);
    expect(new Set(r1.evidence)).toEqual(new Set([...t1.evidence, ...t2.evidence]));
    expect(r1.elements).toEqual([]);
  });

  test('names a date where the one call it is said of does', () => {
    const fitted = outcomes([tempo('t1', 1440), said(['t1'])]);
    expect(fitted.get('t1')?.range).toEqual({ from: 1440, to: null });
    expect(fitted.get('r1')?.range).toEqual({ from: 1440, to: null });
  });

  test('takes their place over the one it was drawn over', () => {
    const fitted = outcomes([tempo('t1', 1440, 2160), said(['t1'], { kind: 'span', from: 0, to: 720, notes: [] })]);
    expect(fitted.get('r1')?.range).toEqual({ from: 1440, to: 2160 });
  });

  test('is where it was drawn, where it points to no call the document holds', () => {
    const fitted = outcomes([tempo('t1', 1440, 2160), said(['gone'], { kind: 'span', from: 0, to: 720, notes: [] })]);
    expect(fitted.get('r1')?.range).toEqual({ from: 0, to: 720 });
    expect(fitted.get('r1')?.evidence).toEqual(['a']);
  });
});
