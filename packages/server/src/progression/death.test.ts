import { describe, it, expect } from 'vitest'
import { neededExp, resolveHpMax, resolveMpMax, type Character } from 'shared'
import { applyPlayerDeath, assertReviveRoom, DEFAULT_REVIVE_ROOM } from './death.js'
import { INDEFINITE_UNTIL } from '../combat/statusEffects.js'
import { loadWorldGraph } from '../world/worldGraph.js'

/**
 * PvE 사망 페널티 seam(applyPlayerDeath) 단위 테스트.
 *
 * 호출자 없는 순수 소비자(creatureDeath.ts 선례) — exp 손실·레벨 유지(D7 차이)·부활·상태 회복을
 * 검증한다. 손실 테스트(1·2)와 하한 테스트(3)는 입력 exp를 격리해 expFloor 클램프가 손실 단언을
 * 조용히 덮어쓰지 않게 한다(loss 테스트는 floor보다 충분히 큰 exp, floor 테스트는 floor 근처 exp).
 */

/** 사망 처리 시점 틱. 잠력격발 활성 판정 기준이다. */
const NOW = 1000

/** 유효 Character 픽스처. class·level·exp·room·vitals를 오버라이드로 조정한다. */
function makeChar(overrides: Partial<Character> = {}): Character {
  return {
    _id: 'char-1',
    name: '타이',
    class: 1,
    race: 2,
    stats: [10, 10, 10, 10, 10],
    gold: 100,
    currentRoom: 500,
    level: 10,
    hpCurrent: 5,
    mpCurrent: 3,
    experience: 100_000,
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

describe('applyPlayerDeath — exp 손실(레벨 유지)', () => {
  it('criterion 1: level<20 사망은 exp의 5%(trunc(exp/20))를 깎고 레벨을 유지한다', () => {
    // level=10, exp=100000 → loss=trunc(100000/20)=5000 → 95000. floor=neededExp(8)=1024 미개입.
    const char = makeChar({ level: 10, experience: 100_000 })
    const result = applyPlayerDeath(char, NOW)
    expect(result.experience).toBe(95_000)
    expect(result.level).toBe(10)
  })

  it('criterion 2a: level≥20 & exp/15>10만이면 손실이 10만으로 캡된다', () => {
    // level=20, exp=2,000,000 → exp/15=133333>100000 → loss 100000 → 1,900,000. floor 미개입.
    const char = makeChar({ level: 20, experience: 2_000_000 })
    const result = applyPlayerDeath(char, NOW)
    expect(result.experience).toBe(1_900_000)
    expect(result.level).toBe(20)
  })

  it('criterion 2b: level≥20 & exp/15≤10만이면 trunc(exp/15)를 깎는다', () => {
    // level=20, exp=1,000,000 → trunc(exp/15)=66666 → 933,334. floor=neededExp(18)=6144 미개입.
    const char = makeChar({ level: 20, experience: 1_000_000 })
    const result = applyPlayerDeath(char, NOW)
    expect(result.experience).toBe(933_334)
    expect(result.level).toBe(20)
  })
})

describe('applyPlayerDeath — exp 하한(down_level 미호출)', () => {
  it('criterion 3: 손실이 exp를 임계 아래로 내리면 하한 neededExp(level-2)으로 되끌어올리고 레벨 강등 없음', () => {
    // level=10, exp=neededExp(8)=1024 → loss=trunc(1024/20)=51 → 973 < 1024 → 하한 1024로 복원.
    const floor = neededExp(8)
    const char = makeChar({ level: 10, experience: floor })
    const result = applyPlayerDeath(char, NOW)
    expect(result.experience).toBe(floor)
    expect(result.level).toBe(10) // down_level 미호출 — 레벨 불변
  })
})

describe('applyPlayerDeath — level≤2 경계(OOB 가드)', () => {
  it('criterion 4a: level=1 입력에서 하한이 0으로 가드되어 OOB 없이 처리된다', () => {
    // level=1, exp=100 → loss=trunc(100/20)=5 → 95. floor=0(level-2=-1 가드). 레벨 불변.
    const char = makeChar({ level: 1, experience: 100 })
    const result = applyPlayerDeath(char, NOW)
    expect(result.experience).toBe(95)
    expect(result.level).toBe(1)
  })

  it('criterion 4b: level=2 입력에서 하한이 0으로 가드된다', () => {
    // level=2, exp=100 → loss=5 → 95. floor=0(level-2=0 가드). 레벨 불변.
    const char = makeChar({ level: 2, experience: 100 })
    const result = applyPlayerDeath(char, NOW)
    expect(result.experience).toBe(95)
    expect(result.level).toBe(2)
  })
})

describe('applyPlayerDeath — 부활·회복', () => {
  it('criterion 5a: 주입 reviveRoom으로 부활하고 hp/mp가 풀회복된다', () => {
    const char = makeChar({ level: 15, hpCurrent: 2, mpCurrent: 1, currentRoom: 777 })
    const result = applyPlayerDeath(char, NOW, { reviveRoom: 42 })
    expect(result.currentRoom).toBe(42)
    expect(result.hpCurrent).toBe(resolveHpMax(char))
    expect(result.mpCurrent).toBe(resolveMpMax(char))
  })

  it('criterion 5b: reviveRoom 미지정 시 기본 1008로 부활한다', () => {
    const char = makeChar({ currentRoom: 777 })
    const result = applyPlayerDeath(char, NOW)
    expect(result.currentRoom).toBe(1008)
    expect(result.hpCurrent).toBe(resolveHpMax(char))
    expect(result.mpCurrent).toBe(resolveMpMax(char))
  })

  it('reviveRoom=0(유효 방 번호)을 || 대신 ??로 존중한다', () => {
    const char = makeChar()
    const result = applyPlayerDeath(char, NOW, { reviveRoom: 0 })
    expect(result.currentRoom).toBe(0)
  })
})

describe('applyPlayerDeath — 독·질병 해제, 실명 유지(D4)', () => {
  it('poison·disease를 해제하고 blind는 같은 값으로 유지한다(creature.c:468-469)', () => {
    const char = makeChar({
      statusEffects: {
        poison: { until: INDEFINITE_UNTIL, interval: 0 },
        disease: { until: 900, interval: 3 },
        blind: { until: 1200 },
      },
    })
    const result = applyPlayerDeath(char, NOW)
    expect(result.statusEffects).toEqual({ blind: { until: 1200 } })
  })

  it('statusEffects가 없는 입력이면 결과에 statusEffects 키를 새로 만들지 않는다', () => {
    const result = applyPlayerDeath(makeChar(), NOW)
    expect('statusEffects' in result).toBe(false)
  })

  it('상태이상 해제가 입력 문서·입력 statusEffects 객체를 변형하지 않는다', () => {
    const statusEffects = {
      poison: { until: 500, interval: 0 },
      disease: { until: 500, interval: 0 },
      blind: { until: 500 },
    }
    const char = makeChar({ statusEffects })
    const snapshot = structuredClone(char)
    applyPlayerDeath(char, NOW)
    expect(char).toEqual(snapshot)
    expect(char.statusEffects).toBe(statusEffects)
  })
})

describe('applyPlayerDeath — 잠력격발 유지·유효 최대치 부활(D15, #249)', () => {
  it('활성 중 사망하면 hp·mp를 유효 최대치(기본 +100)로 부활시키고 upDmg는 그대로 둔다', () => {
    const upDmg = { until: NOW + 50, readyAt: NOW + 1130 }
    const char = makeChar({ upDmg })
    const result = applyPlayerDeath(char, NOW)
    expect(result.hpCurrent).toBe(resolveHpMax(char) + 100)
    expect(result.mpCurrent).toBe(resolveMpMax(char) + 100)
    expect(result.upDmg).toEqual(upDmg)
  })

  it('만료(now = until + 1) 뒤 사망은 기본 최대치로 부활시키고 정리 전 만료값도 그대로 둔다', () => {
    const upDmg = { until: NOW - 1, readyAt: NOW + 1080 }
    const char = makeChar({ upDmg })
    const result = applyPlayerDeath(char, NOW)
    expect(result.hpCurrent).toBe(resolveHpMax(char))
    expect(result.mpCurrent).toBe(resolveMpMax(char))
    expect(result.upDmg).toEqual(upDmg)
  })
})

describe('applyPlayerDeath — 순수성(입력 무변이)', () => {
  it('criterion 7: 입력 char를 변형하지 않고 distinct 참조를 반환한다', () => {
    const char = makeChar({
      level: 10,
      experience: 100_000,
      currentRoom: 500,
      hpCurrent: 5,
      mpCurrent: 3,
    })
    const snapshot = { ...char }
    const result = applyPlayerDeath(char, NOW)
    expect(result).not.toBe(char) // distinct 참조
    expect(char).toEqual(snapshot) // 입력 필드 전부 불변
    // 출력 측 정체성 필드 보존(docstring 주장: class·level·race·stats·gold 불변).
    expect(result.level).toBe(char.level)
    expect(result.class).toBe(char.class)
    expect(result.race).toBe(char.race)
    expect(result.stats).toEqual(char.stats)
    expect(result.gold).toBe(char.gold)
  })
})

describe("applyPlayerDeath — 사람에게 죽음(killedBy: 'player', creature.c:378·461-462)", () => {
  it('경험치를 잃지 않고 하한 클램프도 하지 않는다', () => {
    // 기본 경로라면 100000 → 95000으로 깎인다. PvP는 그대로다.
    const char = makeChar({ level: 10, experience: 100_000 })
    const result = applyPlayerDeath(char, NOW, { killedBy: 'player' })
    expect(result.experience).toBe(100_000)
    expect(result.level).toBe(10)
  })

  it('hp는 유효 최대치로 회복한다', () => {
    const char = makeChar({ level: 15, hpCurrent: 0 })
    const result = applyPlayerDeath(char, NOW, { killedBy: 'player' })
    expect(result.hpCurrent).toBe(resolveHpMax(char))
  })

  it('mp 하한 경계 — 현재 mp가 trunc(최대/10)보다 작으면 trunc(최대/10)으로 올린다', () => {
    const char = makeChar({ level: 15, mpCurrent: 0 })
    const floor = Math.trunc(resolveMpMax(char) / 10)
    expect(floor).toBeGreaterThan(0) // 픽스처가 경계를 실제로 시험하는지 확인
    const result = applyPlayerDeath(char, NOW, { killedBy: 'player' })
    expect(result.mpCurrent).toBe(floor)
  })

  it('mp 하한 경계 — 현재 mp가 trunc(최대/10)보다 크면 현재 mp를 유지한다', () => {
    const base = makeChar({ level: 15 })
    const floor = Math.trunc(resolveMpMax(base) / 10)
    const char = makeChar({ level: 15, mpCurrent: floor + 1 })
    expect(floor + 1).toBeLessThan(resolveMpMax(char)) // 풀회복과 구분된다
    const result = applyPlayerDeath(char, NOW, { killedBy: 'player' })
    expect(result.mpCurrent).toBe(floor + 1)
  })

  it('잠력격발 활성이면 mp 하한도 유효 최대치(+100) 기준이다', () => {
    const char = makeChar({
      level: 15,
      mpCurrent: 0,
      upDmg: { until: NOW + 50, readyAt: NOW + 1130 },
    })
    const result = applyPlayerDeath(char, NOW, { killedBy: 'player' })
    expect(result.mpCurrent).toBe(Math.trunc((resolveMpMax(char) + 100) / 10))
    expect(result.hpCurrent).toBe(resolveHpMax(char) + 100)
  })

  it('독·질병을 해제하고 실명은 유지하며 부활 방으로 옮긴다', () => {
    const char = makeChar({
      currentRoom: 777,
      statusEffects: {
        poison: { until: INDEFINITE_UNTIL, interval: 0 },
        disease: { until: 900, interval: 3 },
        blind: { until: 1200 },
      },
    })
    const result = applyPlayerDeath(char, NOW, { reviveRoom: 42, killedBy: 'player' })
    expect(result.currentRoom).toBe(42)
    expect(result.statusEffects).toEqual({ blind: { until: 1200 } })
  })

  it('옵션 미지정 회귀 — 경험치 손실·하한 클램프·mp 풀회복이 그대로다', () => {
    const lossChar = makeChar({ level: 10, experience: 100_000, mpCurrent: 0 })
    const loss = applyPlayerDeath(lossChar, NOW)
    expect(loss.experience).toBe(95_000)
    expect(loss.mpCurrent).toBe(resolveMpMax(lossChar))

    const floor = neededExp(8)
    const floorChar = makeChar({ level: 10, experience: floor })
    expect(applyPlayerDeath(floorChar, NOW, { reviveRoom: 42 }).experience).toBe(floor)
  })
})

describe('assertReviveRoom — 부팅 시 부활 방 존재 확인(D9)', () => {
  it('기본 부활 방 번호는 1008이다', () => {
    expect(DEFAULT_REVIVE_ROOM).toBe(1008)
  })

  it('그래프에 1008번 방이 있으면 throw하지 않는다', () => {
    const rooms = new Set<number>([1, 1008])
    expect(() => assertReviveRoom(rooms)).not.toThrow()
  })

  it('그래프에 1008번 방이 없으면 방 번호를 담은 메시지로 throw한다', () => {
    const rooms = new Set<number>([1, 1007])
    expect(() => assertReviveRoom(rooms)).toThrow(/1008/)
  })

  it('reviveRoom 인자를 주입하면 그 번호로 검사한다', () => {
    const rooms = new Set<number>([1008, 42])
    expect(() => assertReviveRoom(rooms, 42)).not.toThrow()
    expect(() => assertReviveRoom(rooms, 77)).toThrow(/77/)
  })

  it('기본 월드 번들 그래프는 1008번 방을 포함하고 검증을 통과한다', () => {
    const graph = loadWorldGraph()
    expect(graph.has(1008)).toBe(true)
    expect(() => assertReviveRoom(graph)).not.toThrow()
  })
})
