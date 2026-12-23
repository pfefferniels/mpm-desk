/** The ornament style desk: the editor's preview, and the viewer's reading of the call made. */
import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import {
  createMpm,
  fillInAt,
  FrameDomain,
  insertInstruction,
  type Fields,
  setOrnamentFit,
} from '../../fitting/instructions/index';
import type { Call } from '../../model/Work';
import { renderDesk, type DeskOptions } from '../../test/desk';
import { OrnamentationStyles } from './OrnamentationStyles';
import { GRACE_COLOUR } from '../arpeggiation/graceFigures';

const mount = (options: DeskOptions = {}) => {
    const desk = renderDesk(OrnamentationStyles, options);
    return { ...desk, points: () => desk.container.querySelectorAll('circle').length };
};

/**
 * Rolled chords as the fitters leave them, the frame in each provisional def: two with one
 * frame, which share a definition at any tolerance, and a third far from both.
 */
const fitted = (frameDomain: FrameDomain = FrameDomain.Ticks) => {
    const mpm = createMpm();
    [
        { date: 0, frameStart: -90, frameLength: 90 },
        { date: 720, frameStart: -90, frameLength: 90 },
        { date: 1440, frameStart: 0, frameLength: 300 },
    ].forEach(({ date, ...frame }) => {
        const options: Fields<'ornament'> = {
            id: `ornament_${date}`,
            date,
            nameRef: 'neutralArpeggio',
            scale: 0,
        };
        const ornament = fillInAt(mpm, 'ornament', 'global', options);
        setOrnamentFit(mpm, ornament, { ...frame, frameDomain });
    });
    return mpm;
};

const style: Call = {
    id: 'style',
    name: 'StylizeOrnamentation',
    options: { tickTolerance: 25, intensityTolerance: 0.5, gradientTolerance: 0.3 },
};

describe('the ornament style desk', () => {
    it('offers the button and the tolerances in the editor', () => {
        mount();

        expect(screen.getByRole('button', { name: 'Stylize Ornaments' })).toBeInTheDocument();
        expect(screen.getAllByRole('slider')).toHaveLength(3);
    });

    it('offers neither in the viewer, and states the tolerances the chain stylized with', () => {
        mount({ editable: false, calls: [style] });

        expect(screen.queryByRole('button', { name: 'Stylize Ornaments' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Remove Style' })).toBeNull();
        expect(screen.queryAllByRole('slider')).toHaveLength(0);
        expect(
            screen.getByText(/frame within 25 ticks, intensity within 0.5, gradient within 0.3/),
        ).toBeInTheDocument();
    });

    it('says so in the viewer where the chain stylizes nothing', () => {
        mount({ editable: false });

        expect(screen.getByText(/Not stylized/)).toBeInTheDocument();
    });
});

describe('the plot', () => {
    it('previews the fitted ornaments before anything is stylized', () => {
        const { points } = mount({ mpm: fitted() });

        expect(points()).toBe(3);
        expect(screen.getByText('3 ornaments → 2 definitions')).toBeInTheDocument();
    });

    /** The call has moved every frame into a definition, leaving no ornament to place. */
    it('draws the ornaments as the style call found them, once it has cleared them', () => {
        const { points } = mount({
            editable: false,
            calls: [style],
            mpm: createMpm(),
            found: fitted(),
        });

        expect(points()).toBe(3);
        expect(screen.getByText('3 ornaments → 2 definitions')).toBeInTheDocument();
    });

    // A grace figure may share a definition with rolls; its ring tells it apart.
    it('rings a grace figure in its own colour, among the rolls it is clustered with', () => {
        const mpm = fitted();
        const ornament = insertInstruction(mpm, 'ornament', 'global', {
            id: 'grace_gg',
            date: 2160,
            nameRef: 'neutralArpeggio',
            noteid: '#p',
            noteOrder: '#g #p',
            notes: [{ id: 'g', midiPitch: 67 }],
        });
        setOrnamentFit(mpm, ornament, { frameStart: -90, frameLength: 90, frameDomain: FrameDomain.Ticks });

        const { points } = mount({ mpm });

        expect(points()).toBe(4);
        // With the two rolls framed alike: three ornaments in one definition, one alone.
        expect(screen.getByText('4 ornaments → 2 definitions')).toBeInTheDocument();
        const ringed = [...document.querySelectorAll('circle')].filter(
            (circle) => circle.getAttribute('stroke') === GRACE_COLOUR,
        );
        expect(ringed).toHaveLength(1);
        expect(screen.getByText(/grace figure/)).toBeInTheDocument();
    });

    it('says so where the scope holds no ornament', () => {
        mount();

        expect(screen.getByText('No ornament in this scope')).toBeInTheDocument();
    });

    it('says the same in the viewer', () => {
        mount({ editable: false, calls: [style] });

        expect(screen.getByText('No ornament in this scope')).toBeInTheDocument();
    });

    it('labels the frames in the unit they are in', () => {
        mount({ mpm: fitted(FrameDomain.Milliseconds) });
        expect(screen.getByText('frameLength (ms)')).toBeInTheDocument();
    });

    it('labels them ticks once the hinge has translated them, as in every chain', () => {
        mount({ mpm: fitted() });
        expect(screen.getByText('frameLength (ticks)')).toBeInTheDocument();
    });
});

describe('in the editor, once stylized', () => {
    /** The colours are the definitions the call wrote, so the sliders hold. */
    it('holds the tolerances at the call, and leaves Remove Style to free them', () => {
        mount({ calls: [style], found: fitted() });

        expect(screen.getByRole('button', { name: 'Stylize Ornaments' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Remove Style' })).toBeEnabled();
        const sliders = screen.getAllByRole('slider');
        expect(sliders.map((slider) => slider.getAttribute('aria-valuenow'))).toEqual([
            '25',
            '0.5',
            '0.3',
        ]);
        sliders.forEach((slider) => {
            expect(slider).toBeDisabled();
        });
    });
});
