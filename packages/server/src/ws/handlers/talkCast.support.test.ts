import { bonusOf, SPELL_NO } from 'shared'
import { describe, expect, it, vi } from 'vitest'
import { ASSASSIN } from '../../combat/constants.js'
import { maxRollRng } from '../../combat/dice.testutil.js'
import { grantPoison, INDEFINITE_UNTIL, isPoisonActive } from '../../combat/statusEffects.js'
import { F_ISSET, PPOISN } from '../../world/hexFlags.js'
import { NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { NOW } from './attack.testutil.js'
import {
  APOLOGY,
  monster,
  NO_OUTPUT,
  player,
  PLAYER_ID,
  setupTalkCast,
} from './talkCast.testutil.js'

/** 대화 주문 실행기 — 지원 주문·사과·적대 거부(monster-talk-cast §3.3·§3.5·D7). */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const poisoned = () => grantPoison(player(), INDEFINITE_UNTIL, 10)

/** 대상에 아무것도 쓰거나 보내지 않았다. */
function expectUntouched(h: ReturnType<typeof setupTalkCast>, before = h.characterOf()): void {
  expect(h.characterOf()).toBe(before)
  expect(h.markCharacterDirty).not.toHaveBeenCalled()
  expect(h.sendToCharacter).not.toHaveBeenCalled()
}

describe('executeTalkCast — 지원 주문', () => {
  it('해독이 플레이어의 중독을 풀고 한 번 마킹한 뒤 stats를 보낸다', () => {
    const h = setupTalkCast({ creature: monster(['해독']), character: poisoned() })
    const outcome = h.cast('해독')

    const effect = { kind: 'cure', status: 'poison' }
    expect(outcome).toEqual({
      actor: { kind: 'cast', spellName: '해독', result: { kind: 'support', effect } },
      seen: { kind: 'cast', spellName: '해독', result: { kind: 'support' } },
      trailing: [],
    })
    expect(isPoisonActive(h.characterOf(), NOW)).toBe(false)
    expect(F_ISSET(h.stateOf().flags, PPOISN)).toBe(false)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(PLAYER_ID, h.characterOf())
    expect(h.sentTypes()).toEqual(['character:stats'])
    expect(h.creature.mpcur).toBe(94)
  })

  it('원기회복은 ASSASSIN 시전자면 spell_fail을 한 번 굴린 뒤 신앙 보너스로 회복한다', () => {
    const creature = monster(['원기회복'], { class: ASSASSIN, intelligence: 10, piety: 25 })
    const h = setupTalkCast({ creature, character: player({ hpCurrent: 10 }) })
    const outcome = h.cast('원기회복')

    const amount = bonusOf(25) + 2
    expect(bonusOf(25)).toBeGreaterThan(bonusOf(10))
    expect(outcome.actor).toEqual({
      kind: 'cast',
      spellName: '원기회복',
      result: { kind: 'support', effect: { kind: 'heal', amount } },
    })
    expect(h.rng.mock.calls.filter(([, max]) => max === 100)).toHaveLength(1)
    expect(h.characterOf().hpCurrent).toBe(10 + amount)
    expect(h.stateOf().hpCurrent).toBe(10 + amount)
  })

  it('spell_fail에 실패하면 도력만 쓰고 출력도 사과도 없다', () => {
    const creature = monster(['원기회복'], { class: ASSASSIN })
    const h = setupTalkCast({ creature, rng: maxRollRng })
    const before = h.characterOf()
    expect(h.cast('원기회복')).toEqual(NO_OUTPUT)
    expect(creature.mpcur).toBe(96)
    expectUntouched(h, before)
  })
})

describe('executeTalkCast — 사과와 거부', () => {
  const INVISIBLE = { buffs: { [String(SPELL_NO.SINVIS)]: { until: NOW + 100 } } }

  it.each([
    ['직업 게이트(회복, class 0)', '회복', monster(['회복']), player()],
    ['배우지 않은 주문', '해독', monster(['회복']), player()],
    ['도력 부족', '해독', monster(['해독'], { mpcur: 5 }), player()],
    ['투명한 대상을 못 봄', '해독', monster(['해독'], { flags: NO_FLAGS }), player(INVISIBLE)],
  ])('%s → 사과하고 아무것도 바꾸지 않는다', (_name, spell, creature, character) => {
    const mpBefore = creature.mpcur
    const h = setupTalkCast({ creature, character })
    const before = h.characterOf()
    expect(h.cast(spell)).toEqual(APOLOGY)
    expect(creature.mpcur).toBe(mpBefore)
    expectUntouched(h, before)
  })

  it('적 목록에 있으면 비공격 주문을 거부하고 도력을 쓰지 않는다', () => {
    const creature = monster(['해독'], { enemies: [PLAYER_ID] })
    const h = setupTalkCast({ creature, character: poisoned() })
    const before = h.characterOf()
    expect(h.cast('해독')).toEqual({ actor: { kind: 'castRefused' }, trailing: [] })
    expect(creature.mpcur).toBe(100)
    expectUntouched(h, before)
  })
})
