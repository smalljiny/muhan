import { describe, expect, it } from 'vitest'
import { INVINCIBLE } from '../combat/constants.js'
import { judgeRecall, recallDestination, RECALL_MESSAGES, RECALL_ROOM_ID } from './recall.js'

/**
 * 귀환 순수 판정 — 오라클 `command1.c` 귀환 단계 1(전투)·2(광장)·4(도력 박탈 조건) 순서를 고정한다.
 * 그룹 게이트(단계 3)는 `recall.group.test.ts`가 맡는다.
 */

const OTHER_ROOM = 1002
const BASE = { fighting: false, roomId: OTHER_ROOM, level: 5, classId: 4 } as const

describe('RECALL 상수', () => {
  it('광장 방 번호는 1001이고 원문 문구를 그대로 싣는다', () => {
    expect(RECALL_ROOM_ID).toBe(1001)
    expect(RECALL_MESSAGES).toEqual({
      fighting: '당신은 싸우고 있는 중입니다!!',
      atPlaza: '당신은 이미 광장에 와 있습니다!',
      inGroup: '먼저 그룹에서 나오세요.',
    })
  })
})

describe('judgeRecall — 거부 순서', () => {
  it('전투 중이면서 이미 광장이면 전투 문구가 먼저다', () => {
    expect(judgeRecall({ ...BASE, fighting: true, roomId: RECALL_ROOM_ID })).toEqual({
      ok: false,
      reason: 'fighting',
      message: RECALL_MESSAGES.fighting,
    })
  })

  it('전투 중이면 전투 문구로 거부한다', () => {
    expect(judgeRecall({ ...BASE, fighting: true })).toEqual({
      ok: false,
      reason: 'fighting',
      message: RECALL_MESSAGES.fighting,
    })
  })

  it('이미 광장이면 광장 문구로 거부한다', () => {
    expect(judgeRecall({ ...BASE, roomId: RECALL_ROOM_ID })).toEqual({
      ok: false,
      reason: 'atPlaza',
      message: RECALL_MESSAGES.atPlaza,
    })
  })
})

describe('judgeRecall — 도력 박탈 조건(level > 20 && class < INVINCIBLE)', () => {
  it('레벨 20은 박탈하지 않는다', () => {
    expect(judgeRecall({ ...BASE, level: 20 })).toEqual({ ok: true, drainMp: false })
  })

  it('레벨 21은 박탈한다', () => {
    expect(judgeRecall({ ...BASE, level: 21 })).toEqual({ ok: true, drainMp: true })
  })

  it('class 8(INVINCIBLE 미만)은 박탈한다', () => {
    expect(judgeRecall({ ...BASE, level: 21, classId: 8 })).toEqual({ ok: true, drainMp: true })
  })

  it.each([INVINCIBLE, INVINCIBLE + 1, 13])(
    'class %i(INVINCIBLE 이상)는 박탈하지 않는다',
    (classId) => {
      expect(judgeRecall({ ...BASE, level: 21, classId })).toEqual({ ok: true, drainMp: false })
    },
  )
})

describe('recallDestination — 패거리귀환 분기(D8, 원본 command1.c:811-814)', () => {
  it('패거리귀환이 켜지고 패거리 3이면 3303이다', () => {
    expect(recallDestination({ familyRecall: true, family: { id: 3 } })).toBe(3303)
  })

  it('패거리귀환이 켜졌지만 패거리가 없으면(null) 3300이다(원본 3300 + 0)', () => {
    expect(recallDestination({ familyRecall: true, family: null })).toBe(3300)
  })

  it('패거리귀환이 켜졌지만 family 키가 없으면 3300이다', () => {
    expect(recallDestination({ familyRecall: true })).toBe(3300)
  })

  it('패거리귀환이 꺼져 있으면(false) 패거리가 있어도 광장 1001이다', () => {
    expect(recallDestination({ familyRecall: false, family: { id: 3 } })).toBe(RECALL_ROOM_ID)
  })

  it('familyRecall 키가 없으면 광장 1001이다', () => {
    expect(recallDestination({ family: { id: 3 } })).toBe(RECALL_ROOM_ID)
    expect(recallDestination({})).toBe(RECALL_ROOM_ID)
  })

  it('"이미 광장" 판정은 목적지와 무관하다 — 1001에서는 패거리귀환이 켜져 있어도 atPlaza다', () => {
    const character = { familyRecall: true, family: { id: 3 } } as const
    expect(recallDestination(character)).toBe(3303)
    expect(judgeRecall({ ...BASE, roomId: RECALL_ROOM_ID })).toEqual({
      ok: false,
      reason: 'atPlaza',
      message: RECALL_MESSAGES.atPlaza,
    })
  })
})
