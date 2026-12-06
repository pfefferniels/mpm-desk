import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { light, quoted } from './light';

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
});

describe('lighting what sounds', () => {
    it('lights the marks of a note for a moment, and only under the plots', () => {
        document.body.innerHTML = `
            <div id="plots"><svg><rect data-id="n1" data-source="a"></rect><rect data-id="n1" data-source="b"></rect></svg></div>
            <rect data-id="n1" data-source="a"></rect>`;
        const plots = document.getElementById('plots');
        light(plots, `[data-id="${quoted('n1')}"][data-source="${quoted('a')}"]`);

        expect(document.querySelectorAll('.note-playing')).toHaveLength(1);
        expect(plots?.querySelector('.note-playing')?.getAttribute('data-source')).toBe('a');
        vi.advanceTimersByTime(500);
        expect(document.querySelectorAll('.note-playing')).toHaveLength(0);
    });

    it('finds an id that would break the selector it is written into', () => {
        document.body.innerHTML = `<div id="plots"><rect data-id='a"b'></rect></div>`;
        light(document.getElementById('plots'), `[data-id="${quoted('a"b')}"]`);
        expect(document.querySelectorAll('.note-playing')).toHaveLength(1);
    });
});
