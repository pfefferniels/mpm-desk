import { createContext, useContext, useEffect, useId, useState, useSyncExternalStore, type ReactNode } from 'react';

/** One thing the app bar's Play can play, as the document or a desk offers it. */
export interface TransportOption {
    /** Names it from render to render, among the options of the one offer. */
    key: string;
    /** What it is, in a few words: on the button beside Play and in its menu. */
    label: string;
    /** What it is more exactly, under its label in the menu. */
    detail?: string;
    /** The colour the desk draws it in, where it has one. */
    colour?: string;
    /** Why it cannot be played now, where it cannot; it is still offered, disabled. */
    unavailable?: string;
    /** Whether it sounds now, or waits for the samples to sound. */
    sounding: boolean;
    /** Of the sounding, whether it is the samples it waits for. */
    pending?: boolean;
    /**
     * Which of an offer's options the button plays until the reader picks another: the version
     * the desk hears in, say. Without one, the first that can be played.
     */
    preferred?: boolean;
    /**
     * Plays it. Where another option of the same offer sounds, turns to this one from there: the
     * offer's options are one player's, and a desk that can switch without starting again does.
     */
    play: () => void;
    /** Stops it, and whatever else of its offer sounds. */
    stop: () => void;
}

/** An option as the bar shows it: without its functions, and named across every offer. */
export interface Offered extends Omit<TransportOption, 'play' | 'stop' | 'pending' | 'preferred'> {
    /** Unique across every offer. */
    id: string;
    pending: boolean;
    preferred: boolean;
    /** The document's own, which is there whatever desk is open, rather than the desk's. */
    document: boolean;
}

interface TransportState {
    /** The document's options, then the open desk's, each in the order offered. */
    offered: readonly Offered[];
    /** What Play plays. Undefined only where nothing at all is offered. */
    chosen: Offered | undefined;
    /** Whether any option sounds, or waits for the samples to. */
    sounding: boolean;
    /** Whether what sounds is only waiting for the samples. */
    pending: boolean;
}

interface Transport extends TransportState {
    /**
     * Plays an option, the chosen one by default, and makes it the chosen one. Whatever another
     * offer sounds is stopped first; one that already sounds is left to sound.
     */
    play: (id?: string) => void;
    /** Stops whatever sounds, of every offer. */
    stop: () => void;
    /** Stops whatever sounds, or plays the chosen option where nothing does: Space. */
    toggle: () => void;
    /** Makes an option the one Play plays, without playing it. */
    choose: (id: string) => void;
}

interface Offer {
    document: boolean;
    options: readonly TransportOption[];
    shown: readonly Offered[];
}

const EMPTY: TransportState = { offered: [], chosen: undefined, sounding: false, pending: false };

const shownOf = (owner: string, document: boolean, option: TransportOption): Offered => ({
    id: `${owner}/${option.key}`,
    key: option.key,
    label: option.label,
    ...(option.detail !== undefined && { detail: option.detail }),
    ...(option.colour !== undefined && { colour: option.colour }),
    ...(option.unavailable !== undefined && { unavailable: option.unavailable }),
    sounding: option.sounding,
    pending: option.sounding && option.pending === true,
    preferred: option.preferred === true,
    document,
});

const sameShown = (a: Offered, b: Offered) =>
    a.id === b.id &&
    a.label === b.label &&
    a.detail === b.detail &&
    a.colour === b.colour &&
    a.unavailable === b.unavailable &&
    a.sounding === b.sounding &&
    a.pending === b.pending &&
    a.preferred === b.preferred;

const sameAll = (a: readonly Offered[], b: readonly Offered[]) =>
    a.length === b.length && a.every((shown, index) => sameShown(shown, b[index]));

/**
 * What Play plays when the reader's pick is not offered: the desk's before the document's, the
 * preferred first, and a playable one before one that is not.
 */
const fallback = (offered: readonly Offered[]): Offered | undefined => {
    const rank = (option: Offered) => (option.document ? 2 : 0) + (option.preferred ? 0 : 1);
    const ranked = [...offered].sort((a, b) => rank(a) - rank(b));
    return ranked.find((option) => option.unavailable === undefined) ?? ranked[0];
};

/** The store of every offer, the choice among them, and what plays and stops them. */
const createTransport = () => {
    const offers = new Map<string, Offer>();
    /** What the reader picked, or what last began to sound; null for the fallback. */
    let chosen: string | null = null;
    let state = EMPTY;
    const listeners = new Set<() => void>();

    const settle = () => {
        const all = [...offers.values()];
        const offered = [...all.filter((offer) => offer.document), ...all.filter((offer) => !offer.document)].flatMap(
            (offer) => offer.shown,
        );
        const sounding = offered.filter((option) => option.sounding);
        state = {
            offered,
            chosen: offered.find((option) => option.id === chosen) ?? fallback(offered),
            sounding: sounding.length > 0,
            pending: sounding.length > 0 && sounding.every((option) => option.pending),
        };
        listeners.forEach((listener) => listener());
    };

    const find = (id: string) => {
        for (const [owner, offer] of offers) {
            const index = offer.shown.findIndex((shown) => shown.id === id);
            if (index >= 0) return { owner, option: offer.options[index], shown: offer.shown[index] };
        }
        return undefined;
    };

    /** Stops what sounds of every offer but `spared`'s. */
    const silence = (spared?: string) => {
        for (const [owner, offer] of offers) {
            if (owner === spared) continue;
            const index = offer.shown.findIndex((shown) => shown.sounding);
            if (index >= 0) offer.options[index].stop();
        }
    };

    const transport = {
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        read: () => state,

        offer: (owner: string, document: boolean, options: readonly TransportOption[]) => {
            const before = offers.get(owner);
            const shown = options.map((option) => shownOf(owner, document, option));
            const changed = !before || !sameAll(before.shown, shown);
            offers.set(owner, { document, options, shown: changed ? shown : before.shown });
            if (!changed) return;
            // A desk arriving resets the pick to its own options.
            if (!before && !document) chosen = null;
            // Whatever began to sound becomes the pick, however it was begun.
            const began = shown.find(
                (option) => option.sounding && !before?.shown.find((was) => was.id === option.id)?.sounding,
            );
            if (began) chosen = began.id;
            settle();
        },
        withdraw: (owner: string) => {
            if (!offers.delete(owner)) return;
            settle();
        },

        play: (id = state.chosen?.id) => {
            const found = id === undefined ? undefined : find(id);
            if (!found || found.shown.unavailable !== undefined) return;
            chosen = found.shown.id;
            silence(found.owner);
            if (!found.shown.sounding) found.option.play();
            settle();
        },
        stop: () => silence(),
        toggle: () => {
            if (state.sounding) transport.stop();
            else transport.play();
        },
        choose: (id: string) => {
            if (!find(id)) return;
            chosen = id;
            settle();
        },
    };
    return transport;
};

type Store = ReturnType<typeof createTransport>;

const TransportContext = createContext<Store | null>(null);

/**
 * The app bar's one transport, over every player the Desk has.
 *
 * Play plays what the reader picked or what last began to sound, and on a desk's arrival that
 * desk's own option. Playing one offer's option first stops what any other offer sounds.
 */
export const TransportProvider = ({ children }: { children: ReactNode }) => {
    const [store] = useState(createTransport);
    return <TransportContext value={store}>{children}</TransportContext>;
};

/**
 * Offers options to the app bar's transport while the caller is mounted, and returns what makes
 * one of them, by key, the one Play plays.
 *
 * Call it after every render with every option, unplayable ones included. Without a
 * `TransportProvider` it does nothing.
 */
export const useTransportOptions = (
    options: readonly TransportOption[],
    { document = false }: { document?: boolean } = {},
): { choose: (key: string) => void } => {
    const store = useContext(TransportContext);
    const owner = useId();
    useEffect(() => {
        store?.offer(owner, document, options);
    });
    useEffect(() => () => store?.withdraw(owner), [store, owner]);
    return { choose: (key: string) => store?.choose(`${owner}/${key}`) };
};

const IDLE: Transport = {
    ...EMPTY,
    play: () => {},
    stop: () => {},
    toggle: () => {},
    choose: () => {},
};

/** The transport, for the bar that shows it and the key that works it. */
export const useTransport = (): Transport => {
    const store = useContext(TransportContext);
    const state = useSyncExternalStore(
        store?.subscribe ?? noSubscription,
        store?.read ?? readEmpty,
    );
    if (!store) return IDLE;
    return { ...state, play: store.play, stop: store.stop, toggle: store.toggle, choose: store.choose };
};

const noSubscription = () => () => {};
const readEmpty = () => EMPTY;
