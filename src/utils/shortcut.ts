/** How a keyboard shortcut is spelled where a tooltip names one, resolving `mod+` as bound. */
// [knowledge] Keep the platform test identical to `react-hotkeys-hook`'s own, so that a hint
// always matches its binding.
const isApple =
    /mac/i.test(navigator.userAgent) && !/iphone|ipad|ipod/i.test(navigator.userAgent);

/** What `mod+` means here. Note the trailing `+`: the Apple glyphs are written without one. */
const modLabel = isApple ? '⌘' : 'Ctrl+';

const shiftLabel = isApple ? '⇧' : 'Shift+';

/**
 * `shortcut('S')` ⇒ `⌘S` or `Ctrl+S`; `shortcut('Z', true)` ⇒ `⇧⌘Z` or `Ctrl+Shift+Z`, each in
 * its platform's modifier order.
 */
export const shortcut = (key: string, shift?: boolean) =>
    shift
        ? isApple
            ? `${shiftLabel}${modLabel}${key}`
            : `${modLabel}${shiftLabel}${key}`
        : `${modLabel}${key}`;
