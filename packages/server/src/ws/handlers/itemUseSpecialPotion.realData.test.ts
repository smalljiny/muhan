import { describe, it, expect } from 'vitest'
import { loadObjectTemplates } from '../../items/objectTemplate.js'
import { POTION } from '../../items/taxonomy.js'
import { hasFlag } from '../../world/door.js'
import { F_ISSET, OSPECI } from '../../world/hexFlags.js'
import { RONEPL, RTHREE, RTWOPL } from '../../world/moveGates.js'
import { loadWorldGraph } from '../../world/worldGraph.js'

/**
 * 초인의 돌(OSPECI pdice 5) 실데이터 가드 — 돌의 방 이동은 도착 방 입장 게이트(인원 제한·전용방 등)를 원본처럼
 * 적용하지 않고 hilevel/lolevel만 본다(`itemUseSpecialPotion.ts` 머리말). 그 생략이 지금 데이터에서 차이를 내지
 * 않음을 고정한다 — 데이터가 바뀌어 입장 게이트가 걸린 방을 가리키면 이 테스트가 먼저 깨져야 한다.
 */

/** 이동 게이트가 읽는 도착 방 입장 플래그 중 포트에 상수가 없는 것(mtype.h:312·338·339·341). */
const RNOTEL = 12
const RFAMIL = 37
const RONFML = 38
const RONMAR = 40

/** 입장 게이트 플래그 — 정원(RONEPL·RTWOPL·RTHREE)·패거리/가문/부부 전용(RFAMIL·RONFML·RONMAR)·순간이동 금지(RNOTEL). */
const ENTRY_GATE_FLAGS: Readonly<Record<string, number>> = {
  RNOTEL,
  RONEPL,
  RTWOPL,
  RTHREE,
  RFAMIL,
  RONFML,
  RONMAR,
}

const stones = [...loadObjectTemplates().values()].filter(
  (t) => t.type === POTION && F_ISSET(t.flags, OSPECI) && t.pdice === 5,
)
const graph = loadWorldGraph()

describe('초인의 돌 — 실데이터', () => {
  it('돌은 1개 이상이다(가드가 빈 집합으로 통과하지 않는다)', () => {
    expect(stones.length).toBeGreaterThan(0)
  })

  it.each(stones.map((t) => [t.name, t.value] as const))(
    '%s의 목적지 방 %i는 있고 lolevel·hilevel이 0이다',
    (_name, roomId) => {
      const room = graph.get(roomId)
      expect(room).toBeDefined()
      expect({ lolevel: room?.lolevel ?? 0, hilevel: room?.hilevel ?? 0 }).toEqual({
        lolevel: 0,
        hilevel: 0,
      })
    },
  )

  it.each(stones.map((t) => [t.name, t.value] as const))(
    '%s의 목적지 방 %i에는 입장 게이트 플래그가 없다',
    (_name, roomId) => {
      const flags = graph.get(roomId)?.flags ?? []
      const set = Object.entries(ENTRY_GATE_FLAGS)
        .filter(([, bit]) => hasFlag(flags, bit))
        .map(([name]) => name)
      expect(set).toEqual([])
    },
  )
})
