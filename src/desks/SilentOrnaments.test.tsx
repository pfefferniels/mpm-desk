import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SilentOrnaments } from './SilentOrnaments';
import { createMpm, insertInstruction } from '../fitting/instructions/index';

/**
 * A document with `count` ornaments as the fitters leave them: `neutralArpeggio` is the
 * placeholder both write, and no definition ever carries that name. The parked draft is left off
 * — it is what `StylizeOrnamentation` reads, and nothing about resolving a `@name.ref`.
 */
const withOrnaments = (count: number) => {
    const mpm = createMpm();
    Array.from({ length: count }, (_, index) =>
        insertInstruction(mpm, 'ornament', 'global', {
            id: `ornament_${String(index)}`,
            date: index * 720,
            nameRef: 'neutralArpeggio',
        }),
    );
    return mpm;
};

describe('SilentOrnaments', () => {
    it('counts the ornaments that reach no definition', () => {
        render(<SilentOrnaments mpm={withOrnaments(2)} />);

        expect(screen.getByText('2 unstylized')).toBeInTheDocument();
    });

    /**
     * The readout is the bar's only word on a fit that changes nothing, so it holds its place
     * whatever the count — see `ToolStatus`. A conditional one would jump the row it sits in at
     * the moment the last ornament gains a definition.
     */
    it('holds its place on the bar, empty, when there is nothing outstanding', () => {
        const { container } = render(<SilentOrnaments mpm={createMpm()} />);

        expect(container.firstChild).toBeInTheDocument();
        expect(container).toHaveTextContent(/^$/);
    });
});
