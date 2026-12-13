/**
 * The menu under the right mouse button, on whatever a desk draws of a call.
 */
import { describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { CallMenuProvider, useCallMenu, type CallMenuItem } from './CallMenu';
import { CallSelectionProvider, useCallSelection } from '../hooks/CallSelection';
import { EditingContext } from '../hooks/Editing';
import type { Call } from '../model/Work';

const CALLS: Call[] = [
    { id: '1a2b3c4d-tempo', name: 'InsertTempo', options: {} },
    { id: '9f8e7d6c-rubato', name: 'InsertRubato', options: {} },
];

/** A desk drawing one instruction of the tempo call, and one thing no call answers for. */
const Desk = ({ extra }: { extra?: readonly CallMenuItem[] }) => {
    const { forElement } = useCallMenu();
    const { activeCallIds } = useCallSelection();
    return (
        <>
            <div data-testid='curve' onContextMenu={forElement('tempo_0', extra)} />
            <div data-testid='nothing' onContextMenu={forElement('nobody_0')} />
            <output data-testid='selected'>{[...activeCallIds].join(',')}</output>
        </>
    );
};

interface EditorProps {
    editable: boolean;
    showInMarkup?: (id: string) => void;
    extra?: readonly CallMenuItem[];
    onRemoveCalls: (ids: readonly string[]) => void;
}

/** The providers as the editor nests them, with the selection held as state. */
const Editor = ({ editable, showInMarkup, extra, onRemoveCalls }: EditorProps) => {
    const [active, setActive] = useState(new Set<string>());
    return (
        <EditingContext.Provider value={editable}>
            <CallSelectionProvider
                calls={CALLS}
                outcomes={[{ id: CALLS[0].id, elements: ['tempo_0'], range: { from: 0, to: 1440 }, evidence: [] }]}
                activeCallIds={active}
                setActiveCallIds={setActive}
                onRemoveCalls={onRemoveCalls}
                focusCall={() => {}}
            >
                <CallMenuProvider showInMarkup={showInMarkup}>
                    <Desk extra={extra} />
                </CallMenuProvider>
            </CallSelectionProvider>
        </EditingContext.Provider>
    );
};

const mount = ({ editable = true, ...rest }: Partial<Omit<EditorProps, 'onRemoveCalls'>> = {}) => {
    const onRemoveCalls = vi.fn();
    render(<Editor editable={editable} onRemoveCalls={onRemoveCalls} {...rest} />);
    return { onRemoveCalls };
};

const rightClick = (testId: string) => {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 60 });
    fireEvent(screen.getByTestId(testId), event);
    return event;
};

describe('a call’s menu', () => {
    it('selects the call and offers to delete it, in the editor', () => {
        const { onRemoveCalls } = mount();
        expect(rightClick('curve').defaultPrevented).toBe(true);
        expect(screen.getByTestId('selected')).toHaveTextContent(CALLS[0].id);
        expect(screen.queryByRole('menuitem', { name: /Copy link/ })).toBeNull();
        fireEvent.click(screen.getByRole('menuitem', { name: /Delete/ }));
        expect(onRemoveCalls).toHaveBeenCalledExactlyOnceWith([CALLS[0].id]);
    });

    it('opens the markup desk at the call', () => {
        const showInMarkup = vi.fn();
        mount({ showInMarkup });
        rightClick('curve');
        fireEvent.click(screen.getByRole('menuitem', { name: 'Show in markup' }));
        expect(showInMarkup).toHaveBeenCalledWith(CALLS[0].id);
    });

    it('puts what a desk adds first', () => {
        const edit = vi.fn();
        mount({ extra: [{ label: 'Edit…', onClick: edit }] });
        rightClick('curve');
        expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Edit…', 'Delete⌫']);
        fireEvent.click(screen.getByRole('menuitem', { name: 'Edit…' }));
        expect(edit).toHaveBeenCalledOnce();
    });

    it('copies the call’s address in the viewer, and deletes nothing there', async () => {
        const writeText = vi.fn(() => Promise.resolve());
        Object.assign(navigator, { clipboard: { writeText } });
        mount({ editable: false });
        rightClick('curve');
        expect(screen.queryByRole('menuitem', { name: /Delete/ })).toBeNull();
        fireEvent.click(screen.getByRole('menuitem', { name: 'Copy link' }));
        expect(writeText).toHaveBeenCalledWith(`${window.location.origin}${window.location.pathname}#1a2b3c4d`);
        await Promise.resolve();
    });

    it('leaves the browser’s own menu where no call answers', () => {
        mount();
        expect(rightClick('nothing').defaultPrevented).toBe(false);
        expect(screen.queryByRole('menu')).toBeNull();
    });
});
