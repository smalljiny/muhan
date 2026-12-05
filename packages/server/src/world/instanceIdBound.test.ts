import { describe, it, expect } from 'vitest'
import { COMMAND_ID_MAX, type ItemInstance } from 'shared'
import { loadWorldGraph } from './worldGraph.js'

/**
 * 명령 id 상한(`COMMAND_ID_MAX`) 가드 — 부팅 시 로드된 월드의 개체 id가 와이어 명령의 `instanceId`
 * 상한 안에 드는지 고정한다. 상한보다 긴 id가 생기면 그 개체는 버튼으로 지목할 수 없게 된다(스키마가
 * bad_payload로 끊는다) — 데이터·id 형식이 바뀌어 상한을 넘는 순간 이 테스트가 먼저 깨진다.
 *
 * 대상: 몬스터 `${roomId}:c${idx}`, 바닥 아이템 `${roomId}:${path}`(중첩 `contains` 포함), 몬스터 소지품
 * (사망 시 바닥으로 떨어진다), 그리고 사망 금화 파생 id `${instanceId}:gold`.
 * 런타임 스폰 id(`${roomId}:c${n}`, `spawn.ts`)는 검사하지 않는다 — 같은 형식이고 n의 자릿수만 늘어 상한까지
 * 여유가 크다.
 */

/** 아이템과 그 중첩 `contains`의 id를 깊이 우선으로 모은다. */
function collectItemIds(items: readonly ItemInstance[]): string[] {
  return items.flatMap((item) => [item.instanceId, ...collectItemIds(item.contains)])
}

/** 로드된 월드의 모든 개체 id(몬스터·몬스터 소지품·바닥 아이템·사망 금화 파생). */
function collectWorldIds(): string[] {
  const graph = loadWorldGraph()
  return [...graph.values()].flatMap((room) => [
    ...room.creatures.flatMap((creature) => [
      creature.instanceId,
      `${creature.instanceId}:gold`,
      ...collectItemIds(creature.inventory),
    ]),
    ...collectItemIds(room.items),
  ])
}

describe('instanceId 길이 상한 (COMMAND_ID_MAX)', () => {
  const ids = collectWorldIds()

  it('실 월드에서 몬스터·아이템 id를 모은다 (빈 수집으로 통과하는 것을 막는다)', () => {
    expect(ids.length).toBeGreaterThan(0)
    expect(ids.some((id) => id.endsWith(':gold'))).toBe(true)
    // 중첩 경로(`${roomId}:0.1`)가 실제로 수집됐는지 — contains 재귀가 빠지면 이 단언이 깨진다.
    expect(ids.some((id) => /^\d+:\d+\.\d+/.test(id))).toBe(true)
  })

  it('모든 id가 COMMAND_ID_MAX 이하다', () => {
    const tooLong = ids.filter((id) => id.length > COMMAND_ID_MAX)
    expect(tooLong).toEqual([])
  })
})
