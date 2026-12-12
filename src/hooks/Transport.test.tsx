/**
 * The app bar's one transport: what it offers, what Play plays, and that two players never both
 * have the piano.
 */
import { describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { TestTransport } from '../test/transport';
import { TransportProvider, useTransportOptions, type TransportOption } from './Transport';

/** What an offer was asked to do, by its options' keys. */
type Log = string[];

/**
 * An offer whose options are one player's, as a desk's are: playing one while another sounds
 * turns to it, and stopping stops whichever sounds.
 */
const Offer = ({
    keys,
    log,
    document = false,
    unavailable = {},
    preferred,
}: {
    keys: string[];
    log: Log;
    document?: boolean;
    unavailable?: Record<string, string>;
    preferred?: string;
}) => {
    const [sounding, setSounding] = useState<string | null>(null);
    useTransportOptions(
        keys.map(
            (key): TransportOption => ({
                key,
                label: `The ${key}`,
                ...(unavailable[key] !== undefined && { unavailable: unavailable[key] }),
                sounding: sounding === key,
                preferred: preferred === key,
                play: () => {
                    log.push(`play ${key}`);
                    setSounding(key);
                },
                stop: () => {
                    log.push(`stop ${key}`);
                    setSounding(null);
                },
            }),
        ),
        { document },
    );
    // A way to sound an option from the desk itself, as a reading's button in a legend does.
    return (
        <>
            {keys.map((key) => (
                <button key={key} type="button" onClick={() => setSounding(key)}>
                    {`desk ${key}`}
                </button>
            ))}
        </>
    );
};

const mount = (desk: (log: Log) => ReactNode) => {
    const log: Log = [];
    const transport = document.createElement('div');
    document.body.appendChild(transport);
    const Shell = ({ open }: { open: boolean }) => (
        <TransportProvider>
            <Offer keys={['mpm']} document log={log} />
            {open && desk(log)}
            <TestTransport target={transport} deskName="the desk" />
        </TransportProvider>
    );
    const view = render(<Shell open />);
    const bar = within(transport);
    return {
        log,
        play: () => bar.getByRole('button', { name: /^(Play|Stop)$/ }),
        plays: () => bar.getByRole('button', { name: /^What plays: / }),
        pick: (name: RegExp) => {
            fireEvent.click(bar.getByRole('button', { name: /^What plays: / }));
            fireEvent.click(screen.getByRole('menuitem', { name }));
        },
        close: () => view.rerender(<Shell open={false} />),
        reopen: () => view.rerender(<Shell open />),
    };
};

describe('what Play plays', () => {
    it("is the document's MPM where the desk offers nothing", () => {
        const bar = mount(() => null);
        expect(bar.plays()).toHaveAccessibleName('What plays: The mpm');
        fireEvent.click(bar.play());
        expect(bar.log).toEqual(['play mpm']);
        expect(bar.play()).toHaveAccessibleName('Stop');
    });

    it("is the desk's own where it offers something, its preferred one first", () => {
        const bar = mount((log) => <Offer keys={['roll', 'take']} preferred="take" log={log} />);
        expect(bar.plays()).toHaveAccessibleName('What plays: The take');
    });

    it('passes over what cannot be played, and offers it greyed out with why', () => {
        const bar = mount((log) => (
            <Offer keys={['roll', 'take']} preferred="roll" unavailable={{ roll: 'Laying out the roll' }} log={log} />
        ));
        expect(bar.plays()).toHaveAccessibleName('What plays: The take');
        fireEvent.click(bar.plays());
        const roll = screen.getByRole('menuitem', { name: /The roll/ });
        expect(roll).toHaveAttribute('aria-disabled', 'true');
        expect(roll).toHaveTextContent('Laying out the roll');
    });

    it('is what the reader picks, and picking it plays it', () => {
        const bar = mount((log) => <Offer keys={['roll', 'take']} log={log} />);
        bar.pick(/The mpm/);
        expect(bar.log).toEqual(['play mpm']);
        expect(bar.plays()).toHaveAccessibleName('What plays: The mpm');
        // Picked again while it sounds, it sounds on.
        bar.pick(/The mpm/);
        expect(bar.log).toEqual(['play mpm']);
    });

    it('is what began to sound, however it was begun', () => {
        const bar = mount((log) => <Offer keys={['roll', 'take']} log={log} />);
        fireEvent.click(screen.getByRole('button', { name: 'desk take' }));
        expect(bar.plays()).toHaveAccessibleName('What plays: The take');
        expect(bar.play()).toHaveAccessibleName('Stop');
        fireEvent.click(bar.play());
        expect(bar.log).toEqual(['stop take']);
        expect(bar.plays()).toHaveAccessibleName('What plays: The take');
    });

    it("is the desk's own again once the reader turns to a desk, whatever was picked before", () => {
        const bar = mount((log) => <Offer keys={['roll']} log={log} />);
        bar.pick(/The mpm/);
        fireEvent.click(bar.play());
        expect(bar.plays()).toHaveAccessibleName('What plays: The mpm');

        bar.close();
        expect(bar.plays()).toHaveAccessibleName('What plays: The mpm');
        bar.reopen();
        expect(bar.plays()).toHaveAccessibleName('What plays: The roll');
    });

    it('lists the desk under its name, after the document', () => {
        const bar = mount((log) => <Offer keys={['roll', 'take']} log={log} />);
        fireEvent.click(bar.plays());
        const menu = within(screen.getByRole('menu'));
        expect(menu.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['The mpm', 'The roll', 'The take']);
        expect(menu.getByText('the desk')).toBeInTheDocument();
    });
});

describe('one piano', () => {
    it('stops what another offer sounds before it plays', () => {
        const bar = mount((log) => <Offer keys={['roll']} log={log} />);
        fireEvent.click(bar.play());
        bar.pick(/The mpm/);
        expect(bar.log).toEqual(['play roll', 'stop roll', 'play mpm']);
    });

    it("leaves turning between an offer's own options to the offer", () => {
        const bar = mount((log) => <Offer keys={['roll', 'take']} log={log} />);
        fireEvent.click(bar.play());
        bar.pick(/The take/);
        expect(bar.log).toEqual(['play roll', 'play take']);
    });
});

describe('Space', () => {
    it('plays what is chosen, and stops whatever sounds', () => {
        const bar = mount((log) => <Offer keys={['roll']} log={log} />);
        fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
        expect(bar.log).toEqual(['play roll']);
        fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
        expect(bar.log).toEqual(['play roll', 'stop roll']);
    });

    it('is left to an item of the menu, which it picks', () => {
        const bar = mount((log) => <Offer keys={['roll']} log={log} />);
        fireEvent.click(bar.plays());
        const item = screen.getByRole('menuitem', { name: /The mpm/ });
        act(() => item.focus());
        const event = new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true });
        act(() => {
            item.dispatchEvent(event);
        });
        // Not toggled by the binding as well, which would start the roll beside the item's pick:
        // the library leaves a key to a focused menu item, as to any widget of its own.
        expect(bar.log).not.toContain('play roll');
    });
});
