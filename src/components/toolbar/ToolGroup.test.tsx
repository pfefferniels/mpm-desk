import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ToolGroup } from './ToolGroup';

describe('ToolGroup', () => {
    it('renders the label and the children', () => {
        render(
            <ToolGroup label='Tempo'>
                <button>Draw</button>
                <button>Split</button>
            </ToolGroup>,
        );

        expect(screen.getByText('Tempo')).toBeInTheDocument();
        expect(screen.getByText('Draw')).toBeInTheDocument();
        expect(screen.getByText('Split')).toBeInTheDocument();
    });

    it('exposes the label as the group’s accessible name', () => {
        render(
            <ToolGroup label='Tempo'>
                <button>Draw</button>
            </ToolGroup>,
        );

        expect(screen.getByRole('group', { name: 'Tempo' })).toBeInTheDocument();
    });

    it('renders nothing when every child is falsy', () => {
        // A variable rather than `false`, which `no-constant-binary-expression` would fold away.
        const selected: readonly string[] = [];

        const { container } = render(
            <ToolGroup label='X'>
                {selected.length > 0 && <button>Never</button>}
                {null}
            </ToolGroup>,
        );

        expect(container).toBeEmptyDOMElement();
    });

    it('renders an unlabelled group’s children', () => {
        render(
            <ToolGroup>
                <button>Play</button>
            </ToolGroup>,
        );

        expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
        expect(screen.getByRole('group')).toBeInTheDocument();
    });
});
