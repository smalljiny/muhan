import { SPELL_NO } from 'shared'
import { describe, expect, it, vi } from 'vitest'
import { ASSASSIN, SUB_DM } from '../../combat/constants.js'
import { maxRollRng } from '../../combat/dice.testutil.js'
import { isBlindActive, isFearActive } from '../../combat/statusEffects.js'
import { applyDebuffToPlayer } from '../../magic/debuffPlayerEffects.js'
import { isBuffActive } from '../../magic/spellDuration.js'
import { F_ISSET, PFEARS } from '../../world/hexFlags.js'
import { NOW, statsCalls } from './attack.testutil.js'
import {
  APOLOGY,
  monster,
  NO_OUTPUT,
  player,
  PLAYER_ID,
  setupTalkCast,
} from './talkCast.testutil.js'

/** 대화 주문 실행기 — 버프·발광·디버프·미이식(monster-talk-cast §3.3, D5·D9·D10). */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

describe('executeTalkCast — 버프', () => {
  it('성현진을 플레이어 문서에 걸고 마킹하며 stats는 보내지 않는다', () => {
    const h = setupTalkCast({ creature: monster(['성현진']) })
    const action = {
      kind: 'cast',
      spellName: '성현진',
      result: { kind: 'buff', effect: 'bless' },
    }
    expect(h.cast('성현진')).toEqual({ actor: action, seen: action, trailing: [] })
    expect(isBuffActive(h.characterOf(), SPELL_NO.SBLESS, NOW)).toBe(true)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.sendToCharacter).not.toHaveBeenCalled()
    expect(h.broadcastVisibility).not.toHaveBeenCalled()
    expect(h.creature.mpcur).toBeLessThan(100)
  })

  it('은둔법은 관찰자 통지 뒤로 미룬 concealed를 한 번 방송한다', () => {
    const h = setupTalkCast({ creature: monster(['은둔법']) })
    const result = { kind: 'buff', effect: 'invisibility' }
    const outcome = h.cast('은둔법')
    expect(outcome.actor).toEqual({ kind: 'cast', spellName: '은둔법', result })
    expect(h.broadcastVisibility).not.toHaveBeenCalled()
    outcome.afterObserved?.()
    expect(h.broadcastVisibility.mock.calls).toEqual([
      [h.room, { characterId: PLAYER_ID }, 'concealed', 'invisibleTo'],
    ])
  })

  it('이미 투명하면 은둔법을 갱신하되 concealed는 방송하지 않는다', () => {
    const buffs = { [String(SPELL_NO.SINVIS)]: { until: NOW + 1 } }
    const h = setupTalkCast({ creature: monster(['은둔법']), character: player({ buffs }) })
    const outcome = h.cast('은둔법')
    expect(outcome.seen).toBeDefined()
    expect(outcome.afterObserved).toBeUndefined()
    expect(isBuffActive(h.characterOf(), SPELL_NO.SINVIS, NOW + 100)).toBe(true)
    expect(h.broadcastVisibility).not.toHaveBeenCalled()
  })

  it('버프 spell_fail 실패는 도력만 쓴다', () => {
    const creature = monster(['은둔법'], { class: ASSASSIN })
    const h = setupTalkCast({ creature, rng: maxRollRng })
    expect(h.cast('은둔법')).toEqual(NO_OUTPUT)
    expect(creature.mpcur).toBeLessThan(100)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('발광은 도력만 쓰고 몬스터 플래그와 플레이어 문서를 바꾸지 않는다 // D10', () => {
    const creature = monster(['발광'])
    const { flags } = creature
    const h = setupTalkCast({ creature })
    const before = h.characterOf()
    const action = { kind: 'cast', spellName: '발광', result: { kind: 'light' } }
    expect(h.cast('발광')).toEqual({ actor: action, seen: action, trailing: [] })
    expect(creature.mpcur).toBeLessThan(100)
    expect(creature.flags).toBe(flags)
    expect(h.characterOf()).toBe(before)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })
})

describe('executeTalkCast — 디버프', () => {
  it('혼동은 플레이어의 공격·시전 대기만 늦춘다', () => {
    // 지능 15(보너스 포함) + 최대 굴림 12라 상한 9에 걸린다(magic3.c:785).
    const h = setupTalkCast({ creature: monster(['혼동']), rng: maxRollRng })
    const before = h.characterOf()
    const result = { kind: 'debuff', effect: 'befuddle' }
    const action = { kind: 'cast', spellName: '혼동', result }
    expect(h.cast('혼동')).toEqual({ actor: action, seen: action, trailing: [] })
    expect(h.stateOf()).toMatchObject({ nextAttackAt: NOW + 9, nextCastAt: NOW + 9 })
    expect(h.characterOf()).toBe(before)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.creature.mpcur).toBe(90)
  })

  it('혼동 지속이 9보다 짧으면 그 값을 쓴다', () => {
    // 최소 굴림 2 + 지능 보너스 0 → 하한 5(magic3.c:776).
    const h = setupTalkCast({ creature: monster(['혼동'], { intelligence: 10 }) })
    h.cast('혼동')
    expect(h.stateOf()).toMatchObject({ nextAttackAt: NOW + 5, nextCastAt: NOW + 5 })
  })

  it('혼동·공포는 시전자 매혹 목록을 건드리지 않는다', () => {
    const outcome = { applied: true, dur: 5 }
    for (const effect of ['befuddle', 'fear'] as const) {
      expect(applyDebuffToPlayer(player(), effect, outcome, NOW).addCasterCharm).toBe(false)
    }
  })

  it('공포는 문서에 남기고 stats를 응답 뒤 이벤트로 돌려준다', () => {
    const h = setupTalkCast({ creature: monster(['공포']) })
    const outcome = h.cast('공포')
    const result = { kind: 'debuff', effect: 'fear' }
    const action = { kind: 'cast', spellName: '공포', result }
    expect(outcome).toMatchObject({ actor: action, seen: action })
    expect(outcome.trailing.map(({ type }) => type)).toEqual(['character:stats'])
    expect(h.characterOf().statusEffects?.fear?.until).toBeGreaterThan(NOW + 600)
    expect(F_ISSET(h.stateOf().flags, PFEARS)).toBe(true)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(statsCalls(h.sendToCharacter)).toHaveLength(0)
    expect(h.creature.mpcur).toBe(85)
  })

  it.each(['성현진', '공포'])('%s: 문서 HP가 낡았으면 전투상태 HP를 저장한다', (spell) => {
    const h = setupTalkCast({ creature: monster([spell]) })
    h.stateOf().hpCurrent = 20
    const outcome = h.cast(spell)
    expect(h.characterOf().hpCurrent).toBe(20)
    expect(h.markCharacterDirty.mock.calls.map(([, saved]) => saved.hpCurrent)).toEqual([20])
    expect(h.stateOf().hpCurrent).toBe(20)
    const stats = spell === '공포' ? [expect.objectContaining({ hpCurrent: 20 })] : []
    expect(outcome.trailing).toEqual(stats)
  })

  it('공포 되쓰기가 던져도 격리하고 응답을 돌려준다', () => {
    const h = setupTalkCast({ creature: monster(['공포']) })
    const markCharacterDirty = vi.fn(() => {
      throw new Error('마킹 실패')
    })
    const outcome = h.cast('공포', { markCharacterDirty })
    expect(outcome.actor?.kind).toBe('cast')
    expect(outcome.trailing).toEqual([])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })

  it('공포 spell_fail 실패는 도력을 쓰고 출력도 사과도 없다', () => {
    const creature = monster(['공포'], { class: ASSASSIN })
    const h = setupTalkCast({ creature, rng: maxRollRng })
    expect(h.cast('공포')).toEqual(NO_OUTPUT)
    expect(creature.mpcur).toBe(85)
    expect(isFearActive(h.characterOf(), NOW)).toBe(false)
  })

  it.each([
    ['class 0', 0],
    // 원본은 SUB_DM 이상 시전자의 실명을 실행하지만 그런 대화 몬스터가 없고 와이어에도 실명이 없다(§3.3).
    ['SUB_DM', SUB_DM],
  ])('실명은 %s 몬스터도 사과한다', (_name, cls) => {
    const h = setupTalkCast({ creature: monster(['실명'], { class: cls }) })
    expect(h.cast('실명')).toEqual(APOLOGY)
    expect(h.creature.mpcur).toBe(100)
    expect(isBlindActive(h.characterOf(), NOW)).toBe(false)
  })

  it('이름이 한글 한 글자면 혼동 대상을 못 찾아 사과한다', () => {
    const h = setupTalkCast({ creature: monster(['혼동']), character: player({ name: '김' }) })
    expect(h.cast('혼동')).toEqual(APOLOGY)
    expect(h.creature.mpcur).toBe(100)
  })

  it.each(['혼동', '공포'])('%s: 전투상태가 없으면 내부 오류이고 도력을 쓰지 않는다', (spell) => {
    const h = setupTalkCast({ creature: monster([spell]), inCombatRegistry: false })
    const outcome = h.cast(spell)
    expect(outcome).toEqual({ trailing: [expect.objectContaining({ code: 'internal' })] })
    expect(h.creature.mpcur).toBe(100)
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })
})

describe('executeTalkCast — 실행하지 않는 주문', () => {
  it.each(['축지법', '저주해소'])('미이식 %s는 행동도 사과도 없다 // D5', (spell) => {
    const h = setupTalkCast({ creature: monster([spell]) })
    expect(h.cast(spell)).toEqual(NO_OUTPUT)
    expect(h.creature.mpcur).toBe(100)
  })

  it('등록되지 않은 주문 이름은 아무 일도 하지 않는다 // command8.c:947-948', () => {
    const h = setupTalkCast({ creature: monster([]) })
    expect(h.cast('없는주문')).toEqual(NO_OUTPUT)
  })
})
