import { useCallback, useLayoutEffect, useRef, useState } from "react"

/** The least a plot is given, so that a short window scrolls the page rather than squash it. */
const LEAST = 320

/** Where nothing can be measured, as in the tests, which have no layout. */
const UNMEASURED = 600

// [knowledge] Measured, not a `calc` of the bars' heights: they wrap in a narrow window, and a
// pixel off puts a scrollbar down the whole page.
/**
 * How much of the window is left from where an element begins to its foot: what a plot fills
 * under the bars. Measured again on resize and whenever anything on the page changes size.
 */
export const useRestOfWindow = <T extends HTMLElement>() => {
    const ref = useRef<T>(null)
    const [height, setHeight] = useState(UNMEASURED)
    useLayoutEffect(() => {
        const element = ref.current
        if (!element) return
        const measure = () => {
            const top = element.getBoundingClientRect().top + window.scrollY
            const foot = document.documentElement.clientHeight
            // No layout, no foot: the tests keep the default.
            if (foot > 0) setHeight(Math.max(LEAST, Math.floor(foot - top)))
        }
        measure()
        window.addEventListener('resize', measure)
        // [knowledge] Observing the body cannot loop: measuring again sets the same height.
        const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
        observer?.observe(document.body)
        return () => {
            window.removeEventListener('resize', measure)
            observer?.disconnect()
        }
    }, [])
    return [ref, height] as const
}

/**
 * A callback ref, and the height inside the element it is put on, under its scrollbar, kept as the
 * element changes size; `also` is run with the element as well, and undone with it.
 *
 * `fallback` until the element has been measured, and where it cannot be, as in the tests.
 */
export const useHeightOf = <T extends HTMLElement>(fallback: number, also?: (element: T) => (() => void) | undefined) => {
    const [height, setHeight] = useState(fallback)
    const ref = useCallback((element: T | null) => {
        if (!element) return
        const measure = () => {
            if (element.clientHeight > 0) setHeight(element.clientHeight)
        }
        measure()
        const quit = also?.(element)
        const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
        observer?.observe(element)
        return () => {
            observer?.disconnect()
            quit?.()
        }
    }, [also])
    return [ref, height] as const
}
