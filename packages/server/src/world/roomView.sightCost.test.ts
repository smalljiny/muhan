import { describe, expect, it, vi } from 'vitest'
import { SPELL_NO } from 'shared'
import { CARETAKER, DM } from '../combat/constants.js'
import { DWARF, ELF } from '../items/flags.js'
import { createRoomViewSources } from '../ws/roomViewSources.js'
import { makeCharacter } from './characterFixtures.testutil.js'
import { PBLIND, PDINVI, PHIDDN, PINVIS } from './hexFlags.js'
import { createLiveCharacterRegistry } from './liveCharacterRegistry.js'
import { flagsHex, makeRoom, makeRoomViewSources, roomFlags } from './roomFixtures.testutil.js'
import { RDARKR } from './roomFlags.js'
import type { SightTraits } from './roomSight.js'
import { createRoomViewProjector } from './roomView.js'

/**
 * 방 뷰 시야 계산 비용(어두운 방 비용 스펙 §3.1·§3.2) — 한 투영기(한 전송) 안에서 캐릭터마다 P-flag를 한 번만
 * 합성하고, 결과에 쓰이지 않는 시야 특성과 점유자 빛을 구하지 않는다. 보이는 내용은 `roomSight.order.test.ts`와
 * `roomView.property.test.ts`가 고정한다.
 */

const NO_LIGHT: SightTraits = { race: 0, charClass: 0, hasLight: false }

const darkRoom = (...occupants: string[]) =>
  makeRoom({ flags: roomFlags(RDARKR), occupants: new Set(occupants) })

/** id별 P-flag·시야 특성을 내고 호출을 세는 입력 묶음. 표에 없으면 flags 없음·빛 없음이다. */
function countingSources(
  flagsById: Readonly<Record<string, string>> = {},
  traitsById: Readonly<Record<string, SightTraits>> = {},
) {
  const resolveActorFlags = vi.fn((id: string) => flagsById[id] ?? '')
  const resolveSightTraits = vi.fn((id: string, _flags: string) => traitsById[id] ?? NO_LIGHT)
  return {
    resolveActorFlags,
    resolveSightTraits,
    sources: makeRoomViewSources({ resolveActorFlags, resolveSightTraits }),
  }
}

const idsOf = (fn: { mock: { calls: readonly (readonly unknown[])[] } }): unknown[] =>
  fn.mock.calls.map(([id]) => id).sort()

describe('createRoomViewProjector — 시야 계산 횟수', () => {
  it('어두운 방에서 모든 관찰자의 뷰를 만들어도 P-flag는 캐릭터마다 한 번 구하고 시야 특성이 그 값을 받는다', () => {
    const flagsById = {
      a: flagsHex(PHIDDN),
      b: flagsHex(PINVIS),
      c: flagsHex(PDINVI),
    }
    const { sources, resolveActorFlags, resolveSightTraits } = countingSources(flagsById)
    const project = createRoomViewProjector(darkRoom('a', 'b', 'c'), sources)

    for (const id of ['a', 'b', 'c']) expect(project(id).obscured).toBe('dark')

    expect(idsOf(resolveActorFlags)).toEqual(['a', 'b', 'c'])
    expect([...resolveSightTraits.mock.calls].sort()).toEqual(Object.entries(flagsById))
  })

  it('실명 관찰자만 있으면 시야 특성을 구하지 않는다', () => {
    const blind = flagsHex(PBLIND)
    const { sources, resolveSightTraits } = countingSources({ p: blind, q: blind })
    const project = createRoomViewProjector(darkRoom('p', 'q', 'x'), sources)

    for (const id of ['p', 'q']) expect(project(id).obscured).toBe('blind')

    expect(resolveSightTraits).not.toHaveBeenCalled()
  })

  it('실명 점유자의 시야 특성은 다른 관찰자의 빛 판정이 필요로 하면 구한다', () => {
    const { sources, resolveSightTraits } = countingSources(
      { p: flagsHex(PBLIND) },
      { p: { ...NO_LIGHT, hasLight: true } },
    )
    const project = createRoomViewProjector(darkRoom('p', 'a'), sources)

    expect(project('p').obscured).toBe('blind')
    expect(project('a').obscured).toBeUndefined()

    expect(idsOf(resolveSightTraits)).toEqual(['a', 'p'])
  })

  it.each([
    ['엘프', { ...NO_LIGHT, race: ELF }],
    ['드워프', { ...NO_LIGHT, race: DWARF }],
    ['초인', { ...NO_LIGHT, charClass: CARETAKER }],
    ['DM', { ...NO_LIGHT, charClass: DM }],
  ])('어둠을 보는 관찰자(%s)만 있으면 다른 점유자의 시야 특성을 구하지 않는다', (_name, traits) => {
    const { sources, resolveSightTraits } = countingSources({}, { me: traits })
    const project = createRoomViewProjector(darkRoom('a', 'me', 'b'), sources)

    expect(project('me').obscured).toBeUndefined()

    expect(idsOf(resolveSightTraits)).toEqual(['me'])
  })

  it('본인 빛이 있는 관찰자만 있으면 다른 점유자의 시야 특성을 구하지 않는다', () => {
    const { sources, resolveSightTraits } = countingSources(
      {},
      { me: { ...NO_LIGHT, hasLight: true } },
    )

    expect(createRoomViewProjector(darkRoom('a', 'me'), sources)('me').obscured).toBeUndefined()

    expect(idsOf(resolveSightTraits)).toEqual(['me'])
  })

  it('밝은 방에서는 아무의 시야 특성도 구하지 않는다', () => {
    const { sources, resolveSightTraits } = countingSources({ p: flagsHex(PBLIND) })
    const project = createRoomViewProjector(
      makeRoom({ occupants: new Set(['a', 'p', 'b']) }),
      sources,
    )

    for (const id of ['a', 'p', 'b']) project(id)

    expect(resolveSightTraits).not.toHaveBeenCalled()
  })

  it('시야 특성 해석이 던져도 실명 관찰자는 가려진 뷰를 받는다(D2)', () => {
    const sources = makeRoomViewSources({
      resolveActorFlags: () => flagsHex(PBLIND),
      resolveSightTraits: () => {
        throw new Error('시야 특성 실패')
      },
    })

    expect(createRoomViewProjector(darkRoom('me'), sources)('me').obscured).toBe('blind')
  })

  it('관찰자 본인의 P-flag 합성이 던지면 그 관찰자 호출이 던진다(D2)', () => {
    const sources = makeRoomViewSources({
      resolveActorFlags: () => {
        throw new Error('flags 실패')
      },
    })

    expect(() => createRoomViewProjector(darkRoom('me'), sources)('me')).toThrow('flags 실패')
  })

  it('다른 점유자의 시야 특성이 던져도 엘프 관찰자는 방을 본다(D2)', () => {
    const sources = makeRoomViewSources({
      resolveSightTraits: (id) => {
        if (id === 'x') throw new Error('시야 특성 실패')
        return { ...NO_LIGHT, race: ELF }
      },
    })

    expect(createRoomViewProjector(darkRoom('me', 'x'), sources)('me').obscured).toBeUndefined()
  })

  it('다른 점유자의 빛을 봐야 하는 관찰자는 그 P-flag 합성이 던지면 던지고, 실패를 기억하지 않는다', () => {
    let failing = true
    const sources = makeRoomViewSources({
      resolveActorFlags: (id) => {
        if (id === 'x' && failing) throw new Error('flags 실패')
        return ''
      },
      resolveSightTraits: (id) => ({ ...NO_LIGHT, hasLight: id === 'x' }),
    })
    const project = createRoomViewProjector(darkRoom('me', 'x'), sources)

    expect(() => project('me')).toThrow('flags 실패')
    failing = false
    expect(project('me').obscured).toBeUndefined()
  })
})

describe('createRoomViewSources와 투영기를 이은 시계 호출', () => {
  /** 실제 리졸버를 조립한 어두운 방. `now` 호출 수가 P-flag 합성 수다. */
  function assembled(characters: readonly ReturnType<typeof makeCharacter>[]) {
    const liveRegistry = createLiveCharacterRegistry()
    for (const character of characters) liveRegistry.register({ character, inventory: [] })
    const now = vi.fn(() => 1000)
    const sources = createRoomViewSources({
      liveRegistry,
      now,
      currentHour: () => 12,
      worldMap: undefined,
      resolveRoom: () => undefined,
    })
    const ids = characters.map((character) => character._id)
    return { ids, now, project: createRoomViewProjector(darkRoom(...ids), sources) }
  }

  it('빛이 없으면 캐릭터마다 한 번 부른다', () => {
    const { ids, now, project } = assembled(
      ['a', 'b', 'c'].map((_id) => makeCharacter({ _id, race: 0, class: 4 })),
    )

    for (const id of ids) expect(project(id).obscured).toBe('dark')

    expect(now).toHaveBeenCalledTimes(ids.length)
  })

  it('발광 주문을 받은 점유자가 있어 모두 보여도 캐릭터마다 한 번 부른다', () => {
    const buffs = { [String(SPELL_NO.SLIGHT)]: { until: 2000 } }
    const { ids, now, project } = assembled([
      makeCharacter({ _id: 'a', race: 0, class: 4 }),
      makeCharacter({ _id: 'elf', race: ELF, class: 4 }),
      makeCharacter({ _id: 'torch', race: 0, class: 4, buffs }),
    ])

    for (const id of ids) {
      const view = project(id)
      expect(view.obscured).toBeUndefined()
      expect(view.occupants.map((occupant) => occupant.characterId).sort()).toEqual(ids)
    }

    expect(now).toHaveBeenCalledTimes(ids.length)
  })
})
