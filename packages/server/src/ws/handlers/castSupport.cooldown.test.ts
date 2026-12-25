import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SPELL_NO } from 'shared'
import { NOW, run } from './attack.testutil.js'
import { castCommand, nameOf } from '../castFixtures.testutil.js'
import type { CastHarness } from './cast.testutil.js'
import { CASTER_ID, ally, castSetup, resolveCharacterName } from './castSupport.testutil.js'

/**
 * 지원 CAST 래퍼의 대기시간 기록 규칙 — 실행기가 `succeeded`를 돌려줄 때만 `stampSpellCooldown`을 부른다.
 * 시전자 재조회(실행기 4단계) 실패는 succeeded=false라 효과가 대상에 반영됐더라도 대기시간을 걸지 않는다
 * (공격 실행기와 같은 규칙, `ws/stampSpellCooldown.ts`).
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

/** n번째 `liveRegistry.get(characterId)`만 undefined를 돌려주게 한다. */
function failNthLookup(h: CastHarness, characterId: string, n: number): void {
  h.liveGet.mockRestore()
  const original = h.liveRegistry.get
  let count = 0
  vi.spyOn(h.liveRegistry, 'get').mockImplementation((id) => {
    if (id === characterId && ++count === n) return undefined
    return original.call(h.liveRegistry, id)
  })
}

describe('지원 시전 — 시전자 재조회 실패와 대기시간', () => {
  it('restored 뒤 마지막 시전자 재조회에 실패하면 nextCastAt이 바뀌지 않는다', () => {
    const h = castSetup({
      others: [ally()],
      resolveCharacterName,
      carry: {
        hpCurrent: 10,
        mpCurrent: 50,
        nextAttackAt: 0,
        nextCastAt: NOW - 1,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      },
    })
    // 시전자 조회: 1회 핸들러 진입, 2회 시전자 반영, 3회 최종 재조회.
    failNthLookup(h, CASTER_ID, 3)

    const events = run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { target: '조력자' }))

    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(NOW - 1)
  })
})
