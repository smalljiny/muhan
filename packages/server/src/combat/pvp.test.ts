import { describe, it, expect, expectTypeOf } from 'vitest'
import fc from 'fast-check'
import type { CreatureInstance, RoomNode } from 'shared'
import {
  checkTargetImmunityPre,
  checkTargetImmunityPost,
  checkPvpGate,
  checkWar,
  MELEE_PVP_RULES,
  SPELL_PVP_RULES,
} from './pvp.js'
import type { TargetImmunityInput, PvpGateInput } from './pvp.js'
import type { PlayerCombatState } from './playerState.js'
import { F_ISSET, F_SET, MUNKIL, MMGONL, MENONL, PCHAOS, PFAMIL } from '../world/hexFlags.js'
import { hasFlag, setFlag } from '../world/door.js'
import { RNOKIL, RSUVIV } from '../world/moveGates.js'
import { PVP_COOLDOWN_INCREMENT, CARETAKER } from './constants.js'

// 재사용 계약 고정 — 게이트 입력은 최소 구조 shape이나, 실 타입(PlayerCombatState/CreatureInstance/
// RoomNode)이 구조적으로 할당 가능해야 호출자가 그대로 넘길 수 있다. 이 할당성이 깨지면 Story 8~10
// 연결 시점이 아니라 여기서 컴파일 실패로 드러난다.
describe('게이트 입력 재사용 계약(타입 레벨)', () => {
  it('실 전투 타입이 게이트 입력 shape에 구조적으로 할당된다', () => {
    expectTypeOf<PlayerCombatState>().toMatchTypeOf<TargetImmunityInput['attacker']>()
    expectTypeOf<CreatureInstance>().toMatchTypeOf<TargetImmunityInput['defender']>()
    expectTypeOf<PlayerCombatState>().toMatchTypeOf<PvpGateInput['attacker']>()
    expectTypeOf<PlayerCombatState>().toMatchTypeOf<PvpGateInput['defender']>()
    expectTypeOf<CreatureInstance>().toMatchTypeOf<PvpGateInput['defender']>()
    expectTypeOf<RoomNode>().toMatchTypeOf<PvpGateInput['room']>()
  })
})

/**
 * pvp 게이트 스펙 — command5.c:146-201 오라클 충실 이식 검증.
 *
 * 관용 분리 고정: creature/player flags는 hex string(F_SET/F_ISSET), room flags는 number[]
 * (setFlag/hasFlag)로 픽스처를 구성한다. 두 계열을 뒤섞으면 게이트가 항상 통과하는 사고를 방지하므로,
 * RNOKIL·RSUVIV 방은 반드시 number[] + setFlag로 세팅해 거부/면제를 유발한다.
 */

const FIGHTER = 4 // class < CARETAKER — MENONL 대상

describe('checkTargetImmunityPre (player→creature MUNKIL, registerEnemy 前, Story 10 T10.3)', () => {
  it('MUNKIL 몬스터는 마법무기여도 무조건 거부한다', () => {
    const r = checkTargetImmunityPre({
      defender: { flags: F_SET('', MUNKIL) },
    })
    expect(r.ok).toBe(false)
  })

  it('MMGONL/MENONL은 pre-단계에서 판정하지 않는다(post 담당 — 여기선 허용)', () => {
    expect(checkTargetImmunityPre({ defender: { flags: F_SET('', MMGONL) } }).ok).toBe(true)
    expect(checkTargetImmunityPre({ defender: { flags: F_SET('', MENONL) } }).ok).toBe(true)
  })

  it('플래그 없는 몬스터는 허용하고 쿨다운 증분은 0이다', () => {
    const r = checkTargetImmunityPre({ defender: { flags: '' } })
    expect(r).toEqual({ ok: true, cooldownIncrement: 0 })
  })

  it('순수 함수: 입력 객체를 변형하지 않는다', () => {
    const defender = { flags: '' }
    checkTargetImmunityPre({ defender })
    expect(defender).toEqual({ flags: '' })
  })
})

describe('checkTargetImmunityPost (player→creature MMGONL/MENONL, registerEnemy 後, Story 10 T10.3)', () => {
  it('MMGONL 몬스터는 마법무기여도 거부한다(마법만)', () => {
    const r = checkTargetImmunityPost({
      attacker: { class: FIGHTER, weapon: { adjustment: 3 } },
      defender: { flags: F_SET('', MMGONL) },
    })
    expect(r.ok).toBe(false)
  })

  it('MUNKIL은 post-단계에서 판정하지 않는다(pre 담당 — 여기선 허용)', () => {
    const r = checkTargetImmunityPost({
      attacker: { class: FIGHTER, weapon: null },
      defender: { flags: F_SET('', MUNKIL) },
    })
    expect(r.ok).toBe(true)
  })

  it('MENONL + class<CARETAKER + 무기 없음(맨손)이면 거부한다', () => {
    const r = checkTargetImmunityPost({
      attacker: { class: FIGHTER, weapon: null },
      defender: { flags: F_SET('', MENONL) },
    })
    expect(r.ok).toBe(false)
  })

  it('MENONL + class<CARETAKER + 무기 adjustment<1이면 거부한다', () => {
    const r = checkTargetImmunityPost({
      attacker: { class: FIGHTER, weapon: { adjustment: 0 } },
      defender: { flags: F_SET('', MENONL) },
    })
    expect(r.ok).toBe(false)
  })

  it('MENONL + 마법무기(adjustment>=1)면 허용한다', () => {
    const r = checkTargetImmunityPost({
      attacker: { class: FIGHTER, weapon: { adjustment: 1 } },
      defender: { flags: F_SET('', MENONL) },
    })
    expect(r.ok).toBe(true)
  })

  it('MENONL + class>=CARETAKER면 무기 없어도 허용한다(운영진 면제)', () => {
    const r = checkTargetImmunityPost({
      attacker: { class: CARETAKER, weapon: null },
      defender: { flags: F_SET('', MENONL) },
    })
    expect(r.ok).toBe(true)
  })

  it('플래그 없는 몬스터는 허용하고 쿨다운 증분은 0이다', () => {
    const r = checkTargetImmunityPost({
      attacker: { class: FIGHTER, weapon: null },
      defender: { flags: '' },
    })
    expect(r).toEqual({ ok: true, cooldownIncrement: 0 })
  })

  it('순수 함수: 입력 객체를 변형하지 않는다', () => {
    const defender = { flags: '' }
    const attacker = { class: FIGHTER, weapon: null }
    checkTargetImmunityPost({ attacker, defender })
    expect(defender).toEqual({ flags: '' })
    expect(attacker).toEqual({ class: FIGHTER, weapon: null })
  })
})

// 방 flags를 number[] + setFlag(door.ts)로 구성한다 — hex/F_ISSET 관용과 분리.
function roomWith(...bits: number[]): { flags: number[] } {
  const flags: number[] = []
  for (const bit of bits) setFlag(flags, bit)
  return { flags }
}
const plainRoom = (): { flags: number[] } => ({ flags: [] })

describe('checkPvpGate (player→player 3중 게이트)', () => {
  it('RNOKIL 방(number[]+setFlag)에서는 무조건 거부한다', () => {
    const r = checkPvpGate({
      attacker: { flags: F_SET('', PCHAOS), level: 1 },
      defender: { flags: F_SET('', PCHAOS), level: 1 },
      room: roomWith(RNOKIL),
      checkWarResult: false,
    })
    expect(r.ok).toBe(false)
  })

  it('공격자가 선(비 PCHAOS)하고 level<128이고 비 RSUVIV면 거부한다', () => {
    const r = checkPvpGate({
      attacker: { flags: '', level: 1 },
      defender: { flags: F_SET('', PCHAOS), level: 1 },
      room: plainRoom(),
      checkWarResult: false,
    })
    expect(r.ok).toBe(false)
  })

  it('대상이 선(비 PCHAOS)하고 공격자 level<128이고 비 RSUVIV면 거부한다', () => {
    const r = checkPvpGate({
      attacker: { flags: F_SET('', PCHAOS), level: 1 },
      defender: { flags: '', level: 1 },
      room: plainRoom(),
      checkWarResult: false,
    })
    expect(r.ok).toBe(false)
  })

  it('공격자 level>=128이면 선악 게이트를 통과한다', () => {
    const r = checkPvpGate({
      attacker: { flags: '', level: 128 },
      defender: { flags: '', level: 1 },
      room: plainRoom(),
      checkWarResult: false,
    })
    expect(r.ok).toBe(true)
  })

  it('RSUVIV 방(number[]+setFlag)에서는 선악 게이트를 통과한다', () => {
    const r = checkPvpGate({
      attacker: { flags: '', level: 1 },
      defender: { flags: '', level: 1 },
      room: roomWith(RSUVIV),
      checkWarResult: false,
    })
    expect(r.ok).toBe(true)
  })

  it('양측 PCHAOS면 선악 게이트를 통과한다', () => {
    const r = checkPvpGate({
      attacker: { flags: F_SET('', PCHAOS), level: 1 },
      defender: { flags: F_SET('', PCHAOS), level: 1 },
      room: plainRoom(),
      checkWarResult: false,
    })
    expect(r.ok).toBe(true)
  })

  it('비-패거리: 선악 게이트 적용 — 선한 공격자면 거부(checkWarResult 무관)', () => {
    const r = checkPvpGate({
      attacker: { flags: '', level: 1 },
      defender: { flags: '', level: 1 },
      room: plainRoom(),
      checkWarResult: true, // 비-패거리라 무시됨
    })
    expect(r.ok).toBe(false)
  })

  it('양측 패거리 + 서로 전쟁 중인 쌍(checkWarResult=false): 선악 게이트 스킵 → 선한 양측이어도 허용', () => {
    const r = checkPvpGate({
      attacker: { flags: F_SET('', PFAMIL), level: 1 }, // 선(비 PCHAOS) + PFAMIL
      defender: { flags: F_SET('', PFAMIL), level: 1 }, // 선 + PFAMIL
      room: plainRoom(),
      checkWarResult: false,
    })
    expect(r.ok).toBe(true)
  })

  it('양측 패거리 + 전쟁 쌍 아님(checkWarResult=true): 선악 게이트 적용 → 선한 공격자 거부', () => {
    const r = checkPvpGate({
      attacker: { flags: F_SET('', PFAMIL), level: 1 },
      defender: { flags: F_SET('', PFAMIL), level: 1 },
      room: plainRoom(),
      checkWarResult: true,
    })
    expect(r.ok).toBe(false)
  })

  it('성립 시 쿨다운 +3 증분을 constants.ts 상수로 반환한다', () => {
    const r = checkPvpGate({
      attacker: { flags: F_SET('', PCHAOS), level: 1 },
      defender: { flags: F_SET('', PCHAOS), level: 1 },
      room: plainRoom(),
      checkWarResult: false,
    })
    expect(r).toEqual({ ok: true, cooldownIncrement: PVP_COOLDOWN_INCREMENT })
    expect(PVP_COOLDOWN_INCREMENT).toBe(3)
  })

  it('순수 함수: 입력 room.flags를 변형하지 않는다', () => {
    const room = roomWith(RSUVIV)
    const before = [...room.flags]
    checkPvpGate({
      attacker: { flags: F_SET('', PCHAOS), level: 1 },
      defender: { flags: F_SET('', PCHAOS), level: 1 },
      room,
      checkWarResult: false,
    })
    expect(room.flags).toEqual(before)
  })
})

/**
 * check_war 순수 이식 — command12.c:430-449 대조. AT_WAR는 두 패거리 번호를 `f1 * 16 + f2`로 담는다
 * (war_family1 = AT_WAR/16, war_family2 = AT_WAR%16). 1(true)은 "전쟁 쌍이 아님·전쟁 없음", 0(false)은
 * "서로 전쟁 중인 두 패거리"다.
 */
describe('checkWar (command12.c:430-449)', () => {
  const AT_WAR_2_3 = 2 * 16 + 3

  it('어느 쪽 패거리 번호가 0이면 전쟁 중이어도 true다', () => {
    expect(checkWar(0, 3, AT_WAR_2_3)).toBe(true)
    expect(checkWar(2, 0, AT_WAR_2_3)).toBe(true)
    expect(checkWar(0, 0, AT_WAR_2_3)).toBe(true)
  })

  it('atWar가 0(전쟁 없음)이면 true다', () => {
    expect(checkWar(2, 3, 0)).toBe(true)
    expect(checkWar(3, 2, 0)).toBe(true)
  })

  it('전쟁 중인 두 패거리 쌍은 양방향 모두 false다', () => {
    expect(checkWar(2, 3, AT_WAR_2_3)).toBe(false)
    expect(checkWar(3, 2, AT_WAR_2_3)).toBe(false)
  })

  it('전쟁 쌍이 아닌 패거리 조합은 true다', () => {
    expect(checkWar(2, 4, AT_WAR_2_3)).toBe(true)
    expect(checkWar(1, 3, AT_WAR_2_3)).toBe(true)
    expect(checkWar(2, 2, AT_WAR_2_3)).toBe(true)
  })

  it('atWar를 생략하면(포트에 전쟁 선포 없음) 어떤 번호 쌍이든 true다', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 15 }), fc.integer({ min: 0, max: 15 }), (a, b) => {
        expect(checkWar(a, b)).toBe(true)
      }),
    )
  })
})

/**
 * 원본 분기 참조 구현 — command5.c:175-204의 if/else if 구조를 그대로 옮긴다. checkPvpGate의
 * `consentApplies` 축약이 원본 분기와 같은 결정을 내는지 property로 대조한다.
 */
function referencePvpGate(input: PvpGateInput): { ok: boolean; reason?: string } {
  const { attacker: ply, defender: crt, room, checkWarResult } = input
  if (hasFlag(room.flags, RNOKIL)) return { ok: false, reason: '이 곳에서는 싸울 수 없습니다.' }
  const alignmentChecks = (): { ok: boolean; reason?: string } | null => {
    if (!F_ISSET(ply.flags, PCHAOS) && ply.level < 128 && !hasFlag(room.flags, RSUVIV)) {
      return { ok: false, reason: '당신은 선하다는걸 아세요.' }
    }
    if (!F_ISSET(crt.flags, PCHAOS) && ply.level < 128 && !hasFlag(room.flags, RSUVIV)) {
      return { ok: false, reason: '그 사용자는 선해서 공격할 수 없습니다.' }
    }
    return null
  }
  if (!F_ISSET(ply.flags, PFAMIL) || !F_ISSET(crt.flags, PFAMIL)) {
    const rejected = alignmentChecks()
    if (rejected) return rejected
  } else if (checkWarResult) {
    const rejected = alignmentChecks()
    if (rejected) return rejected
  }
  return { ok: true }
}

describe('checkPvpGate ≡ 원본 분기 참조 구현 (property)', () => {
  const flagsOf = (chaos: boolean, family: boolean): string => {
    let f = ''
    if (chaos) f = F_SET(f, PCHAOS)
    if (family) f = F_SET(f, PFAMIL)
    return f
  }

  it('PCHAOS×2·PFAMIL×2·level 127/128 경계·RNOKIL·RSUVIV·checkWarResult 전 조합에서 결정이 같다', () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        fc.constantFrom(1, 126, 127, 128, 129, 200),
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        (aChaos, dChaos, aFamily, dFamily, level, noKill, survive, checkWarResult) => {
          const bits: number[] = []
          if (noKill) bits.push(RNOKIL)
          if (survive) bits.push(RSUVIV)
          const input: PvpGateInput = {
            attacker: { flags: flagsOf(aChaos, aFamily), level },
            defender: { flags: flagsOf(dChaos, dFamily), level: 1 },
            room: roomWith(...bits),
            checkWarResult,
          }
          const expected = referencePvpGate(input)
          const actual = checkPvpGate(input)
          expect(actual.ok).toBe(expected.ok)
          if (actual.ok) expect(actual.cooldownIncrement).toBe(PVP_COOLDOWN_INCREMENT)
          else expect(actual.reason).toBe(expected.reason)
        },
      ),
      { numRuns: 500 },
    )
  })
})

/**
 * 주문 원본 분기 참조 구현 — magic1.c:1048-1077 `offensive_spell`의 PLAYER→PLAYER 분기를 그대로 옮긴다.
 * 근접(command5.c:175-201)과 달리 문구가 다르고, `level < 128` 조건이 없으며, RNOKIL 다음에 저레벨 보호
 * (:1053-1056)가 있다. 통과해도 쿨다운 증분이 없다.
 */
function referenceSpellPvpGate(input: PvpGateInput): { ok: boolean; reason?: string } {
  const { attacker: ply, defender: crt, room, checkWarResult } = input
  if (hasFlag(room.flags, RNOKIL)) return { ok: false, reason: '이 방에선 전투가 금지되있습니다.' }
  if (Math.trunc((ply.level + 3) / 4) < 4 && Math.trunc((crt.level + 3) / 4) > 5) {
    return { ok: false, reason: '!! 좋아요.. 죽을려면 무슨짓을 못하겠어요. !!' }
  }
  const alignmentChecks = (): { ok: boolean; reason?: string } | null => {
    if (!F_ISSET(ply.flags, PCHAOS) && !hasFlag(room.flags, RSUVIV)) {
      return { ok: false, reason: '미안하지만 당신은 선합니다.' }
    }
    if (!F_ISSET(crt.flags, PCHAOS) && !hasFlag(room.flags, RSUVIV)) {
      return { ok: false, reason: '미안하지만 그사람은 선합니다.' }
    }
    return null
  }
  if (!F_ISSET(ply.flags, PFAMIL) || !F_ISSET(crt.flags, PFAMIL)) {
    const rejected = alignmentChecks()
    if (rejected) return rejected
  } else if (checkWarResult) {
    const rejected = alignmentChecks()
    if (rejected) return rejected
  }
  return { ok: true }
}

describe('checkPvpGate — 규칙표', () => {
  const flagsOf = (chaos: boolean, family: boolean): string => {
    let f = ''
    if (chaos) f = F_SET(f, PCHAOS)
    if (family) f = F_SET(f, PFAMIL)
    return f
  }

  /** 생성기 축: 양측 PCHAOS·PFAMIL, checkWarResult, RNOKIL, RSUVIV, 공격자 level, 대상 level. */
  const gateInputArb = fc
    .record({
      aChaos: fc.boolean(),
      dChaos: fc.boolean(),
      aFamily: fc.boolean(),
      dFamily: fc.boolean(),
      checkWarResult: fc.boolean(),
      noKill: fc.boolean(),
      survive: fc.boolean(),
      attackerLevel: fc.constantFrom(12, 13, 127, 128),
      defenderLevel: fc.constantFrom(20, 21),
    })
    .map((g): PvpGateInput => {
      const bits: number[] = []
      if (g.noKill) bits.push(RNOKIL)
      if (g.survive) bits.push(RSUVIV)
      return {
        attacker: { flags: flagsOf(g.aChaos, g.aFamily), level: g.attackerLevel },
        defender: { flags: flagsOf(g.dChaos, g.dFamily), level: g.defenderLevel },
        room: roomWith(...bits),
        checkWarResult: g.checkWarResult,
      }
    })

  it('근접 규칙표(MELEE_PVP_RULES)는 command5.c:175-201 참조 구현과 결과가 같다', () => {
    fc.assert(
      fc.property(gateInputArb, (input) => {
        const expected = referencePvpGate(input)
        const actual = checkPvpGate(input, MELEE_PVP_RULES)
        expect(actual.ok).toBe(expected.ok)
        if (actual.ok) expect(actual.cooldownIncrement).toBe(PVP_COOLDOWN_INCREMENT)
        else expect(actual.reason).toBe(expected.reason)
      }),
      { numRuns: 500 },
    )
  })

  it('주문 규칙표(SPELL_PVP_RULES)는 magic1.c:1048-1077 참조 구현과 결과가 같다', () => {
    fc.assert(
      fc.property(gateInputArb, (input) => {
        const expected = referenceSpellPvpGate(input)
        const actual = checkPvpGate(input, SPELL_PVP_RULES)
        expect(actual.ok).toBe(expected.ok)
        if (actual.ok) expect(actual.cooldownIncrement).toBe(0)
        else expect(actual.reason).toBe(expected.reason)
      }),
      { numRuns: 500 },
    )
  })

  const gate = (
    attacker: { flags: string; level: number },
    defender: { flags: string; level: number },
    room: { flags: number[] } = plainRoom(),
  ): PvpGateInput => ({ attacker, defender, room, checkWarResult: true })
  const chaos = F_SET('', PCHAOS)

  describe('근접 기본값(규칙표 생략)', () => {
    it('RNOKIL 문구는 "이 곳에서는 싸울 수 없습니다."다', () => {
      const r = checkPvpGate(
        gate({ flags: chaos, level: 1 }, { flags: chaos, level: 1 }, roomWith(RNOKIL)),
      )
      expect(r).toEqual({ ok: false, reason: '이 곳에서는 싸울 수 없습니다.' })
    })

    it('선한 공격자·선한 대상 문구가 근접 원문이다', () => {
      expect(checkPvpGate(gate({ flags: '', level: 1 }, { flags: chaos, level: 1 }))).toEqual({
        ok: false,
        reason: '당신은 선하다는걸 아세요.',
      })
      expect(checkPvpGate(gate({ flags: chaos, level: 1 }, { flags: '', level: 1 }))).toEqual({
        ok: false,
        reason: '그 사용자는 선해서 공격할 수 없습니다.',
      })
    })

    it('통과 시 쿨다운 증분 +3, 공격자 level 128은 선악 검사를 건너뛴다', () => {
      expect(checkPvpGate(gate({ flags: '', level: 128 }, { flags: '', level: 1 }))).toEqual({
        ok: true,
        cooldownIncrement: 3,
      })
    })

    it('저레벨 보호가 없다 — 시전자 12·대상 21도 통과한다', () => {
      expect(checkPvpGate(gate({ flags: chaos, level: 12 }, { flags: chaos, level: 21 })).ok).toBe(
        true,
      )
    })

    it('규칙표를 생략하면 MELEE_PVP_RULES와 같다', () => {
      const input = gate({ flags: '', level: 1 }, { flags: chaos, level: 1 })
      expect(checkPvpGate(input)).toEqual(checkPvpGate(input, MELEE_PVP_RULES))
    })
  })

  describe('주문 규칙(SPELL_PVP_RULES)', () => {
    it('RNOKIL 문구는 "이 방에선 전투가 금지되있습니다."다', () => {
      const r = checkPvpGate(
        gate({ flags: chaos, level: 50 }, { flags: chaos, level: 50 }, roomWith(RNOKIL)),
        SPELL_PVP_RULES,
      )
      expect(r).toEqual({ ok: false, reason: '이 방에선 전투가 금지되있습니다.' })
    })

    it('선한 시전자·선한 대상 문구가 주문 원문이다', () => {
      expect(
        checkPvpGate(gate({ flags: '', level: 50 }, { flags: chaos, level: 50 }), SPELL_PVP_RULES),
      ).toEqual({ ok: false, reason: '미안하지만 당신은 선합니다.' })
      expect(
        checkPvpGate(gate({ flags: chaos, level: 50 }, { flags: '', level: 50 }), SPELL_PVP_RULES),
      ).toEqual({ ok: false, reason: '미안하지만 그사람은 선합니다.' })
    })

    it('통과 시 쿨다운 증분은 0이다', () => {
      expect(
        checkPvpGate(
          gate({ flags: chaos, level: 50 }, { flags: chaos, level: 50 }),
          SPELL_PVP_RULES,
        ),
      ).toEqual({ ok: true, cooldownIncrement: 0 })
    })

    it('level 128 시전자도 선악 검사를 받는다', () => {
      expect(
        checkPvpGate(gate({ flags: '', level: 128 }, { flags: chaos, level: 50 }), SPELL_PVP_RULES),
      ).toEqual({ ok: false, reason: '미안하지만 당신은 선합니다.' })
    })

    it('저레벨 보호 경계 — 시전자 12·대상 21은 거부한다', () => {
      expect(
        checkPvpGate(
          gate({ flags: chaos, level: 12 }, { flags: chaos, level: 21 }),
          SPELL_PVP_RULES,
        ),
      ).toEqual({ ok: false, reason: '!! 좋아요.. 죽을려면 무슨짓을 못하겠어요. !!' })
    })

    it('저레벨 보호 경계 — 시전자 13·대상 21은 통과한다', () => {
      expect(
        checkPvpGate(
          gate({ flags: chaos, level: 13 }, { flags: chaos, level: 21 }),
          SPELL_PVP_RULES,
        ).ok,
      ).toBe(true)
    })

    it('저레벨 보호 경계 — 시전자 12·대상 20은 통과한다', () => {
      expect(
        checkPvpGate(
          gate({ flags: chaos, level: 12 }, { flags: chaos, level: 20 }),
          SPELL_PVP_RULES,
        ).ok,
      ).toBe(true)
    })

    it('판정 순서는 RNOKIL → 저레벨 → 선악이다', () => {
      // 셋 모두 걸리는 입력: RNOKIL이 먼저다.
      expect(
        checkPvpGate(
          gate({ flags: '', level: 12 }, { flags: '', level: 21 }, roomWith(RNOKIL)),
          SPELL_PVP_RULES,
        ),
      ).toEqual({ ok: false, reason: '이 방에선 전투가 금지되있습니다.' })
      // 저레벨·선악이 걸리는 입력: 저레벨이 먼저다.
      expect(
        checkPvpGate(gate({ flags: '', level: 12 }, { flags: '', level: 21 }), SPELL_PVP_RULES),
      ).toEqual({ ok: false, reason: '!! 좋아요.. 죽을려면 무슨짓을 못하겠어요. !!' })
    })
  })
})
