import { createPortal } from 'react-dom';
import { TransportButton } from '../components/toolbar/TransportButton';
import { useSpaceToPlay } from '../hooks/useSpaceToPlay';

/**
 * The app bar's transport, for a test that mounts a desk alone: its Play and its menu, portalled
 * into `target`, and Space bound as the editor binds it. Under a `TransportProvider`, or under a
 * `PlaybackProvider`, which renders one.
 */
export const TestTransport = ({ target, deskName = 'desk' }: { target: HTMLElement; deskName?: string }) => {
    useSpaceToPlay();
    return createPortal(<TransportButton deskName={deskName} />, target);
};
