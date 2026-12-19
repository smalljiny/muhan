import { describe, it, expect } from 'vitest'
import { seqRng, spyRng } from '../combat/dice.testutil.js'
import { ARMOR, ARMS, BODY, MISC, SHARP, MISSILE } from '../items/taxonomy.js'
import { repair, type RepairItem } from './shopService.js'

/**
 * 수리 인챈트 하향 단위 테스트 — command8.c repair의 broke 굴림과 내구도 굴림 사이에 놓인
 * `(OENCHA || adjustment) && mrand(1,50) > piety` 단계를 손 계산 리터럴로 고정한다(스펙 §3.4, D7).
 * 굴림 순서(broke → 하향 → 내구도)는 seqRng 소비 개수와 spyRng 호출 인자 기록으로 검증한다.
 * piety=10이면 bonusOf(10)=0이라 brokeRoll이 그대로 broke가 된다.
 */

const makeItem = (overrides: Partial<RepairItem> = {}): RepairItem => ({
  value: 100,
  shotscur: 1,
  shotsmax: 80,
  type: ARMOR,
  wearflag: BODY,
  armor: 20,
  pdice: 0,
  adjustment: 0,
  enchanted: false,
  ...overrides,
})

const char = { gold: 500, piety: 10 }

describe('shopService.repair 인챈트 하향', () => {
  it('몸통 방어구 하향: armor = max(armor − adj×2, 0), adjustment·enchanted 해제', () => {
    const item = makeItem({
      type: ARMOR,
      wearflag: BODY,
      armor: 20,
      adjustment: 3,
      enchanted: true,
    })
    const { rng, calls } = spyRng([50, 11, 5])
    const result = repair(char, item, { rng })
    expect(calls).toEqual([
      [1, 100],
      [1, 50],
      [5, 9],
    ])
    expect(result.broken).toBe(false)
    expect(result.downgraded).toBe(true)
    // 20 − 3×2 = 14, 내구도는 trunc(80×5/10) = 40
    expect(result.item).toEqual({
      value: 100,
      shotscur: 40,
      shotsmax: 80,
      type: ARMOR,
      wearflag: BODY,
      armor: 14,
      pdice: 0,
      adjustment: 0,
      enchanted: false,
    })
  })

  it('몸통 방어구 하향 하한: armor 4, adj 3 → max(4 − 6, 0) = 0', () => {
    const item = makeItem({ armor: 4, adjustment: 3, enchanted: true })
    const result = repair(char, item, { rng: seqRng([50, 11, 5]) })
    expect(result.item?.armor).toBe(0)
  })

  it('그 밖의 방어구 하향: armor = max(armor − adj, 0)', () => {
    const item = makeItem({
      type: ARMOR,
      wearflag: ARMS,
      armor: 10,
      adjustment: 3,
      enchanted: true,
    })
    const result = repair(char, item, { rng: seqRng([50, 11, 9]) })
    expect(result.downgraded).toBe(true)
    // 10 − 3 = 7, 내구도 trunc(80×9/10) = 72
    expect(result.item).toMatchObject({
      armor: 7,
      shotsmax: 80,
      shotscur: 72,
      adjustment: 0,
      enchanted: false,
    })
    const floored = repair(char, makeItem({ wearflag: ARMS, armor: 2, adjustment: 3 }), {
      rng: seqRng([50, 11, 5]),
    })
    expect(floored.item?.armor).toBe(0)
  })

  it('무기 하향: shotsmax −= adj×10, pdice = max(pdice − adj, 0), 내구도는 하향된 shotsmax로 계산', () => {
    const item = makeItem({
      type: SHARP,
      wearflag: 0,
      armor: 0,
      shotsmax: 100,
      pdice: 5,
      adjustment: 2,
      enchanted: true,
    })
    const result = repair(char, item, { rng: seqRng([50, 11, 9]) })
    expect(result.downgraded).toBe(true)
    // shotsmax 100 − 20 = 80, pdice 5 − 2 = 3, 내구도 trunc(80×9/10) = 72(하향 전 100이면 90)
    expect(result.item).toMatchObject({
      shotsmax: 80,
      pdice: 3,
      shotscur: 72,
      armor: 0,
      adjustment: 0,
      enchanted: false,
    })
  })

  it('MISSILE도 무기 하향 대상이다(type ≤ MISSILE)', () => {
    const item = makeItem({ type: MISSILE, wearflag: 0, shotsmax: 60, pdice: 4, adjustment: 1 })
    const result = repair(char, item, { rng: seqRng([50, 11, 5]) })
    // shotsmax 60 − 10 = 50, pdice 3, 내구도 trunc(50×5/10) = 25
    expect(result.item).toMatchObject({ shotsmax: 50, pdice: 3, shotscur: 25 })
  })

  it('무기 shotsmax가 0 아래로 내려가면 0으로 고정한다(P1 divergence), pdice도 0 하한', () => {
    const item = makeItem({
      type: SHARP,
      wearflag: 0,
      shotsmax: 15,
      pdice: 1,
      adjustment: 2,
      enchanted: true,
    })
    const result = repair(char, item, { rng: seqRng([50, 50, 7]) })
    // 오라클은 15 − 20 = −5지만 하한 0, 내구도 trunc(0×7/10) = 0
    expect(result.item).toMatchObject({
      shotsmax: 0,
      pdice: 0,
      shotscur: 0,
      adjustment: 0,
      enchanted: false,
    })
  })

  it('roll ≤ piety면 하향 없음: 굴림 3회 소비, 인챈트 필드 유지', () => {
    const item = makeItem({ armor: 20, adjustment: 3, enchanted: true })
    const { rng, calls } = spyRng([50, 10, 5])
    const result = repair(char, item, { rng })
    expect(calls).toHaveLength(3)
    expect(result.downgraded).toBe(false)
    expect(result.item).toMatchObject({ armor: 20, adjustment: 3, enchanted: true, shotscur: 40 })
    // 굴림이 2개뿐이면 내구도 굴림에서 소진 throw — 하향 굴림이 실제로 소비됨을 확인
    expect(() => repair(char, item, { rng: seqRng([50, 10]) })).toThrow(/시퀀스 소진/)
  })

  it('OENCHA만 있고 adjustment 0이어도 하향 굴림을 소비하고 enchanted를 해제한다', () => {
    const item = makeItem({ armor: 20, adjustment: 0, enchanted: true })
    const { rng, calls } = spyRng([50, 11, 5])
    const result = repair(char, item, { rng })
    expect(calls).toHaveLength(3)
    expect(result.downgraded).toBe(true)
    expect(result.item).toMatchObject({ armor: 20, adjustment: 0, enchanted: false })
  })

  it('비인챈트는 굴림 2회만 소비한다 — 세 번째 값이 남는다', () => {
    const item = makeItem({ adjustment: 0, enchanted: false })
    const { rng, calls } = spyRng([50, 5, 99])
    const result = repair(char, item, { rng })
    expect(calls).toEqual([
      [1, 100],
      [5, 9],
    ])
    // 두 번째 값(5)이 내구도로 쓰였다: trunc(80×5/10) = 40
    expect(result.item?.shotscur).toBe(40)
    expect(result.downgraded).toBe(false)
    // 남은 세 번째 값(99)을 같은 rng로 꺼낼 수 있다 — 시퀀스가 소진되지 않았다.
    expect(rng(1, 1)).toBe(99)
  })

  it('음수 adjustment면 하향이 값을 올린다(오라클 산술 그대로)', () => {
    const weapon = makeItem({ type: SHARP, wearflag: 0, shotsmax: 50, pdice: 3, adjustment: -2 })
    const w = repair(char, weapon, { rng: seqRng([50, 11, 5]) })
    // shotsmax 50 + 20 = 70, pdice 3 + 2 = 5, 내구도 trunc(70×5/10) = 35
    expect(w.downgraded).toBe(true)
    expect(w.item).toMatchObject({ shotsmax: 70, pdice: 5, shotscur: 35, adjustment: 0 })
    const body = repair(char, makeItem({ armor: 10, adjustment: -2 }), { rng: seqRng([50, 11, 5]) })
    // 10 + 4 = 14
    expect(body.item?.armor).toBe(14)
  })

  it('무기·방어구 밖의 타입은 수치를 바꾸지 않고 인챈트만 해제한다', () => {
    const item = makeItem({
      type: MISC,
      wearflag: 0,
      armor: 5,
      pdice: 2,
      shotsmax: 40,
      adjustment: 2,
      enchanted: true,
    })
    const result = repair(char, item, { rng: seqRng([50, 11, 5]) })
    expect(result.item).toMatchObject({
      armor: 5,
      pdice: 2,
      shotsmax: 40,
      adjustment: 0,
      enchanted: false,
    })
  })

  it('파손이면 하향 굴림 없음: 굴림 1회만 소비', () => {
    const item = makeItem({ shotscur: 0, adjustment: 3, enchanted: true })
    const { rng, calls } = spyRng([15])
    const result = repair(char, item, { rng })
    expect(calls).toEqual([[1, 100]])
    expect(result.broken).toBe(true)
    expect(result.item).toBe(null)
    expect(result.downgraded).toBe(false)
  })

  it('하향 경로에서도 입력 item을 변이하지 않는다', () => {
    const item = makeItem({
      type: SHARP,
      wearflag: 0,
      shotsmax: 100,
      pdice: 5,
      adjustment: 2,
      enchanted: true,
    })
    const snapshot = { ...item }
    const result = repair(char, item, { rng: seqRng([50, 11, 9]) })
    expect(item).toEqual(snapshot)
    expect(result.item).not.toBe(item)
  })
})

describe('shopService.repair 하향 입력 가드', () => {
  it.each(['type', 'wearflag', 'armor', 'pdice', 'adjustment'] as const)(
    '%s가 정수가 아니면 굴림 전에 invalid-input으로 거부한다',
    (key) => {
      const { rng, calls } = spyRng([])
      expect(() => repair(char, makeItem({ [key]: 1.5 }), { rng })).toThrow(
        expect.objectContaining({ reason: 'invalid-input' }),
      )
      expect(calls).toEqual([])
    },
  )

  it('음수 adjustment는 정수라 통과한다', () => {
    const { rng } = spyRng([50, 1, 5])
    expect(() => repair(char, makeItem({ adjustment: -1 }), { rng })).not.toThrow()
  })
})
