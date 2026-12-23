/* eslint-disable react-refresh/only-export-components -- This is the entry point: it mounts the
   tree and exports nothing, by design. Fast refresh has no module here to swap, so the rule's
   advice — move the components to a file with exports — would only undo the bundle split the
   `lazy` call below exists to make. */
import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider } from '@mui/material/styles';
import { PianoProvider } from './performance/PianoProvider';
import { LoadingScreen } from './components/LoadingScreen';
import { theme } from './theme';
import './index.css';

/**
 * Whether this is the editor at `/editor`; every other path is the read-only viewer of the
 * reconstruction welte225.org publishes.
 */
// [knowledge] GitHub Pages serves `/editor` through the `404.html` that `vite.config.ts` writes.
const isEditor = /^\/editor\/?$/.test(window.location.pathname);

const App = lazy(async () => ({ default: (await import('./App')).App }));

const root = document.getElementById('root');
if (!root) throw new Error('no #root to mount on');

/**
 * The theme sits above `Suspense`, so `CssBaseline` styles the loading screen's first paint, and
 * `enableColorScheme` keeps a dark-mode browser from painting form controls dark.
 */
createRoot(root).render(
    <StrictMode>
        <ThemeProvider theme={theme}>
            <CssBaseline enableColorScheme />
            <Suspense fallback={<LoadingScreen />}>
                <PianoProvider>
                    <App mode={isEditor ? 'edit' : 'view'} />
                </PianoProvider>
            </Suspense>
        </ThemeProvider>
    </StrictMode>,
);
