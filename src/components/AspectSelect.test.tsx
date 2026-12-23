import { afterEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AspectSelect } from './AspectSelect';
import { correspondingDesks, type DocumentFacts } from '../desks/DeskSwitch';
import { EditingContext } from '../hooks/Editing';

/** A document every desk has work to do for. */
const FITTED: DocumentFacts = { readings: 2, aligned: 476, tempos: 9, unchosen: 0 };

/** One row: its button, the reason it is disabled, and the mark saying so. */
const rowNamed = (aspect: string) => {
    const label = screen.getByText(aspect);
    const row = label.closest('[role="button"]');
    return {
        row,
        // `describeChild` gives the wrapper a native `title` while the tooltip is closed.
        wrapper: label.closest('div[title]'),
        icon: row?.querySelector('[data-testid="InfoOutlinedIcon"]') ?? null,
    };
};

const mount = (facts: Partial<DocumentFacts>, aspect = 'Base Text') => {
    const setSelectedDesk = vi.fn();
    const { container } = render(
        <AspectSelect
            selectedDesk='metadata'
            setSelectedDesk={setSelectedDesk}
            documentFacts={{ ...FITTED, ...facts }}
        />,
    );
    return { setSelectedDesk, container, ...rowNamed(aspect) };
};

describe('the aspect menu', () => {
    it('offers Base Text while the document holds two readings', () => {
        const { setSelectedDesk, row, wrapper, icon } = mount({ readings: 2 });
        expect(row).not.toHaveAttribute('aria-disabled', 'true');
        expect(wrapper?.getAttribute('title')).toBe('');
        expect(icon).toBeNull();

        fireEvent.click(row!);
        expect(setSelectedDesk).toHaveBeenCalledWith('Base Text');
    });

    it('names a desk of its own aspect as the app bar does, and marks it when it is open', () => {
        // The row names the desk as the bar does: `displayName ?? aspect`.
        render(
            <AspectSelect
                selectedDesk='Metrical Accentuation'
                setSelectedDesk={() => {}}
                documentFacts={FITTED}
            />,
        );

        expect(screen.queryByText('accentuation')).not.toBeInTheDocument();
        expect(rowNamed('Metrical Accentuation').row).toHaveClass('Mui-selected');
        expect(rowNamed('Base Text').row).not.toHaveClass('Mui-selected');
    });

    it('greys out Base Text when there is only one recording, and says why', () => {
        const { setSelectedDesk, row, wrapper, icon } = mount({ readings: 1 });
        expect(row).toHaveAttribute('aria-disabled', 'true');
        expect(wrapper?.getAttribute('title')).toBe('Align a second recording first.');
        expect(icon).not.toBeNull();

        fireEvent.click(row!);
        expect(setSelectedDesk).not.toHaveBeenCalled();
    });

    it('offers rubato once a tempo is in the document', () => {
        const { setSelectedDesk, row, wrapper } = mount({}, 'rubato');
        expect(row).not.toHaveAttribute('aria-disabled', 'true');
        expect(wrapper?.getAttribute('title')).toBe('');

        fireEvent.click(row!);
        expect(setSelectedDesk).toHaveBeenCalledWith('rubato');
    });

    it('greys out rubato before one is, and says to draw one', () => {
        // Rubato needs a tempo to be rubato against.
        const { setSelectedDesk, row, wrapper } = mount({ tempos: 0 }, 'rubato');
        expect(row).toHaveAttribute('aria-disabled', 'true');
        expect(wrapper?.getAttribute('title')).toBe('Draw a tempo first.');

        fireEvent.click(row!);
        expect(setSelectedDesk).not.toHaveBeenCalled();
    });

    it('greys out the tempo desk itself while nothing is aligned', () => {
        const { setSelectedDesk, row, wrapper } = mount({ aligned: 0 }, 'tempo');
        expect(row).toHaveAttribute('aria-disabled', 'true');
        expect(wrapper?.getAttribute('title')).toBe('Align a recording first.');

        fireEvent.click(row!);
        expect(setSelectedDesk).not.toHaveBeenCalled();
    });

    it('marks a greyed desk inside an expanded aspect, and only that one', () => {
        // Children of a shared aspect are drawn by a separate branch.
        mount({ aligned: 0 }, 'arpeggiation');
        fireEvent.click(rowNamed('arpeggiation').row!);

        const spread = rowNamed('Temporal Spread');
        expect(spread.row).toHaveAttribute('aria-disabled', 'true');
        expect(spread.wrapper?.getAttribute('title')).toBe('Align a recording first.');
        expect(spread.icon).not.toBeNull();

        // Beside it in the same list: a desk that reads the MPM and needs no recording.
        expect(rowNamed('Styles').icon).toBeNull();
    });

    it('keeps every other aspect reachable', () => {
        const { setSelectedDesk } = mount({ readings: 1 });
        fireEvent.click(screen.getByText('tempo'));
        expect(setSelectedDesk).toHaveBeenCalledWith('tempo');
    });

    it('rules off each group once', () => {
        // One rule under the heading, then one per change of `group`.
        const { container } = mount({ readings: 1 });
        const groups = new Set(correspondingDesks.map(({ group }) => group));
        expect(container.querySelectorAll('hr')).toHaveLength(groups.size);
    });
});

/** A phone-width window for `matchMedia`, which jsdom lacks: every `max-width` query matches. */
const onAPhone = () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
        matches: query.includes('max-width'),
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
    }));
};

describe('the aspect menu on a phone', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    /** Not `mount`, which reads a row, and a menu that starts folded has none to read. */
    const renderMenu = () => {
        const setSelectedDesk = vi.fn();
        render(
            <AspectSelect
                selectedDesk='metadata'
                setSelectedDesk={setSelectedDesk}
                documentFacts={FITTED}
            />,
        );
        return setSelectedDesk;
    };

    it('starts folded, where open it would cover most of the desk', () => {
        onAPhone();
        renderMenu();

        expect(screen.queryByText('tempo')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Show the aspect list' }));
        expect(screen.getByText('tempo')).toBeInTheDocument();
    });

    it('folds again once a desk is picked, so the desk is what is seen', () => {
        onAPhone();
        const setSelectedDesk = renderMenu();
        fireEvent.click(screen.getByRole('button', { name: 'Show the aspect list' }));

        fireEvent.click(screen.getByText('tempo'));
        expect(setSelectedDesk).toHaveBeenCalledWith('tempo');
        expect(screen.queryByText('tempo')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Show the aspect list' })).toBeInTheDocument();
    });

    it('stays open after a pick on a wider window, as it always has', () => {
        const setSelectedDesk = renderMenu();

        fireEvent.click(screen.getByText('tempo'));
        expect(setSelectedDesk).toHaveBeenCalledWith('tempo');
        expect(screen.getByText('rubato')).toBeInTheDocument();
    });
});

describe('the viewer’s aspect menu', () => {
    it('leaves out the desks that are the editor’s alone, and keeps the rest', () => {
        render(
            <EditingContext value={false}>
                <AspectSelect
                    selectedDesk='tempo'
                    setSelectedDesk={() => {}}
                    documentFacts={FITTED}
                />
            </EditingContext>,
        );

        for (const desk of correspondingDesks) {
            // An aspect stays while any desk under it is offered.
            const offered = correspondingDesks.filter(
                (other) => other.aspect === desk.aspect && !other.editOnly,
            );
            const label =
                offered.length === 1 ? (offered[0].displayName ?? desk.aspect) : desk.aspect;
            const listed = screen.queryAllByText(label).length > 0;
            expect(listed, `${label} in the viewer's menu`).toBe(offered.length > 0);
        }
        expect(screen.queryByText('alignment')).not.toBeInTheDocument();
    });
});
