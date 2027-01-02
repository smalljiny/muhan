import { describe, expect, it } from 'vitest'
import { resolveBoard } from '../board/boardGates.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { checkPostOffice } from '../mail/mailGates.js'
import { makeRoomViewSources } from '../world/roomFixtures.testutil.js'
import { SIGHT_CARETAKER_CLASS } from '../world/roomSight.js'
import { projectRoomView, type RoomView } from '../world/roomView.js'
import { loadWorldGraph } from '../world/worldGraph.js'
import { checkBankGoldGates, checkBankListGates } from './bankGates.js'
import { checkShopGates } from './shopGates.js'

/**
 * 방 시설 실데이터 가드 — 기준 월드의 모든 방에서 방 뷰의 `services`와 `품목`, `잔액`, `보관물`, `편지받기`, `게시판`,
 * `팔아`, `수리`의 방 검사가 같은지 본다. 어두운 방이 가려지면 견줄 수 없으므로 어둠을 보는 직업의 관찰자로 투영한다.
 */

type RoomService = RoomView['services'][number]

// 월드 그래프는 한 번만 적재한다(모든 테스트가 읽기만 한다).
const graph = loadWorldGraph()
const sources = makeRoomViewSources({
  resolveSightTraits: () => ({ race: 0, charClass: SIGHT_CARETAKER_CLASS, hasLight: false }),
})

// 수리의 전 단계는 소지품 해석까지 하므로, 방 검사만 갈리게 미착용 물건 하나를 이름으로 가리킨다.
const carried = makeObjectInstance({ name: '단검', equipped: false })
const carriedTarget = { target: '단검', stockRoom: undefined, actorFlags: '', inventory: [carried] }

const rooms = [...graph.values()].map((room) => {
  const { roomId, flags: roomFlags } = room
  return {
    roomId,
    view: projectRoomView(room, sources, 'observer'),
    gates: {
      list: checkShopGates('pre', {
        action: 'list',
        roomFlags,
        stockRoom: graph.get(roomId + 1),
        actorFlags: '',
        inventory: [],
      }).ok,
      balance: checkBankGoldGates({ action: 'balance', roomFlags, gold: 0 }).ok,
      vault: checkBankListGates({ roomFlags }).ok,
      mail: checkPostOffice(roomFlags, 'read').ok,
      board: resolveBoard(room, '', { requireSpecial: false }).ok,
      sell: checkShopGates('pre', { action: 'sell', roomFlags, ...carriedTarget }).ok,
      repair: checkShopGates('pre', { action: 'repair', roomFlags, ...carriedTarget }).ok,
    },
  }
})

type Gate = keyof (typeof rooms)[number]['gates']

/** 조건에 맞는 방의 번호. */
function roomIdsWhere(predicate: (room: (typeof rooms)[number]) => boolean): number[] {
  return rooms.filter(predicate).map(({ roomId }) => roomId)
}

describe('방 뷰의 services — 실데이터', () => {
  it('가려진 방이 없다', () => {
    expect(roomIdsWhere(({ view }) => view.obscured !== undefined)).toEqual([])
  })

  it.each<[string, RoomService, Gate]>([
    ['품목', 'shop', 'list'],
    ['잔액', 'bank', 'balance'],
    ['보관물', 'bank', 'vault'],
    ['편지받기', 'post', 'mail'],
    ['게시판', 'board', 'board'],
    ['팔아', 'pawn', 'sell'],
    ['수리', 'repair', 'repair'],
  ])('%s의 방 검사가 통과하는지와 services에 %s 값이 있는지가 같다', (_command, service, gate) => {
    const mismatched = roomIdsWhere(
      ({ view, gates }) => view.services.includes(service) !== gates[gate],
    )
    expect(mismatched).toEqual([])
  })

  it.each<[RoomService, number]>([
    ['shop', 17],
    ['bank', 2],
    ['post', 1],
    ['board', 21],
    ['pawn', 1],
    ['repair', 1],
  ])('%s인 방은 %i곳이다', (service, count) => {
    expect(roomIdsWhere(({ view }) => view.services.includes(service))).toHaveLength(count)
  })

  it.each<[RoomService, number]>([
    ['pawn', 1004],
    ['repair', 1025],
  ])('%s인 방은 %i번이다', (service, roomId) => {
    expect(roomIdsWhere(({ view }) => view.services.includes(service))).toEqual([roomId])
  })

  it('시설을 둘 이상 가진 방이 없다', () => {
    expect(roomIdsWhere(({ view }) => view.services.length > 1)).toEqual([])
  })
})
