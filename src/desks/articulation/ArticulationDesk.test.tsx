import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { convertMeiToMsm } from 'espressivo';
import { Alignment } from '../../fitting/alignment';
import { asMSM } from '../../fitting/asMSM';
import { CallSelectionProvider } from '../../hooks/CallSelection';
import { EditingContext } from '../../hooks/Editing';
import type { CallOutcome } from '../../fitting/fit';
import { DeskToolbarProvider } from '../../components/DeskToolbar';
import { NotesProvider } from '../../hooks/NotesProvider';
import { ScrollSyncProvider } from '../../hooks/ScrollSyncProvider';
import { ZoomContext } from '../../hooks/ZoomProvider';
import { createMpm, requireMap } from '../../fitting/instructions/index';
import type { Mpm, Scope } from '../../fitting/instructions/index';
import { deriveResidual } from '../../fitting/residual';
import { publishedPath } from '../../test/published';
import { ArticulationDesk } from './ArticulationDesk';
import { STEP } from './rows';

/**
 * The shipped transcription as loaded: two staves, every note with its recorded onset, and each
 * score note here once per take. `asMSM` makes a note per `<when>`, so the file's two readings
 * stand side by side until `MakeChoice` drops the one that was not preferred.
 */
let takes: Alignment;

/** The same file on one reading, which is what the desk sees once a base text has been chosen. */
let msm: Alignment;

beforeAll(() => {
    const mei = readFileSync(publishedPath('mei'), 'utf-8');
    takes = asMSM(mei, convertMeiToMsm(mei)[0]!.msm);
    const [preferred] = takes.sources();
    msm = new Alignment(
        takes.allNotes.filter((note) => note.source === preferred),
        takes.timeSignatures,
    );
});

/** An `<articulation>` in one scope, naming one note — what an overlay is drawn from. */
const articulate = (scope: Scope, note: { 'xml:id': string; date: number }): Mpm => {
    const mpm = createMpm();
    requireMap(mpm, 'articulation', scope).addArticulation({
        date: note.date,
        noteid: `#${note['xml:id']}`,
        nameRef: 'legato',
        id: `articulation_${note['xml:id']}`,
    });
    return mpm;
};

interface DeskOptions {
    /** False for the viewer. */
    editable?: boolean;
    /** What the last fit reported per call, and which calls are selected. */
    outcomes?: CallOutcome[];
    active?: Set<string>;
}

const renderDesk = (
    part: Scope,
    mpm: Mpm = createMpm(),
    score: Alignment = msm,
    { editable = true, outcomes = [], active = new Set() }: DeskOptions = {},
) => {
    const bar = document.createElement('div');
    document.body.appendChild(bar);

    // No residual over readings that still stand: `deriveResidual` refuses one rather than
    // measuring one take against another, and the editor hands the desk the same null.
    const residual = score.unchosenNotes() === 0 ? deriveResidual(score, mpm) : null;

    const addTransformer = vi.fn();
    const { unmount } = render(
        <EditingContext value={editable}>
            <ZoomContext
                value={{ symbolic: { stretchX: 0.1 }, physical: { stretchX: 20 }, setStretchX: vi.fn() }}
            >
                <NotesProvider notes={score.allNotes}>
                    <ScrollSyncProvider
                        symbolicZoom={0.1}
                        physicalZoom={20}
                        tickToSeconds={(tick) => tick / 1440}
                        secondsToTick={(seconds) => seconds * 1440}
                    >
                        <CallSelectionProvider
                            calls={[]}
                            outcomes={outcomes}
                            activeCallIds={active}
                            setActiveCallIds={vi.fn()}
                            onRemoveCalls={vi.fn()}
                            focusCall={vi.fn()}
                        >
                            <DeskToolbarProvider target={bar}>
                                <ArticulationDesk
                                    part={part}
                                    msm={score}
                                    mpm={mpm}
                                    residual={residual}
                                    performanceXml=""
                                    secondary={{}}
                                    setSecondary={vi.fn()}
                                    addTransformer={addTransformer}
                                />
                            </DeskToolbarProvider>
                        </CallSelectionProvider>
                    </ScrollSyncProvider>
                </NotesProvider>
            </ZoomContext>
        </EditingContext>,
    );

    return {
        addTransformer,
        /** The bars drawn with the unit's outline: the notes a unit in progress holds. */
        inUnit: () => document.querySelectorAll('svg rect[data-date][stroke-width="2"]:not([data-evidence])'),
        /** The bars marked as what a selected call was fitted to. */
        evidence: () => document.querySelectorAll('svg rect[data-evidence]'),
        /** One bar per note plotted. */
        bars: () => document.querySelectorAll('svg rect[data-date]'),
        /** The two release ticks each plotted note gets, recorded and notated. */
        markers: () => document.querySelectorAll('svg line'),
        /** One hull per articulation whose notes are on the plot. */
        overlays: () => document.querySelectorAll('svg polygon'),
        /** Which aspects the unit dialog offers for a unit made of the first plotted note. */
        aspectsOffered: () => {
            fireEvent.click(document.querySelector('svg rect[data-date]')!);
            fireEvent.click(screen.getByRole('button', { name: 'Insert' }));
            const offered = (property: string) =>
                !screen.getByRole<HTMLInputElement>('checkbox', { name: property }).disabled;
            return {
                relativeDuration: offered('relativeDuration'),
                relativeVelocity: offered('relativeVelocity'),
                absoluteDuration: offered('absoluteDuration'),
                absoluteDurationChange: offered('absoluteDurationChange'),
            };
        },
        dispose: () => {
            unmount();
            bar.remove();
        },
    };
};

describe('what the articulation desk plots', () => {
    it('draws the notes of the scope on the picker, and no others', () => {
        const inScope = (part: Scope) => {
            const desk = renderDesk(part);
            const counts = { bars: desk.bars().length, markers: desk.markers().length };
            desk.dispose();
            return counts;
        };

        const notes = { global: 450, first: 260, second: 190 };
        expect(msm.allNotes).toHaveLength(notes.global);
        expect(msm.in(0).notes()).toHaveLength(notes.first);
        expect(msm.in(1).notes()).toHaveLength(notes.second);

        // Two release ticks per note: the recorded one solid, the notated one dashed.
        expect(inScope('global')).toEqual({ bars: notes.global, markers: notes.global * 2 });
        expect(inScope(0)).toEqual({ bars: notes.first, markers: notes.first * 2 });
        expect(inScope(1)).toEqual({ bars: notes.second, markers: notes.second * 2 });
    });

    /**
     * On an unchosen document each score note would be on the plot once per take, all of them
     * carrying the one `xml:id` — 900 bars over 450 ids, and no way to tell the reader which take
     * a bar came from. There is nothing to plot them against either: `deriveResidual` refuses an
     * alignment on more than one reading, so the desk is handed no residual and draws nothing.
     * `needsChoice` is what keeps the reader from arriving here in the first place.
     */
    it('draws nothing while the readings still stand', () => {
        const desk = renderDesk('global', createMpm(), takes);
        const bars = desk.bars().length;
        desk.dispose();

        expect(takes.unchosenNotes()).toBe(450);
        expect(bars).toBe(0);
    });

    it('hulls an articulation only in the scope whose map holds it', () => {
        const mpm = articulate(0, msm.in(0).notes()[0]);

        const owning = renderDesk(0, mpm);
        expect(owning.overlays()).toHaveLength(1);
        owning.dispose();

        const other = renderDesk(1, mpm);
        expect(other.overlays()).toHaveLength(0);
        other.dispose();
    });
});

/**
 * A bar was drawn `residual + 2` thick, and the residual is recorded minus rendered velocity: every
 * note more than two steps softer than the MPM renders it got a negative height, which the browser
 * refuses to draw. On WM 225, 23 notes were missing from the desk.
 */
describe('how thick a note is drawn', () => {
    it('draws every note, as thick as its velocity is far from the rendered one, either way', () => {
        // One level for the whole piece, which the transcription's notes, recorded from 35 to 62,
        // fall on both sides of.
        const mpm = createMpm();
        requireMap(mpm, 'dynamics', 'global').addDynamics({ date: 0, volume: 50, id: 'd1' });
        const residual = deriveResidual(msm, mpm)!;
        const off = msm.allNotes.map((note) => residual.of(note)!.velocity!);
        // The notes that went missing are there to be drawn.
        expect(off.filter((velocity) => velocity < -2).length).toBeGreaterThan(100);

        const desk = renderDesk('global', mpm);
        const heights = [...desk.bars()].map((rect) => Number(rect.getAttribute('height')));
        desk.dispose();

        const ascending = (values: number[]) => [...values].sort((a, b) => a - b);
        expect(heights).toHaveLength(450);
        expect(Math.min(...heights)).toBeGreaterThan(0);
        // Ten steps too soft is as thick as ten too loud, a note on the mark is not lost, and no
        // bar is thicker than two staff positions.
        expect(ascending(heights)).toEqual(
            ascending(off.map((velocity) => Math.min(2 * STEP, Math.max(Math.abs(velocity), 1) + 2))),
        );
    });
});

/**
 * Three of the four aspects are measured against the recorded duration on the tick grid, and only
 * a `<tempo>` puts it there. Offered without one they write an `<articulationDef>` stating
 * nothing at all.
 */
describe('what the unit dialog offers', () => {
    it('holds back the tick-borne aspects while no tempo places the notes', () => {
        const desk = renderDesk(0);
        expect(desk.aspectsOffered()).toEqual({
            relativeDuration: false,
            relativeVelocity: true,
            absoluteDuration: false,
            absoluteDurationChange: false,
        });
        desk.dispose();
    });

    it('offers all four once a tempo does', () => {
        const mpm = createMpm();
        requireMap(mpm, 'tempo', 0).addTempo({ date: 0, bpm: 90, beatLength: 0.25, id: 't1' });

        const desk = renderDesk(0, mpm);
        expect(desk.aspectsOffered()).toEqual({
            relativeDuration: true,
            relativeVelocity: true,
            absoluteDuration: true,
            absoluteDurationChange: true,
        });
        desk.dispose();
    });
});

/**
 * The notes stand on the Desk's rows, as on the describe desk's roll: by spelling, a row to each
 * staff position the notes in scope reach, and the name of every C beside them.
 */
describe('where a note is drawn down the plot', () => {
    /** The middle of a bar, down the plot. */
    const middle = (rect: Element) => Number(rect.getAttribute('y')) + Number(rect.getAttribute('height')) / 2;
    const barOf = (note: { 'xml:id': string }) => document.querySelector(`svg rect[data-note="${note['xml:id']}"]`)!;
    const octave = (name: string) => Number(document.querySelector(`[data-octave="${name}"]`)!.getAttribute('y'));

    it('puts a C sharp on the row of its C, with its sharp, and a C under the name of its octave', () => {
        const c = msm.in(0).notes().find((note) => note['midi.pitch'] === 60)!;
        const cSharp = msm.in(0).notes().find((note) => note['midi.pitch'] === 61)!;
        const desk = renderDesk(0);

        const [cBar, sharpBar] = [barOf(c), barOf(cSharp)];
        expect(Math.abs(middle(cBar) - octave('C4'))).toBeLessThan(1);
        expect(middle(sharpBar)).toBeCloseTo(middle(cBar), 6);
        // F major, as the notes have it: the C sharp departs from the key signature, and the C does not.
        expect(document.querySelector(`[data-accidental="${cSharp['xml:id']}"]`)?.textContent).toBe('');
        expect(document.querySelector(`[data-accidental="${c['xml:id']}"]`)).toBeNull();
        expect(document.querySelector('[data-signature]')?.getAttribute('data-signature')).toBe('-1');

        // Key by key, the C sharp is a row above its C, and no accidental is needed to tell them apart.
        fireEvent.click(screen.getByRole('button', { name: 'Notes by their spelling' }));
        expect(middle(barOf(c)) - middle(barOf(cSharp))).toBeCloseTo((STEP * 7) / 12, 6);
        expect(document.querySelector('[data-accidental]')).toBeNull();
        desk.dispose();
    });

    it('is as tall as the notes in scope reach, and keeps every one of them inside it however high it is written', () => {
        // Träumerei reaches no higher than the B flat over the treble staff. A note at E7 is far
        // over that, and the plot used to begin at F sharp 6, which drew such a note off its top.
        const notes = msm.in(0).notes();
        const high = { ...notes[0]!, 'midi.pitch': 100, pitchname: 'e', accidentals: 0, octave: 6 };
        const desk = renderDesk(0, createMpm(), new Alignment([high, ...notes.slice(1)], msm.timeSignatures));

        const plot = document.querySelector('svg rect[data-date]')!.closest('svg')!;
        const height = Number(plot.getAttribute('height'));
        for (const rect of desk.bars()) {
            expect(Number(rect.getAttribute('y'))).toBeGreaterThanOrEqual(0);
            expect(Number(rect.getAttribute('y')) + Number(rect.getAttribute('height'))).toBeLessThanOrEqual(height);
        }
        // The plot was 900 pixels tall whatever it held, and scrolled down as well as along.
        expect(height).toBeLessThan(900);
        expect(document.querySelector('[data-octave="C7"]')).not.toBeNull();
        desk.dispose();
    });
});

describe('in the viewer', () => {
    it('offers no control that writes, and starts no unit', () => {
        // The editor first, so the gesture is known to do something where it is allowed to.
        const editor = renderDesk(0);
        fireEvent.click(document.querySelector('svg rect[data-date]')!);
        expect(editor.inUnit()).toHaveLength(1);
        editor.dispose();

        const viewer = renderDesk(0, createMpm(), msm, { editable: false });
        expect(screen.queryByRole('button', { name: 'Insert' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Insert Default' })).toBeNull();

        fireEvent.click(document.querySelector('svg rect[data-date]')!);
        expect(viewer.inUnit()).toHaveLength(0);
        expect(viewer.addTransformer).not.toHaveBeenCalled();
        viewer.dispose();
    });
});

describe('what a selected articulation was fitted to', () => {
    it('marks the notes of its unit, and no others', () => {
        const [first, second] = msm.in(0).notes();
        const desk = renderDesk(0, createMpm(), msm, {
            editable: false,
            outcomes: [
                {
                    id: 'unit',
                    elements: [],
                    range: { from: first!.date, to: second!.date },
                    evidence: [first!['xml:id'], second!['xml:id']],
                },
            ],
            active: new Set(['unit']),
        });

        expect(desk.evidence()).toHaveLength(2);
        expect(desk.bars().length).toBeGreaterThan(2);
        desk.dispose();
    });
});
