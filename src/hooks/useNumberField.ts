import { useState } from 'react';

/**
 * The text a number field holds and the number read out of it, which is `initial` while the text
 * is empty, not a finite number, or refused by `accepts`.
 */
// [knowledge] Hold the text, not the number: a controlled input given only a number cannot be
// cleared, since backspacing through `720` stops at `7`.
export const useNumberField = (initial: number, accepts: (value: number) => boolean) => {
    const [text, setText] = useState(String(initial));
    const parsed = Number(text);
    const value =
        text.trim() !== '' && Number.isFinite(parsed) && accepts(parsed) ? parsed : initial;

    return { text, setText, value };
};
