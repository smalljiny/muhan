import { describe, it, expect } from 'vitest'
import { resolveHpMax, resolveMpMax, type Character, type RoomNode } from 'shared'
import type { CombatRng } from './dice.js'
import { seqRng } from './dice.testutil.js'
import { resolvePlayerDot, type PlayerDotContext } from './dot.js'
import { BARBARIAN, MAGE } from './constants.js'
import { INDEFINITE_UNTIL } from './statusEffects.js'
import {
  RPHARM,
  RPPOIS,
  RPMPDR,
  RPBEFU,
  REARTH,
  RFIRER,
  RWATER,
  RWINDR,
} from '../world/roomFlags.js'
import { F_SET, PRFIRE, PBRWAT, PSSHLD, PRCOLD } from '../world/hexFlags.js'

/**
 * dot.ts — 플레이어 DoT resolver(player.c:578~736 분기 B·C) 테스트.
 *
 * 결정적 rng·now·flags 주입으로 오라클 공식(독 hpmax/5 단일화(D6)·질병·위험방 8-MIN(con,2)),
 * 저항 게이트(D7), 분기 C 말단 재생, RPPOIS 무기한 부여(D5), 공격 쿨다운 대입 순서(D14),
 * died·immutability를 검증한다. 분기 A(재생)는 resolveHealthPulse 담당이다.
 */

const NOW = 1000

/** 아무 비트도 없는 플레이어 전투상태 flags(8바이트 hex). */
const NO_FLAGS = '0000000000000000'

/** 지정 비트를 세팅한 8바이트(64비트) room.flags number[]를 만든다. */
function flagsWith(...bits: number[]): number[] {
  const arr = new Array<number>(8).fill(0)
  for (const bit of bits) {
    const idx = Math.floor(bit / 8)
    arr[idx] = (arr[idx] ?? 0) | (1 << (bit % 8))
  }
  return arr
}

/** 지정 P-flag 비트를 세팅한 플레이어 flags hex를 만든다. */
function playerFlags(...bits: number[]): string {
  return bits.reduce((hex, bit) => F_SET(hex, bit), NO_FLAGS)
}

/** 최소 RoomNode shape(flags만 의미) — DoT resolver는 room.flags만 읽는다. */
function makeRoom(flags: number[]): RoomNode {
  return {
    roomId: 1,
    name: '',
    shortDesc: '',
    longDesc: '',
    exits: [],
    items: [],
    flags,
    occupants: new Set<string>(),
    creatures: [],
    permMon: [],
    random: [],
    traffic: 0,
  }
}

/**
 * con 보너스 1(stats[2]=16)·int 10·class4·level7(hpmax 74·mpmax 53) 기준 캐릭터.
 * 말단 재생량: hp max(1,3+1)=4, mp max(1,2)=2.
 */
function makeChar(overrides: Partial<Character> = {}): Character {
  return {
    _id: 'char-1',
    name: '테스토스',
    class: 4,
    race: 1,
    stats: [16, 18, 16, 10, 14],
    gold: 0,
    currentRoom: 1,
    hpCurrent: 50,
    mpCurrent: 20,
    level: 7,
    experience: 0,
    // v5 spell store 시드(빈 지식 비트마스크·realm [0,0,0,0]) — Character required 필드 충족.
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: 2,
    accountId: 'acct-1',
    status: 'active',
    alignment: 1,
    ...overrides,
  }
}

/** 활성 poison(until>now). */
const ACTIVE_POISON = { poison: { until: NOW + 100, interval: 30 } }
/** 활성 disease(until>now). */
const ACTIVE_DISEASE = { disease: { until: NOW + 100, interval: 20 } }

/** 고정 roll을 반환하고 (min,max) 호출 인자를 기록하는 rng 스텁. */
function fixedRng(roll: number, calls: Array<[number, number]> = []): CombatRng {
  return (min, max) => {
    calls.push([min, max])
    return roll
  }
}

function ctxOf(rng: CombatRng, flags: string = NO_FLAGS): PlayerDotContext {
  return { rng, now: NOW, flags }
}

/** 기준 캐릭터의 독 굴림 상한 trunc(hpmax/5)(D6 단일 공식). */
const POISON_MAX = Math.trunc(resolveHpMax(makeChar()) / 5)

describe('resolvePlayerDot — 분기 A(비-harm·비-ill)', () => {
  it('재생은 resolveHealthPulse 담당이라 변화 없이 반환한다', () => {
    const char = makeChar({ hpCurrent: 30 })
    const result = resolvePlayerDot(char, makeRoom(flagsWith()), ctxOf(fixedRng(10)))

    expect(result.character).toBe(char)
    expect(result.died).toBe(false)
    expect(result.attackCooldownSec).toBeNull()
  })
})

describe('resolvePlayerDot — 분기 B(비-harm·ill)', () => {
  it('독만: MAX(1, rng(1,trunc(hpmax/5)) - con) 차감, 쿨다운 없음', () => {
    const char = makeChar({ statusEffects: ACTIVE_POISON })
    const calls: Array<[number, number]> = []
    // roll 10, con 1 → 9.
    const result = resolvePlayerDot(char, makeRoom(flagsWith()), ctxOf(fixedRng(10, calls)))

    expect(result.character.hpCurrent).toBe(41)
    expect(calls).toEqual([[1, POISON_MAX]])
    expect(result.attackCooldownSec).toBeNull()
  })

  it('MAX(1,…) 하한 — con 보너스가 roll을 상쇄해도 최소 1 피해', () => {
    const char = makeChar({ statusEffects: ACTIVE_POISON })
    const result = resolvePlayerDot(char, makeRoom(flagsWith()), ctxOf(fixedRng(1)))

    expect(result.character.hpCurrent).toBe(49)
  })

  it('질병만: 쿨다운 dice(1,6,3) 굴림 뒤 MAX(1, rng(1,6) - con) 차감', () => {
    const char = makeChar({ statusEffects: ACTIVE_DISEASE })
    // 굴림 순서: 쿨다운 dice(1,6,3) → 질병 피해 rng(1,6).
    const result = resolvePlayerDot(char, makeRoom(flagsWith()), ctxOf(seqRng([2, 5])))

    expect(result.attackCooldownSec).toBe(5)
    expect(result.character.hpCurrent).toBe(46)
  })

  it('독+질병: 독 → 질병 쿨다운 → 질병 피해 순으로 굴리고 두 피해를 누적한다', () => {
    const char = makeChar({ statusEffects: { ...ACTIVE_POISON, ...ACTIVE_DISEASE } })
    // 독 10→9, 쿨다운 4→7, 질병 5→4.
    const result = resolvePlayerDot(char, makeRoom(flagsWith()), ctxOf(seqRng([10, 4, 5])))

    expect(result.character.hpCurrent).toBe(37)
    expect(result.attackCooldownSec).toBe(7)
  })

  it('만료된 독(until<now)은 ill이 아니다 — 변화 없음', () => {
    const char = makeChar({
      hpCurrent: 40,
      statusEffects: { poison: { until: NOW - 1, interval: 30 } },
    })
    const result = resolvePlayerDot(char, makeRoom(flagsWith()), ctxOf(fixedRng(10)))

    expect(result.character.hpCurrent).toBe(40)
  })
})

describe('resolvePlayerDot — 분기 C RPPOIS(D5)', () => {
  it('무기한 poison을 부여하고 같은 틱 독 피해를 준 뒤, 부여 전 ill(false)로 말단 재생한다', () => {
    const char = makeChar()
    const calls: Array<[number, number]> = []
    const room = makeRoom(flagsWith(RPHARM, RPPOIS))
    const result = resolvePlayerDot(char, room, ctxOf(fixedRng(10, calls)))

    expect(result.character.statusEffects?.poison).toEqual({ until: INDEFINITE_UNTIL, interval: 0 })
    expect(calls).toEqual([[1, POISON_MAX]])
    // hp 50 - 독 9 + 말단 재생 4 = 45. mp 20 + 2 = 22(RPPOIS는 무형 흡수를 막아 prot 유지).
    expect(result.character.hpCurrent).toBe(45)
    expect(result.character.mpCurrent).toBe(22)
  })

  it('이미 독이 있으면(ill) 말단 재생은 없다', () => {
    const char = makeChar({ statusEffects: ACTIVE_POISON })
    const result = resolvePlayerDot(char, makeRoom(flagsWith(RPHARM, RPPOIS)), ctxOf(fixedRng(10)))

    expect(result.character.hpCurrent).toBe(41)
    expect(result.character.mpCurrent).toBe(20)
  })

  it('독 피해로 hp<1이 되면 뒤이은 말단 재생과 무관하게 died(오라클 die 체크포인트)', () => {
    const char = makeChar({ hpCurrent: 9 })
    const result = resolvePlayerDot(char, makeRoom(flagsWith(RPHARM, RPPOIS)), ctxOf(fixedRng(10)))

    expect(result.died).toBe(true)
    expect(result.character.hpCurrent).toBe(0)
  })
})

describe('resolvePlayerDot — 분기 C 공격 쿨다운(D14)', () => {
  it.each([
    { rolls: [1, 2], expected: 6 },
    { rolls: [5, 4], expected: 9 },
  ])('RPBEFU 단독: max(dice(2,6,0),6) — rolls $rolls → $expected', ({ rolls, expected }) => {
    const result = resolvePlayerDot(
      makeChar(),
      makeRoom(flagsWith(RPHARM, RPBEFU)),
      ctxOf(seqRng(rolls)),
    )

    expect(result.attackCooldownSec).toBe(expected)
  })

  it('RPBEFU+독+질병: RPBEFU dice → 독 → 질병 쿨다운 → 질병 피해 순, 질병 쿨다운이 이긴다', () => {
    const char = makeChar({ statusEffects: { ...ACTIVE_POISON, ...ACTIVE_DISEASE } })
    // RPBEFU [5,4]→9, 독 10→9, 질병 쿨다운 1→4, 질병 5→4.
    const result = resolvePlayerDot(
      char,
      makeRoom(flagsWith(RPHARM, RPBEFU)),
      ctxOf(seqRng([5, 4, 10, 1, 5])),
    )

    expect(result.attackCooldownSec).toBe(4)
    expect(result.character.hpCurrent).toBe(37)
  })
})

describe('resolvePlayerDot — 분기 C realm 저항 게이트(D7)·말단 hp', () => {
  it.each([
    { name: 'RFIRER/PRFIRE', realm: RFIRER, resist: PRFIRE },
    { name: 'RWATER/PBRWAT', realm: RWATER, resist: PBRWAT },
    { name: 'REARTH/PSSHLD', realm: REARTH, resist: PSSHLD },
    { name: 'RWINDR/PRCOLD', realm: RWINDR, resist: PRCOLD },
  ])('$name: 무저항이면 8-MIN(con,2), 저항하면 피해 대신 !ill 재생', ({ realm, resist }) => {
    const room = makeRoom(flagsWith(RPHARM, realm))
    const unresisted = resolvePlayerDot(makeChar(), room, ctxOf(fixedRng(10)))
    const resisted = resolvePlayerDot(makeChar(), room, ctxOf(fixedRng(10), playerFlags(resist)))

    expect(unresisted.character.hpCurrent).toBe(43)
    expect(resisted.character.hpCurrent).toBe(54)
  })

  it('저항한 realm 외에 무저항 realm이 하나라도 있으면 피해(else-if 체인)', () => {
    const room = makeRoom(flagsWith(RPHARM, RFIRER, RWATER))
    const result = resolvePlayerDot(makeChar(), room, ctxOf(fixedRng(10), playerFlags(PRFIRE)))

    expect(result.character.hpCurrent).toBe(43)
  })

  it('저항해도 ill이면 hp 재생 없음', () => {
    const char = makeChar({ statusEffects: ACTIVE_DISEASE })
    const room = makeRoom(flagsWith(RPHARM, RFIRER))
    // 질병 쿨다운 1, 질병 피해 5→4.
    const result = resolvePlayerDot(char, room, ctxOf(seqRng([1, 5]), playerFlags(PRFIRE)))

    expect(result.character.hpCurrent).toBe(46)
  })

  it('RPHARM 단독 방은 무형 흡수 8-MIN(con,2) — con 보너스 7도 2로 캡', () => {
    const char = makeChar({ stats: [16, 18, 44, 10, 14] })
    const result = resolvePlayerDot(char, makeRoom(flagsWith(RPHARM)), ctxOf(fixedRng(10)))

    expect(result.character.hpCurrent).toBe(44)
  })

  it('realm 플래그만 있고 RPHARM이 없으면 realm 피해 없음', () => {
    const result = resolvePlayerDot(makeChar(), makeRoom(flagsWith(REARTH)), ctxOf(fixedRng(10)))

    expect(result.character.hpCurrent).toBe(50)
  })

  it('말단 재생은 BARBARIAN +2·MAGE(int>17) +3을 더하고 각 최대치로 클램프한다', () => {
    const room = makeRoom(flagsWith(RPHARM, RPBEFU))
    const barbarian = makeChar({ class: BARBARIAN, hpCurrent: 10, mpCurrent: 10 })
    const mage = makeChar({ class: MAGE, stats: [16, 18, 16, 18, 14], mpCurrent: 10 })
    const full = makeChar({
      hpCurrent: resolveHpMax(makeChar()),
      mpCurrent: resolveMpMax(makeChar()),
    })

    expect(resolvePlayerDot(barbarian, room, ctxOf(seqRng([1, 1]))).character.hpCurrent).toBe(16)
    expect(resolvePlayerDot(mage, room, ctxOf(seqRng([1, 1]))).character.mpCurrent).toBe(15)
    const clamped = resolvePlayerDot(full, room, ctxOf(seqRng([1, 1]))).character
    expect([clamped.hpCurrent, clamped.mpCurrent]).toEqual([resolveHpMax(full), resolveMpMax(full)])
  })
})

describe('resolvePlayerDot — 분기 C RPMPDR', () => {
  it('mp를 MIN(mp,3) 드레인하고 재생하지 않는다', () => {
    const result = resolvePlayerDot(
      makeChar(),
      makeRoom(flagsWith(RPHARM, RPMPDR)),
      ctxOf(fixedRng(10)),
    )

    expect(result.character.mpCurrent).toBe(17)
  })

  it('드레인량이 0(mp 0)이어도 mp 재생 else 분기에 들어가지 않는다', () => {
    const char = makeChar({ mpCurrent: 0 })
    const result = resolvePlayerDot(char, makeRoom(flagsWith(RPHARM, RPMPDR)), ctxOf(fixedRng(10)))

    expect(result.character.mpCurrent).toBe(0)
  })
})

describe('resolvePlayerDot — died·immutability', () => {
  it('독 피해로 사망하면 같은 pulse의 질병 쿨다운·피해를 평가하지 않는다(오라클 die가 PDISEA 해제)', () => {
    const char = makeChar({ hpCurrent: 5, statusEffects: { ...ACTIVE_POISON, ...ACTIVE_DISEASE } })
    const calls: Array<[number, number]> = []
    const result = resolvePlayerDot(char, makeRoom(flagsWith()), ctxOf(fixedRng(10, calls)))

    expect(result.died).toBe(true)
    expect(result.attackCooldownSec).toBeNull()
    expect(calls).toEqual([[1, POISON_MAX]])
  })

  it('RPBEFU 쿨다운은 사망 전에 대입되므로 독 사망 뒤에도 유지된다', () => {
    const char = makeChar({ hpCurrent: 5, statusEffects: ACTIVE_POISON })
    // RPBEFU [5,4]→9, 독 10→9(사망).
    const result = resolvePlayerDot(
      char,
      makeRoom(flagsWith(RPHARM, RPBEFU)),
      ctxOf(seqRng([5, 4, 10])),
    )

    expect(result.died).toBe(true)
    expect(result.attackCooldownSec).toBe(9)
  })

  it('died는 클램프 전 raw hp<1이고 hpCurrent는 0으로 클램프된다', () => {
    const atOne = resolvePlayerDot(
      makeChar({ hpCurrent: 10, statusEffects: ACTIVE_POISON }),
      makeRoom(flagsWith()),
      ctxOf(fixedRng(10)),
    )
    const below = resolvePlayerDot(
      makeChar({ hpCurrent: 5, statusEffects: ACTIVE_POISON }),
      makeRoom(flagsWith()),
      ctxOf(fixedRng(10)),
    )

    expect([atOne.died, atOne.character.hpCurrent]).toEqual([false, 1])
    expect([below.died, below.character.hpCurrent]).toEqual([true, 0])
  })

  it('입력 Character를 변형하지 않고 새 참조를 반환한다', () => {
    const char = makeChar({ statusEffects: { ...ACTIVE_DISEASE } })
    const snapshot = structuredClone(char)
    const result = resolvePlayerDot(
      char,
      makeRoom(flagsWith(RPHARM, RPPOIS, RPMPDR)),
      ctxOf(fixedRng(3)),
    )

    expect(char).toEqual(snapshot)
    expect(result.character).not.toBe(char)
  })
})
