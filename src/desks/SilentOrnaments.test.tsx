import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SilentOrnaments } from './SilentOrnaments';
import { createMpm, insertInstruction } from '../fitting/instructions/index';

/** `count` ornaments as the fitters leave them, naming a definition that never exists. */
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

    it('holds its place on the bar, empty, when there is nothing outstanding', () => {
        const { container } = render(<SilentOrnaments mpm={createMpm()} />);

        expect(container.firstChild).toBeInTheDocument();
        expect(container).toHaveTextContent(/^$/);
    });
});
