import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Where a desk's own controls go: the nodes themselves, null where there is no bar. */
const DeskToolbarContext = createContext<{ row: HTMLElement | null; settings: HTMLElement | null }>({ row: null, settings: null });

/**
 * Publishes the app bar's row as the target for `DeskToolbar`, and the place beside the desk's
 * help for `DeskSettings`, which falls back to the row.
 *
 * Under a null `target`, as for a desk mounted alone in a test, desks render no toolbar.
 */
export const DeskToolbarProvider = ({
    target,
    settings = null,
    children,
}: {
    target: HTMLElement | null;
    settings?: HTMLElement | null;
    children: ReactNode;
}) => <DeskToolbarContext value={{ row: target, settings: settings ?? target }}>{children}</DeskToolbarContext>;

/**
 * A desk's controls, in the shared app bar.
 *
 * ```tsx
 * <DeskToolbar>
 *     <ToolGroup label='Mode'>…</ToolGroup>
 * </DeskToolbar>
 * ```
 *
 * Its children should be `ToolGroup`s, whose rules assume group siblings. Renders nothing where
 * there is no bar.
 */
export const DeskToolbar = ({ children }: { children: ReactNode }) => {
    const { row } = useContext(DeskToolbarContext);
    if (!row) return null;
    return createPortal(children, row);
};

/**
 * What a desk is set up with rather than worked with, such as a key: an icon beside the desk's
 * help, at the start of the bar's second row.
 */
export const DeskSettings = ({ children }: { children: ReactNode }) => {
    const { settings } = useContext(DeskToolbarContext);
    if (!settings) return null;
    return createPortal(children, settings);
};
