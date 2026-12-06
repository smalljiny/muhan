import { describe, it, expect, beforeEach, vi } from 'vitest'
import { SPELL_NO, characterSchema, type ServerEvent } from 'shared'
import { CLERIC } from '../combat/constants.js'
import { CHARACTERS_COLLECTION } from '../world/markCharacterDirty.js'
import { castCommand, knownSpells, nameOf } from './castFixtures.testutil.js'
import { createCastHandler } from './handlers/cast.js'
import { normalizeHandlerEvents } from './router.js'
import { characterPatchSchema } from '../repo/characterRepository.js'
import {
  ACTOR,
  CHAR,
  KEY_CHARACTER,
  buildHarness,
  enterSession,
  expectNoSilentFallback,
  expireGrace,
  flushUntilSettled,
  makeCharacter,
  makeGate,
  waitUntil,
  type Harness,
} from './reconnectRevert.testutil.js'

/**
 * 완치 일일 카운터 연속성 회귀(#232 G1 c·d) — 차감한 잔여 횟수가 저장·재로드, 그리고 flush 전 재접속
 * (pending overlay) 뒤에도 이어지는지를 실 `SaveEngine`·실 `snapshotCharacter`·실 `hydrate` 경로로 고정한다.
 *
 * 시전 핸들러는 wiring이 조립한 `castDeps`를 그대로 쓰고 벽시계만 고정값으로 바꿔 끼운다(D8).
 */

/** 고정 벽시계 — 2026-12-06T03:00:00Z = Asia/Seoul 2026-12-06 12:00. */
const FIXED = Date.UTC(2026, 11, 6, 3, 0, 0) / 1000
/** 같은 KST 날의 lastReset(1시간 전) — 시전에서 리셋되지 않아 5 → 4로만 줄어야 한다. */
const SAME_DAY = FIXED - 3600

function seedCleric(h: Harness): void {
  h.docs.set(
    CHAR,
    makeCharacter({
      class: CLERIC,
      mpCurrent: 100,
      spells: knownSpells(SPELL_NO.SFHEAL),
      dailyUses: { fullHeal: { cur: 5, lastReset: SAME_DAY } },
    }),
  )
}

function castFullHeal(h: Harness): readonly ServerEvent[] {
  const handler = createCastHandler({ ...h.wiring.castDeps, wallClockSec: () => FIXED })
  return normalizeHandlerEvents(handler(castCommand(nameOf(SPELL_NO.SFHEAL)), ACTOR))
}

function liveCur(h: Harness): number | undefined {
  return h.liveRegistry.get(CHAR)?.character.dailyUses.fullHeal.cur
}

describe('완치 일일 카운터 연속성 회귀(#232)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('(G1 c) 완치 1회 → flush → 재로드하면 저장소·라이브 모두 잔여 4다', async () => {
    const h = buildHarness()
    seedCleric(h)
    h.saveEngine.start()
    await enterSession(h)

    const events = castFullHeal(h)
    expect(events[0]).toMatchObject({ type: 'magic:cast', outcome: 'restored' })
    expect(liveCur(h)).toBe(4)

    await flushUntilSettled(h, [KEY_CHARACTER])
    expect(h.docs.get(CHAR)?.dailyUses.fullHeal).toEqual({ cur: 4, lastReset: SAME_DAY })
    // 저장된 문서가 strict 스키마를 그대로 통과한다(저장 경계 형태 계약).
    expect(characterSchema.safeParse(h.docs.get(CHAR)).success).toBe(true)

    expireGrace(h)
    await flushUntilSettled(h, [KEY_CHARACTER])
    expect(h.liveRegistry.get(CHAR)).toBeUndefined()

    await enterSession(h)
    expect(h.liveRegistry.get(CHAR)?.character.dailyUses.fullHeal).toEqual({
      cur: 4,
      lastReset: SAME_DAY,
    })
    expectNoSilentFallback(h)
  })

  it('(G1 d) flush 전 재접속이면 pending overlay로 잔여 4가 이어진다(저장소는 아직 5)', async () => {
    const h = buildHarness()
    seedCleric(h)
    const writeGate = makeGate()
    h.controls.writeGates.set(CHAR, writeGate)
    h.saveEngine.start()
    await enterSession(h)

    castFullHeal(h)
    expect(liveCur(h)).toBe(4)
    // write를 게이트에 붙잡아 저장소 반영이 끝나지 않은 상태를 만든다.
    h.clock.tick()
    await waitUntil(
      () => h.characterRepo.updateById.mock.calls.some(([id]) => id === CHAR),
      '시전자 write가 in-flight로 진입',
    )

    expireGrace(h)
    expect(h.liveRegistry.get(CHAR)).toBeUndefined()

    // 진입 직전: 저장소는 시드 그대로(5), pending 스냅샷은 차감 결과(4).
    expect(h.docs.get(CHAR)?.dailyUses.fullHeal.cur).toBe(5)
    const pending = characterPatchSchema.parse(
      h.saveEngine.peekPending(CHARACTERS_COLLECTION, CHAR),
    )
    expect(pending.dailyUses?.fullHeal.cur).toBe(4)

    await enterSession(h)
    expect(liveCur(h)).toBe(4)
    expectNoSilentFallback(h)

    writeGate.open()
    await flushUntilSettled(h, [KEY_CHARACTER])
    expect(h.docs.get(CHAR)?.dailyUses.fullHeal.cur).toBe(4)
  })
})
