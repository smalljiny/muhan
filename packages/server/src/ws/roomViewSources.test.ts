import { describe, expect, it, vi } from 'vitest'
import { SPELL_NO, type Character, type ObjectInstance } from 'shared'
import { composeCharacterFlags } from '../character/flags.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { F_SET, OLIGHT, PLIGHT } from '../world/hexFlags.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { createRoomViewSources } from './roomViewSources.js'

const EMPTY_HEX = '0000000000000000'
const OLIGHT_HEX = F_SET(EMPTY_HEX, OLIGHT)
const PLIGHT_HEX = F_SET(EMPTY_HEX, PLIGHT)

function setup(
  entries: { character: Character; inventory?: readonly ObjectInstance[] }[] = [],
  options: { now?: () => number; currentHour?: () => number } = {},
) {
  const liveRegistry = createLiveCharacterRegistry()
  for (const entry of entries) {
    liveRegistry.register({ character: entry.character, inventory: entry.inventory ?? [] })
  }
  const sources = createRoomViewSources({
    liveRegistry,
    now: options.now ?? (() => 1000),
    currentHour: options.currentHour ?? (() => 12),
    worldMap: undefined,
    resolveRoom: () => undefined,
  })
  return { liveRegistry, sources }
}

describe('createRoomViewSources', () => {
  describe('resolveCharacterName (옮기기 전 정의와 같은 값)', () => {
    it('등록된 캐릭터의 이름을 낸다', () => {
      const { sources } = setup([{ character: makeCharacter({ _id: 'c1', name: '가나' }) }])
      expect(sources.resolveCharacterName('c1')).toBe('가나')
    })

    it('미등록이면 undefined', () => {
      const { sources } = setup()
      expect(sources.resolveCharacterName('ghost')).toBeUndefined()
    })
  })

  describe('resolveActorFlags (옮기기 전 정의와 같은 값)', () => {
    it('미등록이면 빈 문자열', () => {
      const { sources } = setup()
      expect(sources.resolveActorFlags('ghost')).toBe('')
    })

    it('등록된 캐릭터는 composeCharacterFlags(character, now())와 같다', () => {
      const character = makeCharacter({
        _id: 'c1',
        buffs: { [String(SPELL_NO.SLIGHT)]: { until: 2000 } },
      })
      const { sources } = setup([{ character }], { now: () => 1000 })
      expect(sources.resolveActorFlags('c1')).not.toBe(EMPTY_HEX)
      expect(sources.resolveActorFlags('c1')).toBe(composeCharacterFlags(character, 1000))
    })
  })

  describe('resolveSightTraits', () => {
    it('미등록이면 넘겨받은 flags와 무관하게 { race: 0, charClass: 0, hasLight: false }', () => {
      const { sources } = setup()
      for (const flags of ['', PLIGHT_HEX]) {
        expect(sources.resolveSightTraits('ghost', flags)).toEqual({
          race: 0,
          charClass: 0,
          hasLight: false,
        })
      }
    })

    it('넘겨받은 flags의 PLIGHT 비트로 hasLight를 정하고 직접 합성하지 않는다', () => {
      const now = vi.fn(() => 1000)
      const lit = makeCharacter({
        _id: 'lit',
        buffs: { [String(SPELL_NO.SLIGHT)]: { until: 2000 } },
      })
      const { sources } = setup([{ character: lit }, { character: makeCharacter({ _id: 'c1' }) }], {
        now,
      })
      expect(sources.resolveSightTraits('c1', PLIGHT_HEX).hasLight).toBe(true)
      expect(sources.resolveSightTraits('lit', EMPTY_HEX).hasLight).toBe(false)
      expect(now).not.toHaveBeenCalled()
    })

    it('라이브 문서의 race·class를 싣는다(빛 없음)', () => {
      const { sources } = setup([{ character: makeCharacter({ _id: 'c1', race: 3, class: 9 }) }])
      expect(sources.resolveSightTraits('c1', EMPTY_HEX)).toEqual({
        race: 3,
        charClass: 9,
        hasLight: false,
      })
    })

    it('착용한 OLIGHT 물건이 있으면 hasLight: true', () => {
      const { sources } = setup([
        {
          character: makeCharacter({ _id: 'c1' }),
          inventory: [makeObjectInstance({ flags: OLIGHT_HEX, type: 5, equipped: true })],
        },
      ])
      expect(sources.resolveSightTraits('c1', EMPTY_HEX).hasLight).toBe(true)
    })

    it('미착용 OLIGHT 물건만 있으면 hasLight: false', () => {
      const { sources } = setup([
        {
          character: makeCharacter({ _id: 'c1' }),
          inventory: [makeObjectInstance({ flags: OLIGHT_HEX, type: 5, equipped: false })],
        },
      ])
      expect(sources.resolveSightTraits('c1', EMPTY_HEX).hasLight).toBe(false)
    })

    it('발광 버프(SLIGHT → PLIGHT)가 활성이면 hasLight: true', () => {
      const character = makeCharacter({
        _id: 'c1',
        buffs: { [String(SPELL_NO.SLIGHT)]: { until: 2000 } },
      })
      const { sources } = setup([{ character }], { now: () => 1000 })
      expect(sources.resolveSightTraits('c1', sources.resolveActorFlags('c1')).hasLight).toBe(true)
    })

    it('같은 버프가 만료된 시각이면 hasLight: false', () => {
      let tick = 1000
      const character = makeCharacter({
        _id: 'c1',
        buffs: { [String(SPELL_NO.SLIGHT)]: { until: 2000 } },
      })
      const { sources } = setup([{ character }], { now: () => tick })
      expect(sources.resolveSightTraits('c1', sources.resolveActorFlags('c1')).hasLight).toBe(true)
      tick = 2001
      expect(sources.resolveSightTraits('c1', sources.resolveActorFlags('c1')).hasLight).toBe(false)
    })
  })

  describe('currentHour', () => {
    it('주입한 함수를 매 호출 다시 부른다', () => {
      let hour = 3
      const { sources } = setup([], { currentHour: () => hour })
      expect(sources.currentHour()).toBe(3)
      hour = 22
      expect(sources.currentHour()).toBe(22)
    })
  })
})
