import { describe, it, expect } from 'vitest'
import {
  STAT_UPGRADE_TEXT,
  serverEventSchema,
  type Character,
  type StatUpgradeTarget,
} from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import { INVINCIBLE } from '../../combat/constants.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import {
  ACTOR_ID,
  ACTOR_NAME,
  NOW,
  NO_SIDE_EFFECTS,
  makeActor,
  setup,
  sideEffectCounts,
  upgradeCommand,
} from './statUpgrade.testutil.js'

/**
 * 향상 핸들러(스펙 §3.5) — 거부 원문·무부수효과, 성공 응답 순서·공지·확정, 전투상태 입력. 판정·증가량 자체는
 * `progression/statUpgrade.test.ts`가 고정한다.
 */

const NOTICE = { type: 'chat:notice', notice: { kind: 'statUpgrade', name: ACTOR_NAME } }

type RejectRow = readonly [string, Partial<Character>, StatUpgradeTarget | undefined, string]

const REJECTS: readonly RejectRow[] = [
  ['U1 직업', { class: INVINCIBLE }, undefined, STAT_UPGRADE_TEXT.notCaretaker],
  ['U2 인자 없음', { experience: 0 }, undefined, STAT_UPGRADE_TEXT.missingTarget],
  ['U3 경험치', { experience: 100_999_999 }, 'hp', STAT_UPGRADE_TEXT.insufficientExp],
  ['U4 금화', { gold: 2_999_999 }, 'strength', STAT_UPGRADE_TEXT.insufficientGold],
  ['U5 체력 상한', { hpMaxBonus: 1200 }, 'hp', STAT_UPGRADE_TEXT.hpCapped],
  ['U7 도력 상한', { mpMaxBonus: 1400 }, 'mp', STAT_UPGRADE_TEXT.mpCapped],
  ['U9 능력치 경험치', { experience: 101_000_000 }, 'piety', STAT_UPGRADE_TEXT.statInsufficientExp],
  ['U10 능력치 상한', { stats: [45, 1, 1, 1, 1] }, 'strength', STAT_UPGRADE_TEXT.statCapped],
  ['U12 모르는 단어', {}, 'unknown', STAT_UPGRADE_TEXT.unknownTarget],
]

describe('향상 핸들러 — 거부', () => {
  it.each(REJECTS)('%s → 원문 error 1건, 부수효과 0', (_name, overrides, target, message) => {
    const character = makeActor(overrides)
    const h = setup({ character, combat: { hpCurrent: 30, mpCurrent: 10 } })

    expect(h.run(upgradeCommand(target))).toEqual([
      { type: 'error', code: 'rule_rejected', message, correlationId: 'su-1' },
    ])
    expect(sideEffectCounts(h)).toEqual(NO_SIDE_EFFECTS)
    expect(h.current()).toBe(character)
  })

  it('라이브 미등록 행위자 → error{internal}, 부수효과 0', () => {
    const h = setup({ live: false })

    const events = h.run(upgradeCommand('hp'))

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'error', code: 'internal', correlationId: 'su-1' })
    expect(sideEffectCounts(h)).toEqual(NO_SIDE_EFFECTS)
  })

  it('다른 타입의 명령은 처리하지 않는다', () => {
    const h = setup()

    expect(h.run({ type: 'progress:train' })).toEqual([])
    expect(h.now).not.toHaveBeenCalled()
  })
})

describe('향상 핸들러 — 성공', () => {
  it('체력 — 본인 [공지, 축하, 스탯], 다른 접속자 공지 1회(본인 제외)', () => {
    const h = setup({ roll: 3 })

    const events = h.run(upgradeCommand('hp'))

    // units 3, 굴림 전부 3 → 2·3 − 1 + 3·4 = 17
    const saved = h.current()
    expect(saved).toMatchObject({
      experience: 100_000_000,
      gold: 7_000_000,
      hpMaxBonus: 17,
      hpCurrent: 817,
    })
    expect(events).toEqual([
      NOTICE,
      { type: 'progress:statUpgraded' },
      characterStatsEvent(saved!, NOW),
    ])
    expect(events[2]).toMatchObject({ hpCurrent: 817, hpMax: 817, experience: 100_000_000 })
    expect(h.announce.mock.calls).toEqual([[NOTICE, ACTOR_ID]])
    expect(h.now).toHaveBeenCalledTimes(1)
    for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
  })

  it('능력치 — 그 칸만 +1, 굴림 1회', () => {
    const h = setup({ character: makeActor({ stats: [20, 21, 22, 23, 24] }), roll: 0 })

    const events = h.run(upgradeCommand('constitution'))

    expect(h.current()).toMatchObject({ stats: [20, 21, 23, 23, 24], mpMaxBonus: 3 })
    expect(events[2]).toMatchObject({ stats: [20, 21, 23, 23, 24], mpMax: 603 })
    expect(h.mrand.mock.calls).toEqual([[0, 1]])
  })

  it('등록 전투상태가 있으면 그 hp·mp가 입력이고, 새 전투상태에 결과가 반영된다', () => {
    const h = setup({
      character: makeActor({ hpCurrent: 700, mpCurrent: 500 }),
      combat: { hpCurrent: -5, mpCurrent: 77 },
    })

    h.run(upgradeCommand('hp'))

    // units 3, 굴림 0 → +8. 도력은 문서의 500이 아니라 전투상태의 77이다.
    expect(h.current()).toMatchObject({ hpCurrent: 808, mpCurrent: 77 })
    expect(h.realCombat.get(ACTOR_ID)).toMatchObject({ hpCurrent: 808, mpCurrent: 77 })
  })

  it('능력치 구입은 전투상태의 현재치를 그대로 옮긴다(음수 체력은 0)', () => {
    const h = setup({ combat: { hpCurrent: -5, mpCurrent: 77 } })

    h.run(upgradeCommand('strength'))

    expect(h.current()).toMatchObject({ hpCurrent: 0, mpCurrent: 77 })
  })

  it('능력치 구입 뒤 등록 전투상태는 새 능력치로 다시 조립한 상태다(D10)', () => {
    const before = makeActor({ stats: [20, 20, 20, 20, 20] })
    const h = setup({ character: before, combat: { hpCurrent: 300, mpCurrent: 77 } })

    h.run(upgradeCommand('strength'))

    const state = h.realCombat.get(ACTOR_ID)!
    const assemble = (character: Character) =>
      assemblePlayerCombatState(
        { character, inventory: [] },
        composeCharacterFlags(character, NOW),
        toCarry(state),
      )
    expect(state).toEqual(assemble(h.current()!))
    expect(state).not.toEqual(assemble(before))
  })

  it('두 번째 명령은 첫 명령이 확정한 문서에서 판정한다', () => {
    const h = setup()

    h.run(upgradeCommand('hp'))

    expect(h.run(upgradeCommand('hp'))[0]).toMatchObject({
      message: STAT_UPGRADE_TEXT.insufficientExp,
    })
  })

  it('공지 송신기가 없어도 본인 응답은 같다', () => {
    const h = setup({ withAnnounce: false })

    expect(h.run(upgradeCommand('hp')).map((event) => event.type)).toEqual([
      'chat:notice',
      'progress:statUpgraded',
      'character:stats',
    ])
  })
})
