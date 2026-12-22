import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { ArticulationStyles } from './ArticulationStyles';
import type { Call } from '../../model/Work';
import { renderDesk, type DeskOptions } from '../../test/desk';
import {
    createMpm,
    ensureDefaultStyle,
    insertDefinition,
    insertInstruction,
} from '../../fitting/instructions/index';
import type { Mpm, Scope } from '../../fitting/instructions/index';
import {
    makeArticulationDef,
    type ArticulationModifiers,
} from '../../fitting/transformers/articulation/InsertArticulation';

/**
 * One `<articulation>` in `scope`, articulating whatever its definition states; the values go on
 * the def, as `InsertArticulation` puts them.
 *
 * @param key names the def and the instruction, for a second articulation in one scope
 */
const articulate = (
    scope: Scope,
    modifiers: ArticulationModifiers,
    mpm: Mpm = createMpm(),
    key = String(scope),
) => {
    const name = `def_${key}`;
    insertDefinition(mpm, 'articulationDef', makeArticulationDef(name, modifiers), scope);
    ensureDefaultStyle(mpm, 'articulation', scope);
    insertInstruction(mpm, 'articulation', scope, {
        date: 0,
        noteid: `#n_${key}`,
        nameRef: name,
        id: `articulation_${key}`,
    });
    return mpm;
};

/** Both relative attributes and no absolute one: the only shape a shared def can cover. */
const clusterable = { relativeDuration: 1.1, relativeVelocity: 0.9 };

const mount = (mpm: Mpm, part: Scope = 'global', options: DeskOptions = {}) => {
    const { container, ...desk } = renderDesk(ArticulationStyles, { mpm, part, ...options });
    return {
        ...desk,
        plot: () => container.querySelector('svg'),
        points: () => [...container.querySelectorAll('circle')],
        emptyNote: () => container.querySelector('[data-empty]'),
        button: () => screen.getByRole('button', { name: 'Stylize Articulations' }),
    };
};

describe('the plot', () => {
    it('says why it is empty where the scope holds no articulation', () => {
        const { plot, emptyNote } = mount(createMpm());

        expect(emptyNote()).toBeInTheDocument();
        expect(plot()).toBeNull();
    });

    /** An absolute duration replaces the notated one, so it has no place on the plot (#41). */
    it('says why where every articulation in the scope has an absolute duration', () => {
        const { plot, emptyNote } = mount(
            articulate('global', { absoluteDuration: 400, ...clusterable }),
        );

        expect(emptyNote()).toHaveTextContent(/absolute duration/);
        expect(plot()).toBeNull();
    });

    /** Most of the reconstruction's articulations name a def stating a relative duration alone. */
    it('draws an articulation whose def states a relative duration alone, at a volume of 1', () => {
        const { points } = mount(articulate('global', { relativeDuration: 1.2 }));

        expect(points()).toHaveLength(1);
        // 0.5 to 1.5 over 400px, so a volume of 1 is halfway down. Grey: no shared def can
        // carry it, since the def states no velocity to merge.
        expect(points()[0]).toHaveAttribute('cy', '200');
        expect(points()[0]).toHaveAttribute('fill', '#9ca3af');
    });

    it('draws one whose def states a volume alone, widening the axis rather than clipping it', () => {
        const { points } = mount(articulate('global', { relativeVelocity: 1.78 }));

        expect(points()).toHaveLength(1);
        expect(Number(points()[0]?.getAttribute('cy'))).toBeGreaterThanOrEqual(0);
    });

    it('counts under the plot what it cannot draw', () => {
        const mpm = articulate('global', clusterable);
        articulate('global', { absoluteDuration: 400 }, mpm, 'absolute');

        const { points } = mount(mpm);

        expect(points()).toHaveLength(1);
        expect(screen.getByText(/Not drawn: 1 with an absolute duration/)).toBeInTheDocument();
    });

    it('draws once the scope holds something to cluster', () => {
        const { plot, emptyNote } = mount(articulate('global', clusterable));

        expect(emptyNote()).toBeNull();
        expect(plot()).not.toBeNull();
    });

    /** The picker narrows the plot, so a part's articulations are no answer for `global`. */
    it('is empty in a scope whose articulations are elsewhere', () => {
        const { emptyNote } = mount(articulate(1, clusterable), 'global');

        expect(emptyNote()).toBeInTheDocument();
    });
});

describe('the button', () => {
    it('is dead while nothing in the document can be clustered', () => {
        expect(mount(createMpm()).button()).toBeDisabled();
    });

    /** `transform` restyles every scope, so a call made from an empty plot still has work. */
    it('stays live over an empty plot while another scope has candidates', () => {
        const { button, emptyNote } = mount(articulate(1, clusterable), 'global');

        expect(emptyNote()).toBeInTheDocument();
        expect(button()).toBeEnabled();
    });

    it('commits the tolerances the sliders carry', () => {
        const { button, addCall } = mount(articulate('global', clusterable));

        button().click();

        expect(addCall).toHaveBeenCalledWith(
            expect.objectContaining({
                options: expect.objectContaining({
                    volumeTolerance: 0.05,
                    relativeDurationTolerance: 0.15,
                }),
            }),
        );
    });
});

describe('once stylized', () => {
    const style: Call = {
        id: 'style',
        name: 'StylizeArticulation',
        options: { volumeTolerance: 0.3, relativeDurationTolerance: 0.4 },
    };

    /**
     * The finished document no longer holds what was clustered, so the desk draws the document
     * the call found.
     */
    it('draws the articulations as the call found them', () => {
        const { points } = mount(createMpm(), 'global', {
            calls: [style],
            found: articulate('global', clusterable),
        });

        expect(points()).toHaveLength(1);
    });

    it('holds the tolerances at the call, and offers Remove Style instead of a second call', () => {
        const { button } = mount(createMpm(), 'global', {
            calls: [style],
            found: articulate('global', clusterable),
        });

        expect(button()).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Remove Style' })).toBeEnabled();
        const sliders = screen.getAllByRole('slider');
        expect(sliders.map((slider) => slider.getAttribute('aria-valuenow'))).toEqual(['0.3', '0.4']);
        sliders.forEach((slider) => {
            expect(slider).toBeDisabled();
        });
    });
});

describe('in the viewer', () => {
    it('sends nobody to fit anything where the scope holds no articulation', () => {
        const { emptyNote } = mount(createMpm(), 'global', { editable: false });

        expect(emptyNote()).toHaveTextContent('No articulation in this scope');
        expect(emptyNote()).not.toHaveTextContent(/Fit/);
    });

    it('offers neither the button nor the tolerances, and says it stylized nothing', () => {
        const { plot } = mount(articulate('global', clusterable), 'global', { editable: false });

        expect(screen.queryByRole('button', { name: 'Stylize Articulations' })).toBeNull();
        expect(screen.queryAllByRole('slider')).toHaveLength(0);
        expect(screen.getByText(/Not stylized/)).toBeInTheDocument();
        expect(plot()).not.toBeNull();
    });

    it('clusters at the tolerances the chain stylized with', () => {
        mount(articulate('global', clusterable), 'global', {
            editable: false,
            calls: [
                {
                    id: 'style',
                    name: 'StylizeArticulation',
                    options: { volumeTolerance: 0.3, relativeDurationTolerance: 0.4 },
                },
            ],
        });

        expect(screen.getByText(/volume within 0.3, duration within 0.4/)).toBeInTheDocument();
    });
});
