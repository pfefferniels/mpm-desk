import { describe, expect, it } from 'vitest';
import type { DescribedPlace } from '../../fitting/transformers/description/Describe';
import { drawnAt, groundOf, nextOnset, placeOfCalls, placeOfRemark, type Reach } from './place';

const ground = { onsets: [0, 720, 1440, 2160, 3600], end: 4320 };

const reaches = new Map<string, Reach>([
    ['tempo', { from: 720, to: null }],
    ['curve', { from: 1440, to: 3600 }],
    ['style', null],
]);

describe('the place of some calls', () => {
    it('runs from the first call to the last, a call at a date reaching to the next onset', () => {
        expect(placeOfCalls(['tempo'], reaches, ground)).toEqual({ kind: 'span', from: 720, to: 1440, notes: [] });
        expect(placeOfCalls(['tempo', 'curve'], reaches, ground)).toEqual({ kind: 'span', from: 720, to: 3600, notes: [] });
    });

    it('is the whole piece where no call names a place', () => {
        expect(placeOfCalls(['style'], reaches, ground).kind).toBe('piece');
        expect(placeOfCalls([], reaches, ground).kind).toBe('piece');
        expect(placeOfCalls(['gone'], reaches, ground).kind).toBe('piece');
    });

    it('ends at the end of the piece after the last onset', () => {
        expect(nextOnset(ground, 3600)).toBe(4320);
        expect(nextOnset(ground, 100)).toBe(720);
    });

    it('reads the onsets and the end off the notes', () => {
        const notes = [
            { date: 720, duration: 720 },
            { date: 0, duration: 360 },
            { date: 720, duration: 1440 },
        ];
        expect(groundOf(notes)).toEqual({ onsets: [0, 720], end: 2160 });
    });
});

describe('the place of a remark', () => {
    const drawn: DescribedPlace = { kind: 'arrow', from: 0, to: 720, notes: ['a', 'b'] };

    it('is where the calls it points to act', () => {
        expect(placeOfRemark({ about: null, pointsTo: ['curve', 'tempo'] }, reaches, ground)).toEqual({
            kind: 'span',
            from: 720,
            to: 3600,
            notes: [],
        });
        // Where it was drawn as well, the calls it points to say where it is.
        expect(placeOfRemark({ about: drawn, pointsTo: ['curve'] }, reaches, ground)).toMatchObject({ kind: 'span', from: 1440 });
    });

    it('is where it was drawn while none of its calls names a place', () => {
        expect(placeOfRemark({ about: drawn, pointsTo: [] }, reaches, ground)).toBe(drawn);
        expect(placeOfRemark({ about: drawn, pointsTo: ['style'] }, reaches, ground)).toBe(drawn);
    });

    it('is the whole piece where it was drawn nowhere and its calls name no place', () => {
        expect(placeOfRemark({ about: null, pointsTo: ['style'] }, reaches, ground).kind).toBe('piece');
        expect(placeOfRemark({ about: null, pointsTo: [] }, reaches, ground).kind).toBe('piece');
    });
});

describe('where a remark is drawn on the describe desk', () => {
    it('is as it was drawn, wherever its calls are', () => {
        const arrow: DescribedPlace = { kind: 'arrow', from: 0, to: 720, notes: ['a', 'b'] };
        expect(drawnAt({ about: arrow, pointsTo: ['curve'] }, reaches, ground)).toBe(arrow);
    });

    it('is where its calls are where it was drawn over the whole piece, or nowhere', () => {
        const piece: DescribedPlace = { kind: 'piece', from: 0, to: 2880, notes: [] };
        expect(drawnAt({ about: piece, pointsTo: ['curve'] }, reaches, ground)).toMatchObject({ kind: 'span', from: 1440, to: 3600 });
        expect(drawnAt({ about: null, pointsTo: ['curve'] }, reaches, ground)).toMatchObject({ kind: 'span', from: 1440, to: 3600 });
        expect(drawnAt({ about: piece, pointsTo: [] }, reaches, ground)).toBe(piece);
    });
});
