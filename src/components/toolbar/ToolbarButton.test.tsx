import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ToolbarButton, ToolbarToggle } from './ToolbarButton';

describe('ToolbarButton', () => {
    it('renders a disabled button rather than omitting it', () => {
        render(
            <ToolbarButton tooltip='Select two segments first' disabled onClick={() => {}}>
                Merge
            </ToolbarButton>,
        );

        expect(screen.getByRole('button', { name: 'Select two segments first' })).toBeDisabled();
    });

    it('names the button after its label when one is given', () => {
        render(
            <ToolbarButton tooltip='Merge the selected segments' label='Merge' onClick={() => {}}>
                Merge
            </ToolbarButton>,
        );

        expect(screen.getByRole('button', { name: 'Merge' })).toBeInTheDocument();
    });

    it('names the button after its tooltip when no label is given', () => {
        render(
            <ToolbarButton tooltip='Merge the selected segments' onClick={() => {}}>
                Merge
            </ToolbarButton>,
        );

        expect(
            screen.getByRole('button', { name: 'Merge the selected segments' }),
        ).toBeInTheDocument();
    });

    it('gives an icon-only button an accessible name', () => {
        render(
            <ToolbarButton tooltip='Play' icon={<svg role='presentation' />} onClick={() => {}} />,
        );

        expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    });

    it('calls onClick', () => {
        const onClick = vi.fn();
        render(
            <ToolbarButton tooltip='Translate to ticks' onClick={onClick}>
                Translate
            </ToolbarButton>,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Translate to ticks' }));
        expect(onClick).toHaveBeenCalledTimes(1);
    });
});

describe('ToolbarToggle', () => {
    // The whole argument list: the toggle passes the new state alone, not MUI's `(event, value)`.
    it('reports the state it is about to enter', () => {
        const onChange = vi.fn();
        render(
            <ToolbarToggle tooltip='Draw' selected={false} onChange={onChange}>
                Draw
            </ToolbarToggle>,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Draw' }));
        expect(onChange.mock.calls).toEqual([[true]]);
    });

    it('reports the state it is about to leave', () => {
        const onChange = vi.fn();
        render(
            <ToolbarToggle tooltip='Draw' selected onChange={onChange}>
                Draw
            </ToolbarToggle>,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Draw' }));
        expect(onChange.mock.calls).toEqual([[false]]);
    });
});
