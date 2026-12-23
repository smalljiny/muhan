import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import { F_ISSET, MAGGRE, MGUARD, MUNKIL } from './hexFlags.js'
import { hasFlag, XCLOSS, XLOCKS } from './door.js'
import {
  noopApplyFall,
  noopOnRoomEntered,
  noopOnRoomLeft,
  noopReleaseStealth,
  tryMove,
  type TryMoveDeps,
} from './tryMove.js'
import { loadWorldGraph } from './worldGraph.js'

/**
 * e2e 공격 왕복(`packages/client/e2e/attack.spec.ts`)의 월드 데이터 가드.
 *
 * e2e는 시작 방(1번)에서 출구 버튼을 차례로 눌러 64번 쓰레기장까지 걸어간 뒤 `생쥐`를 공격한다. 그 경로가
 * 닫힌 문·시간 게이트에 막히거나 대상 몬스터가 무적·경비·선공이면 e2e가 데이터 때문에 깨진다 — 이 테스트가
 * 같은 실 월드 데이터로 그 전제를 먼저 고정해, 깨질 때 브라우저 없이 막힌 단계를 바로 알려 준다.
 *
 * 실서버의 게임 시각은 부팅 후 실시간으로 흐르므로 e2e가 어느 시각에 도는지 정할 수 없다. 그래서 고정 시각
 * 하나가 아니라 0~23시 전부에서 경로가 통과함을 단언한다. 방송·진입 훅은 no-op이다(게이트만 본다). 이동 mode는
 * 실서버 이동 핸들러와 같은 `directional`이다.
 */

const START_ROOM_ID = 1
const TARGET_ROOM_ID = 64
const TARGET_CREATURE_NAME = '생쥐'
/** e2e가 누르는 출구 버튼 순서 — attack.spec.ts의 ROUTE와 같아야 한다. */
const ROUTE = ['밑', '나가는길', '북', '동', '동', '동'] as const
const HOURS = Array.from({ length: 24 }, (_, hour) => hour)

function makeDeps(graph: Map<number, RoomNode>, hour: number): TryMoveDeps {
  return {
    resolveRoom: (roomId) => graph.get(roomId),
    currentHour: () => hour,
    broadcastLeave: () => {},
    broadcastJoin: () => {},
    onRoomEntered: noopOnRoomEntered,
    onRoomLeft: noopOnRoomLeft,
    stealthRng: () => 1,
    releaseStealth: noopReleaseStealth,
    climbRng: () => 100,
    applyFall: noopApplyFall,
  }
}

/** 경로를 따라 걷고 도착 방 id를 돌려준다. 막히면 단계·출구·사유를 담아 throw한다. */
function walkRoute(hour: number): number {
  // tryMove가 occupants를 in-place로 옮기므로 시각마다 새 그래프로 걷는다.
  const graph = loadWorldGraph()
  const deps = makeDeps(graph, hour)
  let currentRoomId = START_ROOM_ID
  for (const [step, exitName] of ROUTE.entries()) {
    const result = tryMove(
      deps,
      // 게이트가 읽는 level·class·flags·gender·carriedWeight는 중립 값(level 10·FIGHTER·플래그 없음·dex 10·남성·소지 무게 0)이다.
      {
        characterId: 'e2e-walker',
        currentRoomId,
        level: 10,
        class: 4,
        flags: '0'.repeat(16),
        dexterity: 10,
        gender: 1,
        carriedWeight: 0,
        familyId: 0,
        houseId: 0,
        isInvitedTo: () => false,
        hpCurrent: 50,
        fallResistance: () => 0,
      },
      exitName,
      'directional',
    )
    if (!result.ok) {
      // 경로에 등반 출구가 생겨 낙상으로 멈추면 거부 사유 대신 낙상 결과를 적는다.
      const why = result.kind === 'rejected' ? result.reason : `낙상 ${result.fall.kind}`
      throw new Error(
        `${hour}시: ${step + 1}단계 출구 '${exitName}'(방 ${currentRoomId})에서 막힘 — ${why}`,
      )
    }
    currentRoomId = result.arrivedRoom.roomId
  }
  return currentRoomId
}

describe('e2e 공격 경로 월드 데이터 가드', () => {
  it.each(HOURS)('%i시에 1번 방에서 출구 순서대로 걸어 64번 방에 도착한다', (hour) => {
    expect(walkRoute(hour)).toBe(TARGET_ROOM_ID)
  })

  it('경로 출구에 닫거나 잠글 수 있는 능력(XCLOSS·XLOCKS)이 없다(입장 즉시 재닫힘 가드)', () => {
    // 입장 훅(check_exits)은 만료된 XCLOSS·XLOCKS 출구를 들어오자마자 닫는다(interval 0). 경로 출구에 그런
    // 비트가 생기면 e2e가 닫힌 문에 막힌다 — 이 단언이 실패하면 경로를 바꾼다.
    const graph = loadWorldGraph()
    let currentRoomId = START_ROOM_ID
    for (const exitName of ROUTE) {
      const exit = graph.get(currentRoomId)?.exits.find((candidate) => candidate.name === exitName)
      expect(exit, `방 ${currentRoomId}에 출구 '${exitName}'이 없다`).toBeDefined()
      const flags = exit?.flags ?? []
      expect(hasFlag(flags, XCLOSS), `방 ${currentRoomId} '${exitName}' XCLOSS`).toBe(false)
      expect(hasFlag(flags, XLOCKS), `방 ${currentRoomId} '${exitName}' XLOCKS`).toBe(false)
      currentRoomId = exit?.targetRoomId ?? currentRoomId
    }
    expect(currentRoomId).toBe(TARGET_ROOM_ID)
  })

  it('64번 방에 부팅 시점부터 생쥐가 있고 무적·경비·선공이 아니다', () => {
    const room = loadWorldGraph().get(TARGET_ROOM_ID)
    const mouse = room?.creatures.find((creature) => creature.name === TARGET_CREATURE_NAME)

    expect(mouse, `64번 방에 '${TARGET_CREATURE_NAME}'이 없다`).toBeDefined()
    const flags = mouse?.flags ?? ''
    expect(F_ISSET(flags, MUNKIL), 'MUNKIL — 공격이 무조건 거부된다').toBe(false)
    expect(F_ISSET(flags, MGUARD), 'MGUARD — 경비 몬스터라 방 상태가 달라진다').toBe(false)
    expect(F_ISSET(flags, MAGGRE), 'MAGGRE — 선공 몬스터라 클릭 전에 전투가 시작될 수 있다').toBe(
      false,
    )
  })
})
