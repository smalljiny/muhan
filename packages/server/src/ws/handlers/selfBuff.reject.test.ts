import { describe, it, expect } from 'vitest'
import type { Character, SelfBuffSkill } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { upDmgWaitMessage } from '../../combat/upDmg.js'
import {
  SELF_BUFF_CLASS_REJECT,
  SELF_BUFF_IN_USE_REJECT,
  SELF_BUFF_NO_WEAPON_REJECT,
} from '../../combat/selfBuff.js'
import {
  NOW,
  ACTOR,
  FIGHTER,
  ASSASSIN,
  CHANCE,
  makeCharacter,
  weapon,
  makeHarness,
  expectNothingCommitted,
} from './selfBuff.testutil.js'

/**
 * skill:selfBuff 핸들러 — 거부(rule_rejected 원문)·만료 우선·내부 오류·은신·격리(스펙 §3.3).
 * 하네스는 `selfBuff.testutil.ts`.
 */

describe('createSelfBuffHandler — 거부(rule_rejected, 원문)', () => {
  const cases: ReadonlyArray<
    readonly [string, SelfBuffSkill, Partial<Character>, LiveCharacter['inventory'], string]
  > = [
    ['클래스', 'haste', { class: FIGHTER }, [], SELF_BUFF_CLASS_REJECT.haste],
    [
      '사용 중',
      'haste',
      { selfBuffs: { haste: { until: NOW + 1, readyAt: NOW + 600 } } },
      [],
      SELF_BUFF_IN_USE_REJECT.haste,
    ],
    ['무기', 'accurate', { class: ASSASSIN }, [], SELF_BUFF_NO_WEAPON_REJECT],
    [
      '대기',
      'haste',
      { selfBuffs: { haste: { until: null, readyAt: NOW + 125 } } },
      [],
      upDmgWaitMessage(125),
    ],
  ]

  it.each(cases)(
    '%s 거부는 error 1개·id 반향이고 아무것도 바꾸지 않는다',
    (_l, skill, over, inv, message) => {
      const character = makeCharacter(over)
      const h = makeHarness({ character, inventory: inv })

      const result = h.run({ type: 'skill:selfBuff', skill, id: 'req-1' })

      expect(result).toEqual({
        type: 'error',
        code: 'rule_rejected',
        message,
        correlationId: 'req-1',
      })
      expectNothingCommitted(h, character)
    },
  )

  it('착용하지 않은 무기는 무기로 치지 않는다', () => {
    const character = makeCharacter({ class: ASSASSIN })
    const h = makeHarness({ character, inventory: [{ ...weapon, equipped: false, slot: null }] })

    expect(h.run({ type: 'skill:selfBuff', skill: 'accurate' })).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: SELF_BUFF_NO_WEAPON_REJECT,
    })
  })
})

describe('createSelfBuffHandler — 만료 우선·내부 오류', () => {
  it('판정 전에 같은 now로 만료 루틴을 1회 부르고, 판정은 루틴이 등록한 문서 기준이다', () => {
    const character = makeCharacter({ selfBuffs: { haste: { until: NOW - 1, readyAt: NOW + 60 } } })
    const cleaned: Character = {
      ...character,
      selfBuffs: { haste: { until: null, readyAt: NOW + 60 } },
    }
    const h = makeHarness({
      character,
      expire: (entries) => {
        const live = entries.get(ACTOR)
        if (live !== undefined) entries.set(ACTOR, { ...live, character: cleaned })
        return 'expired'
      },
    })

    const result = h.run({ type: 'skill:selfBuff', skill: 'haste', id: 'r4' })

    expect(h.upDmgExpiry).toHaveBeenCalledTimes(1)
    expect(h.upDmgExpiry).toHaveBeenCalledWith(ACTOR, NOW)
    expect(result).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: upDmgWaitMessage(60),
      correlationId: 'r4',
    })
    expect(h.entries.get(ACTOR)?.character).toBe(cleaned)
    expect(h.selfBuffRng).not.toHaveBeenCalled()
  })

  it("루틴이 'failed'면 error{internal}이고 굴림 0회·문서 불변이다", () => {
    const character = makeCharacter()
    const h = makeHarness({ character, expire: () => 'failed' })

    const result = h.run({ type: 'skill:selfBuff', skill: 'haste', id: 'r5' })

    expect(result).toEqual(
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'r5' }),
    )
    expectNothingCommitted(h, character)
  })

  it('만료 정리 뒤 라이브가 사라졌으면 error{internal}이고 굴림 0회다', () => {
    const h = makeHarness({
      expire: (entries) => {
        entries.delete(ACTOR)
        return 'expired'
      },
    })

    const result = h.run({ type: 'skill:selfBuff', skill: 'haste', id: 'r7' })

    expect(result).toEqual(
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'r7' }),
    )
    expect(h.selfBuffRng).not.toHaveBeenCalled()
  })

  it('명령당 now는 1회만 읽는다', () => {
    const h = makeHarness({ rolls: [1] })

    h.run()

    expect(h.now).toHaveBeenCalledTimes(1)
  })

  it('라이브 미등록이면 error{internal}이고 만료 루틴·굴림을 부르지 않는다', () => {
    const h = makeHarness({ registered: false })

    const result = h.run({ type: 'skill:selfBuff', skill: 'haste', id: 'r6' })

    expect(result).toEqual(
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'r6' }),
    )
    expect(h.upDmgExpiry).not.toHaveBeenCalled()
    expect(h.selfBuffRng).not.toHaveBeenCalled()
  })

  it('방 미해석이면 error{internal}이고 아무것도 바꾸지 않는다', () => {
    const character = makeCharacter()
    const h = makeHarness({ character, room: undefined })

    const result = h.run()

    expect(result).toEqual(expect.objectContaining({ type: 'error', code: 'internal' }))
    expect(h.upDmgExpiry).not.toHaveBeenCalled()
    expectNothingCommitted(h, character)
  })

  it('다른 명령 type이면 undefined다(방어적 narrow)', () => {
    const h = makeHarness()

    expect(h.run({ type: 'world:hide' })).toBeUndefined()
  })
})

describe('createSelfBuffHandler — 은신·격리', () => {
  it.each([
    ['성공', 1],
    ['실패', CHANCE + 1],
  ])('은신 중 사용(%s)해도 hidden을 풀지 않는다', (_label, roll) => {
    const hidden = { until: NOW + 300 }
    const h = makeHarness({ character: makeCharacter({ hidden }), rolls: [roll] })

    h.run()

    expect(h.entries.get(ACTOR)?.character.hidden).toEqual(hidden)
  })

  it('관찰자 송신이 던져도 본인 응답은 정상이고 로그를 남긴다', () => {
    const h = makeHarness({ rolls: [1], sendToRoomThrows: true })

    const result = h.run()

    expect(result).toEqual([
      { type: 'skill:selfBuffResult', skill: 'haste', succeeded: true },
      expect.objectContaining({ type: 'character:stats' }),
    ])
    expect(h.error).toHaveBeenCalledTimes(1)
  })

  it.each([undefined, ''])('이름이 해석되지 않으면(%j) 관찰자 송신을 생략한다', (name) => {
    const h = makeHarness({ rolls: [1], name })

    h.run()

    expect(h.sendToRoom).not.toHaveBeenCalled()
  })
})
