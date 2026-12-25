import { describe, it, expect } from 'vitest'
import type { ItemInstance } from 'shared'
import { loadWorldGraph } from '../world/worldGraph.js'
import { loadObjectTemplates } from './objectTemplate.js'
import { KEY } from './taxonomy.js'

/**
 * 열쇠 `use_output` 실데이터 가드 — 변환기(오프셋 220) → `data/world` → 로더(템플릿 인덱스·월드 그래프)를
 * 거쳐 열쇠 해제 문구가 라이브 아이템까지 오는지 고정한다(door-commands 스펙 §3.5). 풀기 성공 문구는 이
 * 필드를 그대로 쓰므로 데이터 재생성이나 로더 복사가 필드를 잃으면 여기서 먼저 깨져야 한다.
 */

const DRAGON_KEY_NAME = '용의 열쇠'
const DRAGON_KEY_OUTPUT = '용의 울음소리가 들립니다.'

const templates = loadObjectTemplates()
const graph = loadWorldGraph()

/** 이름 앞뒤 공백을 무시하고 아이템 트리(내용물 포함)에서 같은 이름을 모두 모은다. */
function collectByName(items: readonly ItemInstance[], name: string): ItemInstance[] {
  return items.flatMap((item) => [
    ...(item.name.trim() === name ? [item] : []),
    ...collectByName(item.contains, name),
  ])
}

const keyTemplates = [...templates.values()].filter((t) => t.type === KEY)

describe('열쇠 use_output — 실데이터', () => {
  it('용의 열쇠 템플릿(127)의 use_output은 "용의 울음소리가 들립니다."다', () => {
    const dragon = templates.get(127)
    expect(dragon?.name.trim()).toBe(DRAGON_KEY_NAME)
    expect(dragon?.use_output).toBe(DRAGON_KEY_OUTPUT)
  })

  it('월드 그래프 방 바닥의 용의 열쇠도 같은 문구를 싣는다', () => {
    const floorKeys = [...graph.values()].flatMap((room) =>
      collectByName(room.items, DRAGON_KEY_NAME),
    )
    expect(floorKeys.length).toBeGreaterThan(0)
    expect(floorKeys.every((item) => item.use_output === DRAGON_KEY_OUTPUT)).toBe(true)
  })

  it('문구가 비어 있지 않은 KEY 템플릿 수', () => {
    expect(keyTemplates.filter((t) => t.use_output !== '').length).toMatchInlineSnapshot(`17`)
  })

  it('공백 한 칸 문구 열쇠는 " " 그대로다(오라클 use_output[0] 판정상 비어 있지 않음)', () => {
    const blank = keyTemplates.filter((t) => t.use_output.trim() === '' && t.use_output !== '')
    expect(blank.map((t) => [t.objnum, t.use_output])).toEqual([
      [110, ' '],
      [132, ' '],
    ])
  })
})
