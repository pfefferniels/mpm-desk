import { useCallback, useLayoutEffect, useRef, useState } from "react"

/** The least a plot is given, so that a short window scrolls the page rather than squash it. */
const LEAST = 320

/** Where nothing can be measured, as in the tests, which have no layout. */
const UNMEASURED = 600

/**
 * How much of the window is left from where an element begins to its foot, less the remarks
 * under the desk (`RemarkLane`): what a plot fills under the bars and over the remarks.
 *
 * Measured rather than written as a `calc` of the bars' heights: the bar wraps to more rows in a
 * narrow window and the remarks under the desk come and go, so a constant is right only sometimes,
 * and wrong by a pixel it is a scrollbar down the whole page. Measured again when the window is
 * resized, and when anything on the page changes size, as the remarks do when they are shown.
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
            const remarks = document.querySelector<HTMLElement>('[data-remark-lane]')?.offsetHeight ?? 0
            // No layout, no foot: the tests keep the default.
            if (foot > 0) setHeight(Math.max(LEAST, Math.floor(foot - top - remarks)))
        }
        measure()
        window.addEventListener('resize', measure)
        // The page's own height follows this one, and measuring again then finds the same top and
        // sets the same height, which React lets pass.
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
