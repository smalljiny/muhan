import { describe, expect, it } from 'vitest'
import { loadWorldFile } from 'shared'
import type { RawObjectTemplate } from '../items/objectTemplate.js'
import { SP_COMBO } from '../ws/handlers/push.js'

/**
 * SP_COMBO(조합 자물쇠) 실데이터 고정 — 눌러 명령은 SP_COMBO 물건을 지목하면 조합 자물쇠(`combo_box`) 대신
 * `error{internal}`과 로그로 격리한다(movement-command-extensions D1). 그 근거는 SP_COMBO 물건이 템플릿에만 있고
 * 인스턴스가 없다는 데이터 사실이다(스펙 §1.1.2). 이 테스트가 그 사실을 고정한다 — 특수 물약 pdice 6(초인의 돌)
 * 실데이터 고정 선례.
 *
 * 인스턴스가 0이 아니게 되면 눌러가 실제로 internal 오류를 내는 경로가 생긴다는 뜻이므로 D1을 다시 연다.
 */

const REOPEN_D1 = '0이 아니면 D1을 다시 연다(조합 자물쇠 combo_box 이식 검토)'

type RawObject = Pick<RawObjectTemplate, 'id' | 'name' | 'special'>

interface RawItem {
  readonly name: string
  readonly special: number
  readonly contains?: readonly RawItem[]
}

interface RawMonster {
  readonly name: string
  readonly carry?: readonly number[]
  readonly inventory?: readonly RawItem[]
}

interface RawRoom {
  readonly id: number
  readonly items: readonly RawItem[]
  readonly monsters?: readonly RawMonster[]
}

interface RawCreature {
  readonly id: number
  readonly name: string
  readonly carry?: readonly number[]
}

const objects = loadWorldFile<RawObject[]>('objects.json')
const rooms = loadWorldFile<RawRoom[]>('rooms.json')
const creatures = loadWorldFile<RawCreature[]>('creatures.json')

const comboTemplates = objects.filter((o) => o.special === SP_COMBO)
const comboIds = new Set(comboTemplates.map((o) => o.id))
const comboNames = new Set(comboTemplates.map((o) => o.name.trim()))

/** 아이템 트리(중첩 `contains` 포함)를 평탄화한다. */
function flatten(items: readonly RawItem[]): RawItem[] {
  return items.flatMap((item) => [item, ...flatten(item.contains ?? [])])
}

/** SP_COMBO 인스턴스 판정 — 동작 기준(`special`)과 템플릿 이름 둘 다 본다(방 아이템은 템플릿 번호가 없다). */
const isComboItem = (item: RawItem): boolean =>
  item.special === SP_COMBO || comboNames.has(item.name.trim())

describe('SP_COMBO 실데이터 — 템플릿만 있고 인스턴스가 없다(D1)', () => {
  it('objects.json의 special === 2 템플릿은 30종이다', () => {
    expect(comboTemplates.map((o) => o.id)).toEqual([
      233, 234, 235, 236, 237, 238, 239, 240, 262, 263, 264, 265, 408, 409, 410, 411, 412, 413, 414,
      415, 421, 422, 423, 424, 425, 433, 434, 435, 436, 469,
    ])
  })

  it('rooms.json 바닥 아이템(중첩 포함)에 SP_COMBO 인스턴스가 0개다', () => {
    const found = rooms.flatMap((room) =>
      flatten(room.items)
        .filter(isComboItem)
        .map((item) => `${room.id}:${item.name}`),
    )
    expect(found, `방 바닥 SP_COMBO 인스턴스 — ${REOPEN_D1}`).toEqual([])
  })

  it('rooms.json embedded 몬스터의 carry·소지품에 SP_COMBO 인스턴스가 0개다', () => {
    const found = rooms.flatMap((room) =>
      (room.monsters ?? []).flatMap((monster) => [
        ...(monster.carry ?? [])
          .filter((id) => comboIds.has(id))
          .map((id) => `${room.id}:${monster.name}:carry ${id}`),
        ...flatten(monster.inventory ?? [])
          .filter(isComboItem)
          .map((item) => `${room.id}:${monster.name}:${item.name}`),
      ]),
    )
    expect(found, `방 몬스터 SP_COMBO 인스턴스 — ${REOPEN_D1}`).toEqual([])
  })

  it('creatures.json carry에 SP_COMBO 템플릿 번호가 0개다', () => {
    const found = creatures.flatMap((creature) =>
      (creature.carry ?? [])
        .filter((id) => comboIds.has(id))
        .map((id) => `${creature.id}:${creature.name}:carry ${id}`),
    )
    expect(found, `몬스터 carry SP_COMBO — ${REOPEN_D1}`).toEqual([])
  })
})
