import { describe, it, expect } from 'vitest'
import { resolveHpMax, resolveMpMax, type Character } from 'shared'
import { setFlag } from '../world/door.js'
import { regenVitals, BARBARIAN, MAGE } from './regen.js'
import { RHEALR } from '../world/roomFlags.js'

/**
 * HP/MP 재생 산술 테스트 — 원본 player.c:588-604 이식.
 *
 * SUT는 순수 함수 `regenVitals`(입력 char를 변형하지 않고 재생 결과 새 Character를 반환)다.
 * guard·주기는 combat/healthPulse.ts, 케이던스·순회·영속화는 ws/healthPulseWiring.ts 담당이라
 * 여기서 검증하지 않는다.
 */

/** 지정 비트들을 세팅한 방 flags(number[] 바이트 배열)를 만든다. */
function roomFlags(...bits: number[]): number[] {
  const flags: number[] = [0, 0]
  for (const b of bits) setFlag(flags, b)
  return flags
}

/** 유효 Character 픽스처. stats=[STR,DEX,CON,INT,PTY]; con=stats[2], int=stats[3]. */
function makeChar(overrides: Partial<Character> = {}): Character {
  return {
    _id: 'char-1',
    name: '타이',
    class: 4,
    race: 2,
    stats: [10, 10, 10, 10, 10],
    gold: 0,
    currentRoom: 1,
    level: 10,
    hpCurrent: 10,
    mpCurrent: 10,
    experience: 0,
    // v5 spell store 시드(빈 지식 비트마스크·realm [0,0,0,0]) — Character required 필드 충족.
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: 3,
    accountId: 'acc-1',
    status: 'active',
    alignment: 1,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
    ...overrides,
  }
}

/** 소비 시점 틱. 잠력격발 활성 판정 기준이다. */
const NOW = 1000

/** stats 5-tuple에서 con/int만 오버라이드한다. */
function withStats(con: number, int: number): [number, number, number, number, number] {
  return [10, 10, con, int, 10]
}

describe('regenVitals — 정상 방 재생량', () => {
  it('검사(fighter): con·int 보너스 없음 → hp+5, mp+5', () => {
    // class 4, level 10: hpMax=83, mpMax=54(둘 다 여유). hpGain=max(4,5+0+0)=5, mpGain=5.
    const char = makeChar({ class: 4, stats: withStats(10, 10), hpCurrent: 10, mpCurrent: 10 })
    const result = regenVitals(char, { flags: roomFlags() }, NOW)
    expect(result.hpCurrent).toBe(15)
    expect(result.mpCurrent).toBe(15)
  })

  it('권법가(barbarian=2): hp에 +2 클래스 보너스 + con 보너스 반영 → hp+8', () => {
    // class 2, con=15 → bonusOf(15)=1. hpGain=max(4, 5+1+2)=8. mpGain=max(4,5+0+0)=5.
    expect(BARBARIAN).toBe(2)
    const char = makeChar({ class: 2, level: 20, stats: withStats(15, 10), hpCurrent: 10, mpCurrent: 10 })
    const result = regenVitals(char, { flags: roomFlags() }, NOW)
    expect(result.hpCurrent).toBe(18)
    expect(result.mpCurrent).toBe(15)
  })

  it('도술사(mage=5): mp에 +2 클래스 보너스 + int>17 반영 → mp+8', () => {
    // class 5, int=18(>17 → +1). mpGain=max(4, 5+1+2)=8. hpGain=max(4,5+0+0)=5.
    expect(MAGE).toBe(5)
    const char = makeChar({ class: 5, level: 20, stats: withStats(10, 18), hpCurrent: 10, mpCurrent: 10 })
    const result = regenVitals(char, { flags: roomFlags() }, NOW)
    expect(result.hpCurrent).toBe(15)
    expect(result.mpCurrent).toBe(18)
  })

  it('con 낮음(음수 보너스): MAX(4,…) 바닥이 발동 → hp+4', () => {
    // class 1, con=3 → bonusOf(3)=-3. 5+(-3)+0=2 → max(4,2)=4. mpGain=max(4,5+0+0)=5.
    const char = makeChar({ class: 1, level: 10, stats: withStats(3, 3), hpCurrent: 10, mpCurrent: 10 })
    const result = regenVitals(char, { flags: roomFlags() }, NOW)
    expect(result.hpCurrent).toBe(14)
    expect(result.mpCurrent).toBe(15)
  })

  it('int 경계 17/18: 17은 +0, 18은 +1 (비-도술사에서 int 항 분리)', () => {
    const base = { class: 1, level: 10, hpCurrent: 10, mpCurrent: 10 }
    const int17 = regenVitals(
      makeChar({ ...base, stats: withStats(10, 17) }),
      { flags: roomFlags() },
      NOW,
    )
    const int18 = regenVitals(
      makeChar({ ...base, stats: withStats(10, 18) }),
      { flags: roomFlags() },
      NOW,
    )
    expect(int17.mpCurrent).toBe(15) // 5+0+0
    expect(int18.mpCurrent).toBe(16) // 5+1+0
  })

  it('입력 char를 변형하지 않는다(순수)', () => {
    const char = makeChar({ class: 4, stats: withStats(10, 10), hpCurrent: 10, mpCurrent: 10 })
    const before = structuredClone(char)
    regenVitals(char, { flags: roomFlags() }, NOW)
    expect(char).toEqual(before)
  })
})

describe('regenVitals — RHEALR 방 +100 가산', () => {
  it('RHEALR(bit 13) 방: 정상재생 후 hp/mp 각 +100', () => {
    expect(RHEALR).toBe(13)
    // 무적(class 9) level 20: hpMax=438, mpMax=288(둘 다 +100 후에도 여유). hpGain=5, mpGain=5.
    const char = makeChar({ class: 9, level: 20, stats: withStats(10, 10), hpCurrent: 10, mpCurrent: 10 })
    const result = regenVitals(char, { flags: roomFlags(RHEALR) }, NOW)
    expect(result.hpCurrent).toBe(115) // 10 + 5 + 100
    expect(result.mpCurrent).toBe(115) // 10 + 5 + 100
  })

  it('순서: 정상재생 → RHEALR+100 → 최종 클램프(최대치 초과 안 함)', () => {
    // class 4 level 10: hpMax=83. 10+5+100=115 → clamp 83. mpMax=54 → 54.
    const char = makeChar({ class: 4, level: 10, stats: withStats(10, 10), hpCurrent: 10, mpCurrent: 10 })
    const result = regenVitals(char, { flags: roomFlags(RHEALR) }, NOW)
    expect(result.hpCurrent).toBe(resolveHpMax(char))
    expect(result.mpCurrent).toBe(resolveMpMax(char))
  })
})

describe('regenVitals — 최대치 클램프', () => {
  it('이미 최대치면 초과하지 않고 최대치 유지', () => {
    const char = makeChar({ class: 4, level: 10, stats: withStats(10, 10) })
    const hpMax = resolveHpMax(char)
    const mpMax = resolveMpMax(char)
    const atMax = { ...char, hpCurrent: hpMax, mpCurrent: mpMax }
    const result = regenVitals(atMax, { flags: roomFlags() }, NOW)
    expect(result.hpCurrent).toBe(hpMax)
    expect(result.mpCurrent).toBe(mpMax)
  })

  it('최대치 근처에서 재생이 초과분을 클램프', () => {
    const char = makeChar({ class: 4, level: 10, stats: withStats(10, 10) })
    const hpMax = resolveHpMax(char) // 83
    const near = { ...char, hpCurrent: hpMax - 2, mpCurrent: 10 } // 81 + 5 = 86 → clamp 83
    const result = regenVitals(near, { flags: roomFlags() }, NOW)
    expect(result.hpCurrent).toBe(hpMax)
  })
})

describe('regenVitals — 잠력격발 유효 최대치(#249)', () => {
  const char = makeChar({ class: 4, level: 10, stats: withStats(10, 10) })
  const hpMax = resolveHpMax(char)
  const mpMax = resolveMpMax(char)

  it('활성(now <= until)이면 클램프가 기본 최대치 +100이다', () => {
    const active = { ...char, upDmg: { until: NOW, readyAt: NOW + 1080 } }
    const atMax = { ...active, hpCurrent: hpMax, mpCurrent: mpMax }
    const grown = regenVitals(atMax, { flags: roomFlags() }, NOW)
    expect(grown.hpCurrent).toBe(hpMax + 5)
    expect(grown.mpCurrent).toBe(mpMax + 5)

    const near = { ...active, hpCurrent: hpMax + 98, mpCurrent: mpMax + 98 }
    const clamped = regenVitals(near, { flags: roomFlags() }, NOW)
    expect(clamped.hpCurrent).toBe(hpMax + 100)
    expect(clamped.mpCurrent).toBe(mpMax + 100)
  })

  it('만료(now = until + 1)·비활성이면 기본 최대치로 클램프한다', () => {
    for (const upDmg of [
      { until: NOW - 1, readyAt: NOW + 1080 },
      { until: null, readyAt: NOW },
    ]) {
      const atMax = { ...char, upDmg, hpCurrent: hpMax, mpCurrent: mpMax }
      const result = regenVitals(atMax, { flags: roomFlags() }, NOW)
      expect(result.hpCurrent).toBe(hpMax)
      expect(result.mpCurrent).toBe(mpMax)
    }
  })
})
