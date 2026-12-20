import { describe, it, expect } from 'vitest'
import { selfBuffDuration } from 'shared'
import {
  NOW,
  ACTOR,
  RANGER,
  FIGHTER,
  ASSASSIN,
  LEVEL,
  DEX_B2,
  CHANCE,
  makeCharacter,
  weapon,
  makeHarness,
} from './selfBuff.testutil.js'

/**
 * skill:selfBuff 핸들러 — 성공·실패 확정(스펙 §3.3, D6·D8·D12, OQ5). 거부·만료 우선·은신은
 * `selfBuff.reject.test.ts`, 하네스는 `selfBuff.testutil.ts`.
 */

describe('createSelfBuffHandler — 성공(n <= chance)', () => {
  it('selfBuffs[skill] = {now+지속, now+쿨다운}을 쓰고 [결과, character:stats]를 돌려준다', () => {
    const h = makeHarness({ rolls: [CHANCE] })

    const result = h.run({ type: 'skill:selfBuff', skill: 'haste', id: 'r1' })

    const doc = h.entries.get(ACTOR)?.character
    expect(doc?.selfBuffs?.haste).toEqual({
      until: NOW + selfBuffDuration('haste', LEVEL),
      readyAt: NOW + 600,
    })
    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(ACTOR, doc)
    expect(result).toEqual([
      { type: 'skill:selfBuffResult', skill: 'haste', succeeded: true },
      expect.objectContaining({
        type: 'character:stats',
        // 활보법 활성 — 민첩 17 + 15.
        stats: [10, DEX_B2 + 15, 10, 10, 10],
      }),
    ])
  })

  it.each([
    ['pray', 3, 600, [10, DEX_B2, 10, 10, 15]],
    ['power', FIGHTER, 600, [13, DEX_B2, 10, 10, 10]],
    ['accurate', ASSASSIN, 700, [10, DEX_B2, 10, 10, 10]],
    ['meditate', 6, 700, [10, DEX_B2, 10, 13, 10]],
  ] as const)('%s 성공은 쿨다운·가산이 규칙 표대로다', (skill, cls, cooldown, stats) => {
    const h = makeHarness({
      character: makeCharacter({ class: cls, stats: [10, DEX_B2, 10, 10, 10] }),
      inventory: [weapon],
      rolls: [1],
    })

    const result = h.run({ type: 'skill:selfBuff', skill })

    expect(h.entries.get(ACTOR)?.character.selfBuffs?.[skill]).toEqual({
      until: NOW + selfBuffDuration(skill, LEVEL),
      readyAt: NOW + cooldown,
    })
    expect(result).toEqual([
      { type: 'skill:selfBuffResult', skill, succeeded: true },
      expect.objectContaining({ type: 'character:stats', stats }),
    ])
  })

  it('다른 기술 엔트리를 보존한다', () => {
    const power = { until: null, readyAt: NOW + 5 }
    const h = makeHarness({ character: makeCharacter({ selfBuffs: { power } }), rolls: [1] })

    h.run()

    expect(h.entries.get(ACTOR)?.character.selfBuffs?.power).toEqual(power)
  })

  it('전투 중이면 재조립 1회가 register·마킹보다 먼저이고, 확정 문서 hp·mp는 전투상태 값이다(applyVitals)', () => {
    const h = makeHarness({
      rolls: [1],
      combat: true,
      combatVitals: { hpCurrent: 40, mpCurrent: 7 },
    })
    const before = h.realCombat.get(ACTOR)

    h.run()

    expect(h.calls).toEqual([
      'expire',
      'roll',
      'combat.register',
      'live.register',
      'mark',
      'sendToRoom',
    ])
    expect(h.combatRegistry.register).toHaveBeenCalledTimes(1)
    const doc = h.entries.get(ACTOR)?.character
    expect(doc?.hpCurrent).toBe(40)
    expect(doc?.mpCurrent).toBe(7)
    const state = h.realCombat.get(ACTOR)
    expect(state).not.toBe(before)
    expect(state?.hpCurrent).toBe(40)
    expect(state?.mpCurrent).toBe(7)
  })

  it('전투상태가 없으면 재조립 없이 register → 마킹 → 송신이다', () => {
    const h = makeHarness({ rolls: [1] })

    h.run()

    expect(h.calls).toEqual(['expire', 'roll', 'live.register', 'mark', 'sendToRoom'])
  })

  it('관찰자에게 본인을 뺀 skill:selfBuffObserved{succeeded:true}를 보낸다', () => {
    const h = makeHarness({ rolls: [1] })

    h.run()

    expect(h.sendToRoom).toHaveBeenCalledTimes(1)
    expect(h.sendToRoom).toHaveBeenCalledWith(
      h.room,
      {
        type: 'skill:selfBuffObserved',
        skill: 'haste',
        actor: { characterId: ACTOR, name: '가람' },
        succeeded: true,
      },
      new Set([ACTOR]),
    )
  })

  it('재조립이 던지면 전파하고 라이브 문서·등록 전투상태·마킹 모두 불변이다', () => {
    const character = makeCharacter()
    const h = makeHarness({ character, rolls: [1], combat: true, failCombatRegister: true })
    const before = h.realCombat.get(ACTOR)

    expect(() => h.run()).toThrow('재조립 실패 주입')

    expect(h.entries.get(ACTOR)?.character).toBe(character)
    expect(h.realCombat.get(ACTOR)).toBe(before)
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })
})

describe('createSelfBuffHandler — 실패(n > chance)', () => {
  it.each([
    ['haste', RANGER, 10],
    ['accurate', ASSASSIN, 110],
  ] as const)(
    '%s 실패는 {until: null, readyAt: now+%d}만 남기고 재조립 없이 결과만 돌려준다',
    (skill, cls, failWait) => {
      const character = makeCharacter({ class: cls })
      const h = makeHarness({
        character,
        inventory: [weapon],
        rolls: [CHANCE + 1],
        combat: true,
        // 전투상태 hp·mp가 문서와 달라도 실패 확정은 live.character 값을 그대로 쓴다(OQ5).
        combatVitals: { hpCurrent: 40, mpCurrent: 7 },
      })
      const before = h.realCombat.get(ACTOR)

      const result = h.run({ type: 'skill:selfBuff', skill })

      const doc = h.entries.get(ACTOR)?.character
      expect(doc?.selfBuffs?.[skill]).toEqual({ until: null, readyAt: NOW + failWait })
      expect(doc?.hpCurrent).toBe(character.hpCurrent)
      expect(doc?.mpCurrent).toBe(character.mpCurrent)
      expect(h.combatRegistry.register).not.toHaveBeenCalled()
      expect(h.realCombat.get(ACTOR)).toBe(before)
      expect(h.register).toHaveBeenCalledTimes(1)
      expect(h.markCharacterDirty).toHaveBeenCalledWith(ACTOR, doc)
      expect(result).toEqual([{ type: 'skill:selfBuffResult', skill, succeeded: false }])
      expect(h.sendToRoom).toHaveBeenCalledWith(
        h.room,
        {
          type: 'skill:selfBuffObserved',
          skill,
          actor: { characterId: ACTOR, name: '가람' },
          succeeded: false,
        },
        new Set([ACTOR]),
      )
    },
  )
})
