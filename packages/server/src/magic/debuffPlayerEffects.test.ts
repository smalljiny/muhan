import { describe, it, expect } from 'vitest'
import { DM, MAGE, SUB_DM } from '../combat/constants.js'
import { INDEFINITE_UNTIL } from '../combat/statusEffects.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { applyDebuffToPlayer } from './debuffPlayerEffects.js'

/**
 * applyDebuffToPlayer — 사람 대상 디버프 반영 표(pvp-spell-debuff-opening 스펙 §3.3 두 번째 표, D10·D12).
 * 순수 함수라 입력 Character를 바꾸지 않고, 바뀐 문서·전투상태 필드·시전자 매혹 목록 추가 지시를 돌려준다.
 */

const NOW = 5000

describe('applyDebuffToPlayer', () => {
  it('혼동: 공격·시전 대기를 now + min(9, dur)로 덮어쓴다(magic3.c:784-789, D10)', () => {
    const victim = makeCharacter()
    expect(applyDebuffToPlayer(victim, 'befuddle', { applied: true, dur: 14 }, NOW)).toEqual({
      victimState: { nextAttackAt: NOW + 9, nextCastAt: NOW + 9 },
      addCasterCharm: false,
    })
    expect(applyDebuffToPlayer(victim, 'befuddle', { applied: true, dur: 5 }, NOW)).toEqual({
      victimState: { nextAttackAt: NOW + 5, nextCastAt: NOW + 5 },
      addCasterCharm: false,
    })
  })

  it('실명: 무기한 실명을 건 새 문서(magic8.c:269-272 — 타이머 없음)', () => {
    const victim = makeCharacter()
    const change = applyDebuffToPlayer(victim, 'blind', { applied: true }, NOW)
    expect(change.character?.statusEffects?.blind).toEqual({ until: INDEFINITE_UNTIL })
    expect(change.victimState).toBeUndefined()
    expect(change.addCasterCharm).toBe(false)
  })

  it('공포: now + dur까지 공포(magic8.c:399-403)', () => {
    const change = applyDebuffToPlayer(makeCharacter(), 'fear', { applied: true, dur: 900 }, NOW)
    expect(change.character?.statusEffects?.fear).toEqual({ until: NOW + 900 })
    expect(change.victimState).toBeUndefined()
  })

  it('봉합구: now + dur까지 봉합(magic8.c:532-536)', () => {
    const change = applyDebuffToPlayer(
      makeCharacter(),
      'silence',
      { applied: true, dur: 3600 },
      NOW,
    )
    expect(change.character?.statusEffects?.silence).toEqual({ until: NOW + 3600 })
  })

  it('백치술: 경험치만 깎고 레벨은 그대로다(magic7.c:516)', () => {
    const victim = makeCharacter({ experience: 1000, level: 7 })
    const change = applyDebuffToPlayer(victim, 'drainExp', { applied: true, expLoss: 300 }, NOW)
    expect(change.character?.experience).toBe(700)
    expect(change.character?.level).toBe(7)
    expect(change.victimState).toBeUndefined()
  })

  it('이혼대법: 피해자 charmedUntil = now + dur, class < DM이면 시전자 목록 추가(creature.c:762)', () => {
    for (const cls of [MAGE, SUB_DM]) {
      expect(
        applyDebuffToPlayer(
          makeCharacter({ class: cls }),
          'charm',
          { applied: true, dur: 400 },
          NOW,
        ),
      ).toEqual({ victimState: { charmedUntil: NOW + 400 }, addCasterCharm: true })
    }
  })

  it('이혼대법: class DM 피해자는 매혹 시각만 남고 시전자 목록에는 넣지 않는다(creature.c:762)', () => {
    expect(
      applyDebuffToPlayer(makeCharacter({ class: DM }), 'charm', { applied: true, dur: 400 }, NOW),
    ).toEqual({ victimState: { charmedUntil: NOW + 400 }, addCasterCharm: false })
  })

  it('입력 Character를 바꾸지 않는다', () => {
    const victim = makeCharacter({ experience: 1000 })
    const snapshot = structuredClone(victim)
    applyDebuffToPlayer(victim, 'blind', { applied: true }, NOW)
    applyDebuffToPlayer(victim, 'fear', { applied: true, dur: 10 }, NOW)
    applyDebuffToPlayer(victim, 'silence', { applied: true, dur: 10 }, NOW)
    applyDebuffToPlayer(victim, 'drainExp', { applied: true, expLoss: 10 }, NOW)
    expect(victim).toEqual(snapshot)
  })

  it.each([
    ['befuddle', {}],
    ['fear', {}],
    ['silence', {}],
    ['charm', {}],
    ['drainExp', {}],
  ] as const)('%s 결과에 필요한 값(dur·expLoss)이 없으면 던진다', (effect, extra) => {
    expect(() =>
      applyDebuffToPlayer(makeCharacter(), effect, { applied: true, ...extra }, NOW),
    ).toThrow()
  })

  it('applied가 아닌 결과는 프로그래밍 오류로 던진다', () => {
    expect(() => applyDebuffToPlayer(makeCharacter(), 'blind', { applied: false }, NOW)).toThrow()
  })
})
