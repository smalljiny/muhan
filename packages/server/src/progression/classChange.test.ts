import { describe, it, expect } from 'vitest'
import { resolveHpMax, resolveMpMax, type Character } from 'shared'
import { RTRAIN } from './train.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { roomFlags } from '../world/roomFixtures.testutil.js'
import { BLIND_FLAGS, NO_FLAGS, trainingFlagsForClass } from './train.testutil.js'
import {
  CLASS_CHANGE_EXP_COST,
  CLASS_CHANGE_MAX_CLASS,
  applyClassChange,
  judgeClassChange,
  trainingRoomClass,
  type ClassChangeJudgement,
} from './classChange.js'

/**
 * 직업전환 순수 규칙 테스트 — 원본 `change_class`(command7.c:1111-1148)·`chg_class_main`(:1149-1174)·
 * `down_level`(player.c:820-848) 대조 표. 행마다 원본 줄을 주석과 행 이름에 적는다(P-R).
 *
 * 다층 guard 규율: 각 판정 행은 앞 판정을 모두 통과하는 입력으로 만들고, 순서 행은 앞 판정과 뒤 판정이
 * 동시에 걸리는 입력으로 앞 판정의 사유가 나오는지 본다.
 */

/** 국술관(1015, 권법가 2)과 같은 비트의 방. */
const ROOM_1015 = { flags: trainingFlagsForClass(2) }
/** 광장(1001) — RTRAIN이 없다. */
const ROOM_1001 = { flags: roomFlags() }

/** 명령 시각 — 잠력격발 활성 판정 기준 틱. */
const NOW = 5000

/** 유효 Character 픽스처. 기본은 검사(4)·레벨 44·경험치 200,000. */
function makeChar(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    class: 4,
    race: 2,
    stats: [10, 10, 10, 10, 10],
    gold: 1234,
    alignment: 7,
    currentRoom: 1015,
    level: 44,
    hpCurrent: 50,
    mpCurrent: 30,
    experience: 200000,
    realm: [1, 2, 3, 4],
    weapon: 3,
    selfBuffs: { haste: { until: 9000, readyAt: 9500 } },
    ...overrides,
  })
}

describe('직업전환 상수', () => {
  it('경험치 비용은 100,000이고 직업 상한은 8이다 // command7.c:1134·1142', () => {
    expect(CLASS_CHANGE_EXP_COST).toBe(100000)
    expect(CLASS_CHANGE_MAX_CLASS).toBe(8)
  })
})

describe('judgeClassChange — 판정 순서 C1 → C2 → C4 → C5 → C6', () => {
  type Reason = Extract<ClassChangeJudgement, { ok: false }>['reason']
  type Row = [string, Partial<Character>, { flags: number[] }, string, Reason]
  const rows: Row[] = [
    // command7.c:1119-1124
    ['C1 command7.c:1119-1124 실명이면 수련장에서도 거부', {}, ROOM_1015, BLIND_FLAGS, 'blind'],
    // command7.c:1119-1124
    ['C1 command7.c:1119-1124 실명이 수련장 판정보다 먼저', {}, ROOM_1001, BLIND_FLAGS, 'blind'],
    // command7.c:1125-1128
    ['C2 command7.c:1125-1128 RTRAIN이 없는 방', {}, ROOM_1001, NO_FLAGS, 'not-training-room'],
    // command7.c:1125-1128
    [
      'C2 command7.c:1125-1128 직업 상한보다 먼저',
      { class: 9 },
      ROOM_1001,
      NO_FLAGS,
      'not-training-room',
    ],
    // command7.c:1134-1137
    ['C4 command7.c:1134-1137 무적(9)', { class: 9 }, ROOM_1015, NO_FLAGS, 'class-locked'],
    // command7.c:1134-1137
    ['C4 command7.c:1134-1137 초인(10)', { class: 10 }, ROOM_1015, NO_FLAGS, 'class-locked'],
    // command7.c:1134-1137
    ['C4 command7.c:1134-1137 운영자(11)', { class: 11 }, ROOM_1015, NO_FLAGS, 'class-locked'],
    // command7.c:1134-1137
    ['C4 command7.c:1134-1137 관리자(12)', { class: 12 }, ROOM_1015, NO_FLAGS, 'class-locked'],
    // command7.c:1134-1137
    [
      'C4 command7.c:1134-1137 경험치 0이어도 상한이 먼저',
      { class: 9, experience: 0 },
      ROOM_1015,
      NO_FLAGS,
      'class-locked',
    ],
    // command7.c:1138-1141
    [
      'C5 command7.c:1138-1141 권법가(2)가 국술관에서',
      { class: 2 },
      ROOM_1015,
      NO_FLAGS,
      'same-class',
    ],
    // command7.c:1138-1141
    [
      'C5 command7.c:1138-1141 경험치 0이어도 같은 직업이 먼저',
      { class: 2, experience: 0 },
      ROOM_1015,
      NO_FLAGS,
      'same-class',
    ],
    // command7.c:1142-1145
    [
      'C6 command7.c:1142-1145 경험치 99,999',
      { experience: 99999 },
      ROOM_1015,
      NO_FLAGS,
      'insufficient-exp',
    ],
  ]

  it.each(rows)('%s', (_name, overrides, room, flags, reason) => {
    expect(judgeClassChange(makeChar(overrides), room, flags)).toEqual({ ok: false, reason })
  })

  it.each([
    // command7.c:1142-1145
    ['C6 command7.c:1142-1145 경험치 100,000이면 통과', 100000],
    // command7.c:1142-1145
    ['C6 command7.c:1142-1145 경험치 100,001이면 통과', 100001],
  ])('%s', (_name, experience) => {
    expect(judgeClassChange(makeChar({ experience }), ROOM_1015, NO_FLAGS)).toEqual({
      ok: true,
      newClass: 2,
    })
  })

  it('입력 캐릭터·방을 바꾸지 않는다', () => {
    const char = makeChar()
    const room = { flags: trainingFlagsForClass(2) }
    const before = structuredClone({ char, room })
    judgeClassChange(char, room, NO_FLAGS)
    expect({ char, room }).toEqual(before)
  })
})

describe('trainingRoomClass — 방 비트 RTRAIN+1·+2·+3을 MSB부터 읽는다', () => {
  const B4 = RTRAIN + 1
  const B5 = RTRAIN + 2
  const B6 = RTRAIN + 3
  it.each([
    // command7.c:1129-1133
    ['C3 command7.c:1129-1133 000 → 1', [], 1],
    // command7.c:1129-1133
    ['C3 command7.c:1129-1133 001 → 2', [B6], 2],
    // command7.c:1129-1133
    ['C3 command7.c:1129-1133 010 → 3', [B5], 3],
    // command7.c:1129-1133
    ['C3 command7.c:1129-1133 011 → 4', [B5, B6], 4],
    // command7.c:1129-1133
    ['C3 command7.c:1129-1133 100 → 5', [B4], 5],
    // command7.c:1129-1133
    ['C3 command7.c:1129-1133 101 → 6', [B4, B6], 6],
    // command7.c:1129-1133
    ['C3 command7.c:1129-1133 110 → 7', [B4, B5], 7],
    // command7.c:1129-1133
    ['C3 command7.c:1129-1133 111 → 8', [B4, B5, B6], 8],
  ])('%s', (_name, bits, expected) => {
    expect(trainingRoomClass({ flags: roomFlags(RTRAIN, ...bits) })).toBe(expected)
    // RTRAIN이 없어도 계산한다(확정 K3는 RTRAIN을 다시 보지 않는다)
    expect(trainingRoomClass({ flags: roomFlags(...bits) })).toBe(expected)
    // 다른 비트(0·2·7)는 결과에 영향이 없다
    expect(trainingRoomClass({ flags: roomFlags(0, 2, 7, RTRAIN, ...bits) })).toBe(expected)
  })

  it('빈 flags 배열이면 1이다', () => {
    expect(trainingRoomClass({ flags: [] })).toBe(1)
  })
})

describe('applyClassChange — 경험치·직업·레벨', () => {
  it.each([
    // command7.c:1163-1167
    ['K4·K6 command7.c:1163-1167 레벨 37·경험치 100,000 → 레벨 1', 37, 100000, 0, 1],
    // command7.c:1163-1167
    ['K6 command7.c:1163-1167 경험치 120,000 → 레벨 25', 38, 120000, 20000, 25],
    // command7.c:1163-1167
    ['K6 command7.c:1163-1167 경험치 200,000 → 레벨 37', 44, 200000, 100000, 37],
    // command7.c:1163-1167
    ['K6 command7.c:1163-1167 레벨 62·경험치 1,000,000 → 61', 62, 1000000, 900000, 61],
    // command7.c:1163-1167
    ['K6 command7.c:1163-1167 레벨 90·경험치 5,000,000 → 90(강등 없음)', 90, 5000000, 4900000, 90],
    // command7.c:1163-1167
    [
      'K6 command7.c:1163-1167 미뤄진 강등(레벨 91, expToLevel 90)은 정확히 1 내린다',
      91,
      5000000,
      4900000,
      90,
    ],
  ])('%s', (_name, level, experience, expAfter, levelAfter) => {
    const result = applyClassChange(makeChar({ level, experience }), 2, NOW)
    expect(result.class).toBe(2)
    expect(result.experience).toBe(expAfter)
    expect(result.level).toBe(levelAfter)
  })

  it('레벨 1이면 강등하지 않는다(stats 참조 유지)', () => {
    const char = makeChar({ level: 1, experience: 100000, hpCurrent: 10, mpCurrent: 10 })
    const result = applyClassChange(char, 2, NOW)
    expect(result.level).toBe(1)
    expect(result.experience).toBe(0)
    expect(result.stats).toBe(char.stats)
  })

  it('레벨 2·경험치 100,000이면 레벨 1로 한 번 내린다', () => {
    const char = makeChar({ level: 2, experience: 100000, hpCurrent: 10, mpCurrent: 10 })
    const result = applyClassChange(char, 2, NOW)
    expect(result.level).toBe(1)
    expect(result.stats).toEqual([10, 10, 10, 10, 10])
  })

  it('K6 능력치 player.c:838-846 레벨 40→37은 새 직업 표 슬롯만 −1이다', () => {
    // player.c:838-846 — 강등 전 40이 4의 배수, 슬롯 (40-2)%10 = 8
    // 새 직업 2의 슬롯 8은 신앙(5), 옛 직업 4의 슬롯 8은 민첩(2)
    const result = applyClassChange(makeChar({ level: 40, experience: 200000 }), 2, NOW)
    expect(result.level).toBe(37)
    expect(result.stats).toEqual([10, 10, 10, 10, 9])
  })
})

describe('applyClassChange — 경험치 전제', () => {
  it('경험치 99,999면 RangeError를 던지고 입력 객체는 그대로다', () => {
    const char = makeChar({ experience: 99999 })
    const before = structuredClone(char)
    expect(() => applyClassChange(char, 2, NOW)).toThrow(RangeError)
    expect(char).toEqual(before)
  })

  it('경험치 100,000이면 통과해 경험치 0이 되고 입력 객체는 그대로다', () => {
    const char = makeChar({ experience: 100000 })
    const before = structuredClone(char)
    expect(applyClassChange(char, 2, NOW).experience).toBe(0)
    expect(char).toEqual(before)
  })
})

describe('applyClassChange — 잠력격발과 체력·도력 클램프', () => {
  const active = { until: NOW + 60, readyAt: NOW + 1000 }

  it('K6 잠력격발 player.c:826-831 강등 1회면 해제하고 readyAt은 유지한다', () => {
    // player.c:826-831
    const char = makeChar({
      class: 2,
      level: 91,
      experience: 5000000,
      hpCurrent: 472,
      upDmg: active,
    })
    const result = applyClassChange(char, 5, NOW)
    expect(result.upDmg).toEqual({ until: null, readyAt: NOW + 1000 })
    expect(result.hpCurrent).toBe(resolveHpMax({ class: 5, level: 90 }))
  })

  it('K6 잠력격발 player.c:826-831 강등 0회면 유지하고 유효 최대치(+100)로만 클램프한다', () => {
    // player.c:826-831
    const char = makeChar({
      class: 2,
      level: 90,
      experience: 5000000,
      hpCurrent: 468,
      upDmg: active,
    })
    const result = applyClassChange(char, 5, NOW)
    expect(result.upDmg).toBe(char.upDmg)
    expect(result.hpCurrent).toBe(resolveHpMax({ class: 5, level: 90 }) + 100)
  })

  it('만료 경계 until === now는 활성이다(강등 0회 유지·강등 1회 해제)', () => {
    const edge = { until: NOW, readyAt: NOW + 1000 }
    const kept = applyClassChange(
      makeChar({ class: 2, level: 90, experience: 5000000, hpCurrent: 468, upDmg: edge }),
      5,
      NOW,
    )
    expect(kept.upDmg).toEqual(edge)
    expect(kept.hpCurrent).toBe(resolveHpMax({ class: 5, level: 90 }) + 100)
    const released = applyClassChange(
      makeChar({ class: 2, level: 91, experience: 5000000, upDmg: edge }),
      5,
      NOW,
    )
    expect(released.upDmg).toEqual({ until: null, readyAt: NOW + 1000 })
  })

  it('지난 잠력격발(until < now)은 보너스 없이 기본 최대치로 클램프한다', () => {
    const char = makeChar({
      class: 2,
      level: 90,
      experience: 5000000,
      hpCurrent: 368,
      upDmg: { until: NOW - 1, readyAt: NOW + 1000 },
    })
    const result = applyClassChange(char, 5, NOW)
    expect(result.upDmg).toBe(char.upDmg)
    expect(result.hpCurrent).toBe(resolveHpMax({ class: 5, level: 90 }))
  })

  it('강등 없이 새 직업 최대치가 작아지면 새 최대치로 내린다', () => {
    const hpOld = resolveHpMax({ class: 2, level: 90 })
    const mpNew = resolveMpMax({ class: 5, level: 90 })
    const char = makeChar({
      class: 2,
      level: 90,
      experience: 5000000,
      hpCurrent: hpOld,
      mpCurrent: 84,
    })
    // 사전 조건: 도력은 새 최대치보다 작아 그대로여야 한다.
    expect(84).toBeLessThan(mpNew)
    const result = applyClassChange(char, 5, NOW)
    expect(result.hpCurrent).toBe(resolveHpMax({ class: 5, level: 90 }))
    expect(result.mpCurrent).toBe(84)
  })

  it('최대치보다 작은 체력·도력은 올리지 않는다', () => {
    const char = makeChar({
      class: 2,
      level: 90,
      experience: 5000000,
      hpCurrent: 100,
      mpCurrent: 50,
    })
    const result = applyClassChange(char, 5, NOW)
    expect(result.hpCurrent).toBe(100)
    expect(result.mpCurrent).toBe(50)
  })

  it('바뀌지 않는 필드는 참조까지 같고 입력 객체는 그대로다', () => {
    const char = makeChar()
    const before = structuredClone(char)
    const result = applyClassChange(char, 2, NOW)
    expect(result).not.toBe(char)
    expect(char).toEqual(before)
    expect(result.spells).toBe(char.spells)
    expect(result.realm).toBe(char.realm)
    expect(result.selfBuffs).toBe(char.selfBuffs)
    expect(result.dailyUses).toBe(char.dailyUses)
    expect(result.gold).toBe(1234)
    expect(result.alignment).toBe(7)
    expect(result.currentRoom).toBe(1015)
    expect(result.weapon).toBe(3)
  })
})
