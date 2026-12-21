/** The piano, mounted beside the app once `performance/piano.ts` says sound is wanted. */

import { useEffect, type ReactNode } from 'react'
import { PianoContextProvider, usePiano as usePianoSound } from 'react-pianosound'
import { PIANO_VELOCITIES, publishPiano, useSoundWanted } from './piano'

export const PianoProvider = ({ children }: { children: ReactNode }) => {
    const wanted = useSoundWanted()

    // [knowledge] Mount `PianoContextProvider` only once wanted: it fetches the samples on mount.
    // Mount it beside the app, not around it: wrapping later would remount the whole tree.
    return (
        <>
            {children}
            {wanted && (
                <PianoContextProvider velocities={PIANO_VELOCITIES}>
                    <Publish />
                </PianoContextProvider>
            )}
        </>
    )
}

/** Publishes what the library's hook returns on every render; the hook's one caller. */
const Publish = () => {
    const piano = usePianoSound()

    useEffect(() => {
        publishPiano(piano)
    })
    useEffect(() => () => publishPiano(null), [])

    return null
}
