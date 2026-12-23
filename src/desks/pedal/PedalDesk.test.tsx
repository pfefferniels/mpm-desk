import { beforeAll, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { Alignment, type AlignedPedal } from '../../fitting/alignment'
import { createMpm, insertInstruction, type Mpm } from '../../fitting/instructions/index'
import type { PedalResidual, Residual } from '../../fitting/residual'
import type { Normalized } from 'espressivo'
import type { Call } from '../../model/Work'
import { alignedNote, identityScreenMatrix, renderDesk, type DeskOptions } from '../../test/desk'
import { PedalDesk } from './PedalDesk'

beforeAll(identityScreenMatrix)

/** A switch, a second long. */
const pedal = (type: AlignedPedal['type'], onsetMs: number): AlignedPedal => ({
    'xml:id': `${type}_${onsetMs}`,
    type,
    'milliseconds.date': onsetMs,
    'milliseconds.date.end': onsetMs + 1000,
})

/**
 * A residual that places every pedal it is given and no other, a tick to the millisecond, so a
 * switch a second long is 720 ticks.
 */
const placing = (placed: readonly AlignedPedal[]): Residual => {
    const byPedal = new Map<string, PedalResidual>(
        placed.map(pedal => {
            const tickDate = pedal['milliseconds.date']
            return [
                pedal['xml:id'],
                {
                    pedal,
                    tickDate,
                    tickDuration: 720,
                    tickTravel: [
                        { date: tickDate, ms: 0, position: 1 },
                        { date: tickDate + 720, ms: 1000, position: 0 },
                    ],
                },
            ]
        }),
    )

    return {
        of: () => undefined,
        ofPedal: pedal => byPedal.get(pedal['xml:id']),
        notes: [],
        pedals: [...byPedal.values()],
    }
}

/** An MPM carrying one movement per controller named, which is a lane each on the desk. */
const withMovements = (...controllers: string[]): Mpm => {
    const mpm = createMpm()

    controllers.forEach((controller, index) => {
        insertInstruction(mpm, 'movement', 'global', {
            id: `${controller}_down`,
            date: index * 720,
            position: 0 as Normalized,
            transitionTo: 1 as Normalized,
            controller,
        })
        insertInstruction(mpm, 'movement', 'global', {
            id: `${controller}_held`,
            date: index * 720 + 90,
            position: 1 as Normalized,
            controller,
        })
    })

    return mpm
}

/** An MPM holding the movements of one press: down, held, up and at rest, by its id. */
const writtenFor = (press: string): Mpm => {
    const mpm = createMpm()
    const move = (id: string, date: number, position: number, transitionTo?: number) =>
        insertInstruction(mpm, 'movement', 'global', {
            id: `${press}_${id}`,
            date,
            position: position as Normalized,
            ...(transitionTo !== undefined && { transitionTo: transitionTo as Normalized }),
            controller: 'sustain',
        })
    move('down', 0, 0, 1)
    move('held', 90, 1)
    move('up', 600, 1, 0)
    move('rest', 700, 0)
    return mpm
}

const mount = (
    pedals: readonly AlignedPedal[],
    mpm: Mpm,
    placed = pedals,
    options: DeskOptions = {},
) => {
    const msm = new Alignment([alignedNote('n1', 0), alignedNote('n2', 720)])
    msm.pedals = [...pedals]
    return renderDesk(PedalDesk, { msm, mpm, residual: placing(placed), ...options })
}

/** Everything the plot and its gutter have written, which is one name per lane. */
const names = () => [...document.querySelectorAll('text')].map(text => text.textContent)

describe('PedalDesk', () => {
    it('names the lane of every press it draws', () => {
        mount([pedal('sustain', 0), pedal('soft', 720)], createMpm())

        expect(names()).toContain('sustain')
        expect(names()).toContain('soft')
    })

    it('has no lane for a press the residual cannot place', () => {
        mount([pedal('sustain', 0), pedal('soft', 720)], createMpm(), [pedal('sustain', 0)])

        expect(names()).toContain('sustain')
        expect(names()).not.toContain('soft')
    })

    it('names each controller the MPM has movements for', () => {
        mount([], withMovements('sustain', 'soft'))

        expect(names()).toEqual(expect.arrayContaining(['sustain', 'soft', 'ticks']))
    })

    it('draws the presses and the movements of a pedal in one lane, sustain over soft', () => {
        // The MPM mentions soft first; the lanes must still stack sustain on top.
        mount([pedal('sustain', 0), pedal('soft', 720)], withMovements('soft', 'sustain'))
        const top = (selector: string) =>
            Number(/translate\(0, (\d+)\)/.exec(
                document.querySelector(selector)?.getAttribute('transform') ?? '',
            )?.[1])

        expect(top('g.controller_sustain')).toBeLessThan(top('g.controller_soft'))
        expect(names().filter(name => name === 'sustain' || name === 'soft')).toEqual(['sustain', 'soft'])
        for (const [type, press] of [['sustain', 'sustain_0'], ['soft', 'soft_720']]) {
            const lane = document.querySelector(`g.controller_${type}`)!
            expect(lane.querySelectorAll('g.movementSegment')).toHaveLength(2)
            expect([...lane.querySelectorAll('[data-line]')].map(line => line.getAttribute('data-line'))).toEqual([press])
        }
    })

    it('leaves the area of a written press to its movements, and the press its line', () => {
        const { addCall } = mount([pedal('sustain', 0), pedal('sustain', 2000)], writtenFor('sustain_0'))

        expect(document.querySelector('rect[data-press="sustain_0"]')).toBeNull()
        expect(document.querySelector('rect[data-press="sustain_2000"]')).not.toBeNull()

        fireEvent.click(document.querySelector('polyline[data-press="sustain_0"]')!)
        expect(addCall.mock.calls[0][0].options).toEqual({ pedal: 'sustain_0' })
    })

    it('draws each press as the line it recorded, at rest along the rail of its lane', () => {
        // 720 ticks at a tenth of a pixel each, in a lane sixty tall.
        mount([pedal('sustain', 0)], createMpm())

        expect(document.querySelector('polyline[data-line="sustain_0"]')?.getAttribute('points'))
            .toBe('0,0 0,60 72,60 72,0')
    })

    it('writes the line of the press that was clicked, and nothing else', () => {
        const { addCall } = mount([pedal('sustain', 0), pedal('soft', 720)], createMpm())

        fireEvent.click(document.querySelector('[data-press="sustain_0"]')!)

        expect(addCall).toHaveBeenCalledOnce()
        expect(addCall.mock.calls[0][0].options).toEqual({ pedal: 'sustain_0' })
    })

    // A movement lasts until the next one (issue #33).
    it('holds the last movement of a lane to the end of the piece', () => {
        mount([], withMovements('sustain'))

        expect(document.querySelectorAll('g.movementSegment')).toHaveLength(2)
    })

    it('keeps the names out of the scroller, so they hold still', () => {
        mount([pedal('sustain', 0)], withMovements('sustain'))
        const scroller = document.querySelector('[style*="overflow-x"]')

        expect(scroller).not.toBeNull()
        expect([...scroller!.querySelectorAll('text')].map(text => text.textContent))
            .not.toContain('sustain')
    })

    it('writes nothing on a click in the viewer, where a press is no target', () => {
        const { addCall } = mount([pedal('sustain', 0)], createMpm(), undefined, {
            editable: false,
        })
        const press = document.querySelector('[data-press="sustain_0"]')!

        fireEvent.click(press)

        expect(addCall).not.toHaveBeenCalled()
        expect(press).not.toHaveStyle({ cursor: 'pointer' })
    })

    it('marks the press a selected call was fitted to, in the editor and the viewer', () => {
        for (const editable of [true, false]) {
            mount([pedal('sustain', 0), pedal('soft', 720)], createMpm(), undefined, {
                editable,
                outcomes: [
                    { id: 'pedal call', elements: [], range: { from: 0, to: 720 }, evidence: ['sustain_0'] },
                ],
                active: new Set(['pedal call']),
            })

            expect([...document.querySelectorAll('g.pedalPress[data-evidence]')].map(press =>
                press.getAttribute('data-id'),
            )).toEqual(['pedalPress_sustain_0'])
            cleanup()
        }
    })

    it('marks no press with no call selected', () => {
        mount([pedal('sustain', 0)], createMpm())
        expect(document.querySelectorAll('[data-evidence]')).toHaveLength(0)
    })
})

describe('PedalDesk, guiding a press', () => {
    /** The first lane's rail, and how far below it a full pedal is. */
    const RAIL = 8
    const FULL = 60
    const at = (date: number, position: number) => ({ clientX: date * 0.1, clientY: RAIL + position * FULL })

    const guideMode = () => act(() => {
        screen.getByRole('button', { name: 'Guide' }).click()
    })
    const pick = (id: string) => fireEvent.click(document.querySelector(`[data-press="${id}"]`)!)
    const surface = () => document.querySelector('[data-draft-surface]')!
    const drafted = () => [...document.querySelectorAll('[data-draft-guide]')].map(handle => [
        Number(handle.getAttribute('data-draft-guide')),
        Number(handle.getAttribute('cy')) / FULL,
    ])
    const apply = () => act(() => {
        screen.getByRole('button', { name: 'Apply' }).click()
    })

    it('pencils guides into the lane of the press picked, and Apply writes the curve through them', () => {
        const { addCall } = mount([pedal('sustain', 0), pedal('soft', 720)], createMpm())

        guideMode()
        pick('sustain_0')
        for (const [date, position] of [[-100, 0], [100, 1], [600, 1], [800, 0]] as const) {
            fireEvent.click(surface(), at(date, position))
        }
        expect(drafted()).toEqual([[-100, 0], [100, 1], [600, 1], [800, 0]])
        apply()

        expect(addCall).toHaveBeenCalledOnce()
        expect(addCall.mock.calls[0][0].options).toEqual({
            pedal: 'sustain_0',
            guides: new Map([[-100, 0], [100, 1], [600, 1], [800, 0]]),
        })
        expect(document.querySelector('.draftGuides')).toBeNull()
    })

    it('switches Trace and Guide on G, and lets go of the press picked on Escape', () => {
        mount([pedal('sustain', 0)], createMpm())
        const key = (key: string, code: string) => fireEvent.keyDown(document, { key, code })

        key('g', 'KeyG')
        expect(screen.getByRole('button', { name: 'Guide' })).toHaveAttribute('aria-pressed', 'true')
        pick('sustain_0')
        expect(document.querySelector('.draftGuides')).not.toBeNull()

        key('Escape', 'Escape')
        expect(document.querySelector('.draftGuides')).toBeNull()

        key('g', 'KeyG')
        expect(screen.getByRole('button', { name: 'Trace' })).toHaveAttribute('aria-pressed', 'true')
    })

    it('writes nothing on a click in Guide mode, which picks the press', () => {
        const { addCall } = mount([pedal('sustain', 0)], createMpm())

        guideMode()
        pick('sustain_0')

        expect(addCall).not.toHaveBeenCalled()
        expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled()
    })

    it('starts from the guides the press has, and Apply replaces the call that has them', () => {
        const guided: Call = {
            id: 'guided',
            name: 'InsertPedal',
            options: { pedal: 'sustain_0', guides: new Map([[0, 0], [90, 0.8], [700, 0]]) },
        }
        const desk = mount([pedal('sustain', 0)], createMpm(), undefined, { calls: [guided] })

        guideMode()
        pick('sustain_0')
        expect(drafted()).toEqual([[0, 0], [90, 0.8], [700, 0]])
        apply()

        expect(desk.addCall).toHaveBeenCalledOnce()
        expect(desk.addCall.mock.calls[0][1]).toEqual(['guided'])
        expect(desk.onRemoveCalls).not.toHaveBeenCalled()
    })

    it('starts a press that has no guides from where its movements turn', () => {
        // Down over 90 ticks, held, and up again from 600 to 700: what a trace or a ramp writes.
        mount([pedal('sustain', 0)], writtenFor('sustain_0'))

        guideMode()
        pick('sustain_0')

        expect(drafted()).toEqual([[0, 0], [90, 1], [600, 1], [700, 0]])
    })

    it('picks a written press by its box, and with one picked the others of its lane by their line', () => {
        mount([pedal('sustain', 0), pedal('sustain', 2000)], writtenFor('sustain_0'))

        guideMode()
        fireEvent.click(document.querySelector('rect[data-press="sustain_0"]')!)
        expect(document.querySelector('.draftGuides')).toHaveAttribute('data-press', 'guiding_sustain_0')
        // The rest of the lane takes guides, wherever they fall.
        expect(document.querySelectorAll('rect[data-press]')).toHaveLength(0)

        fireEvent.click(document.querySelector('polyline[data-press="sustain_2000"]')!)
        expect(document.querySelector('.draftGuides')).toHaveAttribute('data-press', 'guiding_sustain_2000')
    })

    it('drags a guide to where it is to go, and Alt+Shift+click takes one away', () => {
        mount([pedal('sustain', 0)], createMpm())

        guideMode()
        pick('sustain_0')
        fireEvent.click(surface(), at(0, 0))
        fireEvent.click(surface(), at(200, 1))
        const handle = document.querySelector<SVGCircleElement>('[data-draft-guide="200"]')!
        const svg = handle.ownerSVGElement!

        fireEvent.mouseDown(handle)
        fireEvent.mouseMove(svg, at(300, 0.5))
        fireEvent.mouseUp(svg)
        expect(drafted()).toEqual([[0, 0], [300, 0.5]])

        fireEvent.click(document.querySelector('[data-draft-guide="300"]')!, { altKey: true, shiftKey: true })
        expect(drafted()).toEqual([[0, 0]])
    })

    it('replaces the call a press had when its line is written in Trace mode too', () => {
        const ramp: Call = {
            id: 'ramp',
            name: 'InsertPedal',
            options: { pedal: 'sustain_0', start: -100, duration: 200, direction: 'down' },
        }
        const desk = mount([pedal('sustain', 0)], createMpm(), undefined, { calls: [ramp] })

        pick('sustain_0')

        expect(desk.addCall.mock.calls[0][1]).toEqual(['ramp'])
        expect(desk.addCall.mock.calls[0][0].options).toEqual({ pedal: 'sustain_0' })
    })

    it('draws the guides a call states on its lane, in the viewer too, and those of a selected call in its colour', () => {
        const guided: Call = {
            id: 'guided',
            name: 'InsertPedal',
            options: { pedal: 'sustain_0', guides: new Map([[0, 0], [100, 1]]) },
        }
        mount([pedal('sustain', 0)], withMovements('sustain'), undefined, {
            editable: false,
            calls: [guided],
            active: new Set(['guided']),
        })

        const crosses = [...document.querySelectorAll('[data-guide]')]
        expect(crosses.map(cross => cross.getAttribute('data-guide'))).toEqual(['guided@0', 'guided@100'])
        expect(crosses.map(cross => [cross.getAttribute('x'), cross.getAttribute('y')])).toEqual([['0', '0'], ['10', '60']])
        expect(crosses[0]).toHaveAttribute('fill', 'orange')
    })
})
