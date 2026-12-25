import { describe, it, expect } from 'vitest'
import { neededExp, resolveHpMax, resolveMpMax, type Character } from 'shared'
import { setFlag } from '../world/door.js'
import { F_SET, PUPDMG } from '../world/hexFlags.js'
import { train, RTRAIN, goldToTrain } from './train.js'
import { BLIND_FLAGS, NO_FLAGS, trainingFlagsForClass } from './train.testutil.js'

/**
 * train(연마) 게이트·해제·레벨업 테스트.
 *
 * 판정 순서는 오라클 command7.c:546-565대로 CARETAKER → PBLIND → 잠력격발 해제 → RTRAIN·클래스 비트 →
 * exp → gold다. 플레이어 플래그는 호출자(ws/ 핸들러)가 합성해 넘기므로 여기서는 hex 상수를 직접 준다.
 *
 * 다층 guard(location→exp→gold) 규율: 각 guard 테스트는 선행 guard를 모두 통과하는 입력으로
 * 구성한다(testing.md "다층 Guard 테스트 원칙"). class-bit 역순 버그 적발을 위해 비대칭 class2
 * 케이스를 포함한다.
 */

/** 지정 비트들을 세팅한 방 flags(number[] 바이트 배열)를 만든다. */
function roomFlags(...bits: number[]): number[] {
  const flags: number[] = [0]
  for (const b of bits) setFlag(flags, b)
  return flags
}

/** 유효 Character 픽스처. class·level·exp·gold를 오버라이드로 조정한다. */
function makeChar(overrides: Partial<Character> = {}): Character {
  return {
    _id: 'char-1',
    name: '타이',
    class: 1,
    race: 2,
    stats: [10, 10, 10, 10, 10],
    gold: 0,
    currentRoom: 1,
    level: 1,
    hpCurrent: 55,
    mpCurrent: 40,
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

/**
 * class N의 훈련방(base RTRAIN + class-bit 역순 매칭)을 만든다.
 * 역순 규칙은 train.testutil.ts가 단일 출처로 담당한다(소비자마다 재구현하면 드리프트한다).
 */
const trainingRoomForClass = trainingFlagsForClass

/** 명령 시각 — 해제 판정(`isUpDmgActive`)의 기준 틱. */
const NOW = 5000

describe('train — location gate', () => {
  it('RTRAIN 미설정 방 → not-training-room 거부', () => {
    const char = makeChar({ class: 1 })
    const room = { flags: roomFlags() } // 아무 비트도 없음
    const result = train(char, room, NO_FLAGS, NOW)
    expect(result).toEqual({ ok: false, reason: 'not-training-room' })
  })

  it('CARETAKER(10) → caretaker-forbidden (훈련방이어도 거부)', () => {
    const char = makeChar({ class: 10, level: 127 })
    const room = { flags: trainingRoomForClass(10) }
    const result = train(char, room, NO_FLAGS, NOW)
    expect(result).toEqual({ ok: false, reason: 'caretaker-forbidden' })
  })

  it('비대칭 class2: 방이 bit6만 set(+base bit3) & bit4·5 clear면 통과', () => {
    // class2 → idx=1 → bit0=1,bit1=0,bit2=0 → room bit6 set, bit5·4 clear.
    const room = { flags: roomFlags(RTRAIN, 6) }
    const char = makeChar({ class: 2, level: 1, experience: 0, gold: 0 })
    const result = train(char, room, NO_FLAGS, NOW)
    // location 통과(class-mismatch 아님). exp/gold gate에서 걸리므로 not-training/class-mismatch가 아니어야.
    expect(result).not.toEqual({ ok: false, reason: 'class-mismatch' })
    expect(result).not.toEqual({ ok: false, reason: 'not-training-room' })
  })

  it('비대칭 class2: bit4가 set된 방(역순 버그면 통과할)이면 class-mismatch', () => {
    // 잘못된 방: base bit3 set + bit4 set (bit6 clear). 정순 버그라면 i=0→bit4로 매칭돼 통과.
    // 기준 구현(역순)에서는 i=0→bit6=0 !== bit[0]=1 → fail.
    const room = { flags: roomFlags(RTRAIN, 4) }
    const char = makeChar({ class: 2, level: 1, experience: 0, gold: 0 })
    const result = train(char, room, NO_FLAGS, NOW)
    expect(result).toEqual({ ok: false, reason: 'class-mismatch' })
  })

  it('무적(class9): base RTRAIN 있으면 class-bit 무관하게 통과', () => {
    // class9 → class>8 → class-bit 서브매칭 면제. base RTRAIN만 필요.
    const room = { flags: roomFlags(RTRAIN) } // class 비트 전혀 없음
    const char = makeChar({ class: 9, level: 1, experience: 0, gold: 0 })
    const result = train(char, room, NO_FLAGS, NOW)
    expect(result).not.toEqual({ ok: false, reason: 'class-mismatch' })
    expect(result).not.toEqual({ ok: false, reason: 'not-training-room' })
  })

  it('무적(class9): base RTRAIN 없으면 not-training-room', () => {
    const room = { flags: roomFlags(6, 5, 4) } // base bit3 없음
    const char = makeChar({ class: 9, level: 1 })
    const result = train(char, room, NO_FLAGS, NOW)
    expect(result).toEqual({ ok: false, reason: 'not-training-room' })
  })
})

describe('train — exp·gold gate', () => {
  it('exp 부족 → insufficient-exp, level·gold 불변', () => {
    const room = { flags: trainingRoomForClass(1) }
    // level 2: expneeded=neededExp(2) 큼. experience=0 < expneeded. gold 충분.
    const char = makeChar({ class: 1, level: 2, experience: 0, gold: 1_000_000_000 })
    const result = train(char, room, NO_FLAGS, NOW)
    expect(result).toEqual({ ok: false, reason: 'insufficient-exp' })
  })

  it('gold 부족 → insufficient-gold, level·gold 불변', () => {
    const room = { flags: trainingRoomForClass(1) }
    const level = 2
    const expNeeded = neededExp(level)
    const goldNeeded = Math.trunc(expNeeded / 20)
    // location·exp 통과(experience 충분), gold만 부족.
    const char = makeChar({ class: 1, level, experience: expNeeded, gold: goldNeeded - 1 })
    const result = train(char, room, NO_FLAGS, NOW)
    expect(result).toEqual({ ok: false, reason: 'insufficient-gold' })
  })

  it('L≥128 gold clamp: goldneeded=trunc(neededExp(127)/20)(5M), unclamped(9.5M) 아님', () => {
    // 오라클 command7.c:595-596 — level>=MAXALVL(128)은 goldneeded를 needed_exp[126] 기준으로 clamp한다.
    // 무적(class9) L128 입력: exp 게이트 expNeeded=neededExp(128)=190M(clamp 없음), gold 게이트는
    // clamp 값 trunc(neededExp(127)/20)=5M. gold를 정확히 clamp 값으로 주면 통과해야 한다 —
    // unclamped(trunc(190M/20)=9.5M)라면 5M<9.5M로 insufficient-gold 거부됐을 것이다.
    const clampGold = Math.trunc(neededExp(127) / 20) // 5,000,000
    expect(clampGold).toBe(5_000_000)
    expect(Math.trunc(neededExp(128) / 20)).toBe(9_500_000) // unclamped 값(대조 앵커)
    const room = { flags: roomFlags(RTRAIN) } // 무적은 class-bit 서브매칭 면제 → base RTRAIN만
    const char = makeChar({ class: 9, level: 128, experience: neededExp(128), gold: clampGold })
    const result = train(char, room, NO_FLAGS, NOW)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.prestige).toBe('caretaker') // L127+ 무적 → 초인 전이(prestige 우선)
      expect(result.character.gold).toBe(0) // clamp 값(5M) 정확히 차감, unclamped였다면 게이트 거부
    }
  })
})

describe('train — 3게이트 통과 + 배치', () => {
  it('3게이트 통과: gold가 goldneeded 차감되고 레벨 오름, 입력 무변이', () => {
    const room = { flags: trainingRoomForClass(1) }
    const level = 2
    const expNeeded = neededExp(level)
    const goldNeeded = Math.trunc(expNeeded / 20)
    // 정확히 1레벨분 exp: experience == neededExp(2), 다음 임계(neededExp(3))에는 못 미침.
    const char = makeChar({ class: 1, level, experience: expNeeded, gold: goldNeeded })
    const before = structuredClone(char)
    const result = train(char, room, NO_FLAGS, NOW)
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('unreachable')
    expect(result.prestige).toBe('none')
    expect(result.levelsGained).toBe(1)
    expect(result.character.level).toBe(level + 1)
    // gold 정확히 goldNeeded 차감(upLevel spread가 원 gold를 되살리는 버그 적발).
    expect(result.character.gold).toBe(goldNeeded - goldNeeded)
    // 입력 무변이.
    expect(char).toEqual(before)
  })

  it('배치 다중 레벨: 여러 레벨분 exp면 여러 레벨 상승', () => {
    const room = { flags: trainingRoomForClass(1) }
    const startLevel = 2
    // level 2에서 시작, experience를 level 4 임계 이상으로 → 2→3→4 상승 시도.
    const bigExp = neededExp(5)
    const bigGold = 1_000_000_000
    const char = makeChar({ class: 1, level: startLevel, experience: bigExp, gold: bigGold })
    const result = train(char, room, NO_FLAGS, NOW)
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('unreachable')
    // experience는 불변 임계. expneeded(newLevel) > experience가 되면 정지.
    expect(result.character.level).toBeGreaterThan(startLevel)
    expect(result.levelsGained).toBe(result.character.level - startLevel)
    // experience >= neededExp(finalLevel-1)이지만 < neededExp(finalLevel) 이어야 정지 조건.
    expect(neededExp(result.character.level)).toBeGreaterThan(char.experience)
  })

  it('배치: normal은 L100서 정지(초과 안 함)', () => {
    const room = { flags: trainingRoomForClass(1) }
    const startLevel = 98
    const char = makeChar({
      class: 1,
      level: startLevel,
      experience: 200_000_000, // 충분히 큰 exp
      gold: 1_000_000_000,
    })
    const result = train(char, room, NO_FLAGS, NOW)
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('unreachable')
    expect(result.prestige).toBe('none')
    expect(result.character.level).toBe(100)
    expect(result.character.class).toBe(1) // 승급 안 함(이번 호출)
  })
})

describe('train — prestige 우선 분기', () => {
  it('L100 일반직 → invincible 전이(prestige 우선, 배치 미실행)', () => {
    const room = { flags: trainingRoomForClass(1) }
    const level = 100
    const expNeeded = neededExp(level)
    const goldNeeded = Math.trunc(expNeeded / 20)
    const char = makeChar({
      class: 1,
      level,
      experience: expNeeded,
      gold: goldNeeded + 500,
    })
    const result = train(char, room, NO_FLAGS, NOW)
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('unreachable')
    expect(result.prestige).toBe('invincible')
    expect(result.levelsGained).toBe(0)
    expect(result.character.class).toBe(9)
    expect(result.character.level).toBe(1)
    expect(result.character.experience).toBe(0)
    expect(result.character.gold).toBe(500) // goldNeeded 차감
  })

  it('무적 L127+ → caretaker 전이(prestige 우선)', () => {
    const room = { flags: trainingRoomForClass(9) } // class9 훈련방(base RTRAIN)
    const level = 127
    const expNeeded = neededExp(level)
    const goldNeeded = Math.trunc(expNeeded / 20)
    const char = makeChar({
      class: 9,
      level,
      experience: expNeeded,
      gold: goldNeeded + 100,
    })
    const result = train(char, room, NO_FLAGS, NOW)
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('unreachable')
    expect(result.prestige).toBe('caretaker')
    expect(result.character.class).toBe(10)
    expect(result.character.level).toBe(127)
    expect(result.character.gold).toBe(100) // goldNeeded 차감
  })
})

describe('train — 순수 판정(마킹 없음)', () => {
  it('train은 deps 인자를 받지 않고 결과 문서만 돌려준다 (마킹은 핸들러 몫)', () => {
    // 시그니처 (char, room, flags, now) — 마킹 seam이 없으므로 저장 대기열에 닿을 경로 자체가 없다.
    expect(train.length).toBe(4)
  })
})

describe('train — CARETAKER → PBLIND → 잠력격발 해제 순서 (command7.c:546-565)', () => {
  /** 활성 잠력격발(until > NOW)을 든 class1 캐릭터. hp·mp는 기본 최대치보다 낮게 둔다. */
  const ACTIVE = { until: NOW + 60, readyAt: NOW + 1080 }

  it('초인 + 실명 → caretaker-forbidden (CARETAKER가 PBLIND보다 앞)', () => {
    const char = makeChar({ class: 10, level: 127 })
    const room = { flags: trainingRoomForClass(10) }
    const result = train(char, room, BLIND_FLAGS, NOW)
    expect(result).toEqual({ ok: false, reason: 'caretaker-forbidden' })
  })

  it('실명 + 활성 잠력격발 → blind, released 없음, 문서 불변 (PBLIND가 해제보다 앞 — D13)', () => {
    const char = makeChar({ class: 1, upDmg: ACTIVE, hpCurrent: 3, mpCurrent: 2 })
    const before = structuredClone(char)
    const result = train(char, { flags: trainingRoomForClass(1) }, BLIND_FLAGS, NOW)
    expect(result).toEqual({ ok: false, reason: 'blind' })
    expect(result).not.toHaveProperty('released')
    expect(char).toEqual(before)
  })

  it('실명이 아니면 blind로 거부하지 않는다 (PBLIND 외 비트 무시)', () => {
    const char = makeChar({ class: 1 })
    const result = train(char, { flags: roomFlags() }, F_SET(NO_FLAGS, PUPDMG), NOW)
    expect(result).toEqual({ ok: false, reason: 'not-training-room' })
  })

  it('활성 + 훈련방 아님 → not-training-room + released(until null·readyAt 유지·hp·mp 기본 최대치 대입)', () => {
    const char = makeChar({ class: 1, level: 5, upDmg: ACTIVE, hpCurrent: 3, mpCurrent: 2 })
    const before = structuredClone(char)
    const result = train(char, { flags: roomFlags() }, NO_FLAGS, NOW)
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('unreachable')
    expect(result.reason).toBe('not-training-room')
    expect(result.released).toEqual({
      ...char,
      upDmg: { until: null, readyAt: ACTIVE.readyAt },
      hpCurrent: resolveHpMax(char),
      mpCurrent: resolveMpMax(char),
    })
    // 비-공허 근거: 대입 전 현재치가 기본 최대치와 다르다(클램프가 아니라 대입이다).
    expect(char.hpCurrent).toBeLessThan(resolveHpMax(char))
    expect(char).toEqual(before)
  })

  it('활성 해제 대입은 클램프가 아니다 — 현재치가 기본 최대치 초과여도 최대치로 맞춘다', () => {
    const over = resolveHpMax({ class: 1, level: 5 }) + 80
    const char = makeChar({ class: 1, level: 5, upDmg: ACTIVE, hpCurrent: over, mpCurrent: 0 })
    const result = train(char, { flags: roomFlags() }, NO_FLAGS, NOW)
    if (result.ok) throw new Error('unreachable')
    expect(result.released?.hpCurrent).toBe(resolveHpMax(char))
    expect(result.released?.mpCurrent).toBe(resolveMpMax(char))
  })

  it.each([
    ['class-mismatch', makeChar({ class: 2, upDmg: ACTIVE }), roomFlags(RTRAIN, 4)],
    [
      'insufficient-exp',
      makeChar({ class: 1, level: 2, experience: 0, gold: 1_000_000_000, upDmg: ACTIVE }),
      trainingRoomForClass(1),
    ],
    [
      'insufficient-gold',
      makeChar({ class: 1, level: 2, experience: neededExp(2), gold: 0, upDmg: ACTIVE }),
      trainingRoomForClass(1),
    ],
  ] as const)(
    '활성 + %s 거부 → released가 실린다 (해제는 뒤 게이트 거부와 무관)',
    (reason, char, flags) => {
      const result = train(char, { flags: [...flags] }, NO_FLAGS, NOW)
      if (result.ok) throw new Error('unreachable')
      expect(result.reason).toBe(reason)
      expect(result.released?.upDmg).toEqual({ until: null, readyAt: ACTIVE.readyAt })
    },
  )

  it('until === now(활성 경계)도 해제한다', () => {
    const char = makeChar({ class: 1, upDmg: { until: NOW, readyAt: NOW + 1080 } })
    const result = train(char, { flags: roomFlags() }, NO_FLAGS, NOW)
    if (result.ok) throw new Error('unreachable')
    expect(result.released?.upDmg).toEqual({ until: null, readyAt: NOW + 1080 })
  })

  it('활성 + 성공 → 해제된 문서 기준으로 upLevel, 결과 until null·readyAt 유지', () => {
    const level = 2
    const char = makeChar({
      class: 1,
      level,
      experience: neededExp(level),
      gold: goldToTrain(level),
      upDmg: ACTIVE,
      hpCurrent: 3,
      mpCurrent: 2,
    })
    const result = train(char, { flags: trainingRoomForClass(1) }, NO_FLAGS, NOW)
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('unreachable')
    expect(result.character.level).toBe(level + 1)
    expect(result.character.upDmg).toEqual({ until: null, readyAt: ACTIVE.readyAt })
    // 해제 문서(hp·mp = L2 기본 최대치)를 upLevel의 resync가 L3 최대치로 클램프한다 — 입력 3·2가 아니다.
    expect(result.character.hpCurrent).toBe(
      Math.min(resolveHpMax({ class: 1, level }), resolveHpMax({ class: 1, level: level + 1 })),
    )
    expect(result.character.hpCurrent).not.toBe(3)
  })

  describe('정리 전 만료값(until < now) — 해제 분기를 건너뛴다', () => {
    const STALE = { until: NOW - 1, readyAt: NOW + 900 }

    it('뒤 게이트 거부 → released 없음, 문서 불변', () => {
      const char = makeChar({ class: 1, level: 2, experience: 0, upDmg: STALE, hpCurrent: 3 })
      const before = structuredClone(char)
      const result = train(char, { flags: trainingRoomForClass(1) }, NO_FLAGS, NOW)
      expect(result).toEqual({ ok: false, reason: 'insufficient-exp' })
      expect(result).not.toHaveProperty('released')
      expect(char).toEqual(before)
    })

    it('성공(배치) → resync가 hp·mp를 새 기본 최대치로 클램프, upDmg는 정리 전 값 그대로', () => {
      const level = 2
      const grown = { class: 1, level: level + 1 }
      // D6: 만료 뒤 남은 기본 최대치 초과 현재치.
      const char = makeChar({
        class: 1,
        level,
        experience: neededExp(level),
        gold: goldToTrain(level),
        upDmg: STALE,
        hpCurrent: resolveHpMax(grown) + 100,
        mpCurrent: resolveMpMax(grown) + 100,
      })
      const result = train(char, { flags: trainingRoomForClass(1) }, NO_FLAGS, NOW)
      if (!result.ok) throw new Error('unreachable')
      expect(result.character.hpCurrent).toBe(resolveHpMax(grown))
      expect(result.character.mpCurrent).toBe(resolveMpMax(grown))
      expect(result.character.upDmg).toEqual(STALE)
    })

    it('성공(승급) → 새 기본 최대치 대입, upDmg는 정리 전 값 그대로', () => {
      const level = 100
      const char = makeChar({
        class: 1,
        level,
        experience: neededExp(level),
        gold: goldToTrain(level),
        upDmg: STALE,
        hpCurrent: 1,
        mpCurrent: 1,
      })
      const result = train(char, { flags: trainingRoomForClass(1) }, NO_FLAGS, NOW)
      if (!result.ok) throw new Error('unreachable')
      expect(result.prestige).toBe('invincible')
      const promoted = { class: 9, level: 1 }
      expect(result.character.hpCurrent).toBe(resolveHpMax(promoted))
      expect(result.character.mpCurrent).toBe(resolveMpMax(promoted))
      expect(result.character.upDmg).toEqual(STALE)
    })
  })
})
