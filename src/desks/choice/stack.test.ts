import { describe, expect, it } from 'vitest'
import { BRACE, BRACE_GAP, HALO, braceRoom } from './stack'

describe('braceRoom', () => {
    it('gives a stack with nothing before it a whole brace', () => {
        expect(braceRoom(100, -Infinity)).toBe(BRACE)
    })

    it('narrows the brace to the room left after the stack before', () => {
        expect(braceRoom(100, 100 - BRACE_GAP - HALO - 5)).toBe(5)
    })

    it('leaves the brace out where too little room is left for one to read as a brace', () => {
        expect(braceRoom(100, 100 - BRACE_GAP - HALO - 3)).toBe(0)
        expect(braceRoom(100, 120)).toBe(0)
    })
})
