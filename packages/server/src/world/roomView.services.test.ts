import { describe, expect, it } from 'vitest'
import type { ItemInstance } from 'shared'
import { MINVIS, OINVIS, OSCENE, PBLIND, PDINVI } from './hexFlags.js'
import { RBANK, RDARKR, RPAWNS, RPOSTO, RREPAI, RSHOPP } from './roomFlags.js'
import {
  flagsHex,
  makeCreature,
  makeItem,
  makeRoom,
  makeRoomViewSources,
  roomFlags,
} from './roomFixtures.testutil.js'
import { createRoomViewProjector, projectRoomView } from './roomView.js'

/**
 * 방 뷰의 `services` — 상점, 은행, 우체국, 게시판, 전당포, 수리점의 차례로 그 방의 시설을 싣고, 없거나 가려졌으면 빈
 * 배열이다. 게시판은 방 바닥의 물건으로, 나머지 다섯은 방 플래그로 정한다. 게시판은 그 관찰자에게 `게시판` 명령이 통할 때만 있다.
 */

const OBSERVER = 'me'
/** 값의 차례와 다르게 둔, 방 플래그로 정하는 다섯 시설의 비트. */
const ALL_SERVICES = [RREPAI, RPOSTO, RPAWNS, RBANK, RSHOPP]

/** 기준 월드의 게시판처럼 배경으로 그린 물건. */
function makeBoard(
  instanceId: string,
  { type = 100, special = 4, flags = flagsHex(OSCENE) } = {},
): ItemInstance {
  return makeItem(instanceId, '게시판', flags, [], { keys: ['게시판'], type, special })
}

/** 투명체를 감지하는 `seer`와 감지하지 못하는 사람이 함께 쓰는 입력. */
const withSeer = () =>
  makeRoomViewSources({
    resolveActorFlags: (id) => (id === 'seer' ? flagsHex(PDINVI) : ''),
  })

/** 플래그 `bits`를 켠 방을 밝은 눈의 관찰자가 본 시설. */
function servicesOf(...bits: number[]) {
  const room = makeRoom({ flags: roomFlags(...bits) })
  return projectRoomView(room, makeRoomViewSources(), OBSERVER).services
}

describe('projectRoomView — 시설', () => {
  it.each([
    ['상점', RSHOPP, 'shop'],
    ['은행', RBANK, 'bank'],
    ['우체국', RPOSTO, 'post'],
    ['전당포', RPAWNS, 'pawn'],
    ['수리점', RREPAI, 'repair'],
  ])('%s이면 그 값 하나를 싣는다', (_name, bit, service) => {
    expect(servicesOf(bit)).toEqual([service])
  })

  it('시설이 없는 방은 빈 배열이다', () => {
    expect(servicesOf()).toEqual([])
  })

  it('다섯을 함께 가진 방은 상점, 은행, 우체국, 전당포, 수리점의 차례다', () => {
    expect(servicesOf(...ALL_SERVICES)).toEqual(['shop', 'bank', 'post', 'pawn', 'repair'])
  })

  it('방 플래그의 시설은 투명체를 감지하는 관찰자와 아닌 관찰자에게 같은 값을 싣는다', () => {
    const room = makeRoom({
      flags: roomFlags(RSHOPP),
      creatures: [makeCreature('1:m0', '유령', { flags: flagsHex(MINVIS) })],
    })
    const project = createRoomViewProjector(room, withSeer())

    expect(project('seer')).toMatchObject({ services: ['shop'], creatures: [{ name: '유령' }] })
    expect(project(OBSERVER)).toMatchObject({ services: ['shop'], creatures: [] })
  })
})

describe('projectRoomView — 게시판', () => {
  it.each([
    ['게시판이 있는 방', [makeBoard('1:0')]],
    ['게시판이 둘인 방', [makeBoard('1:0'), makeBoard('1:1', { type: 101 })]],
    ['special이 4가 아닌 게시판의 방(방 3339)', [makeBoard('1:0', { type: 107, special: 7 })]],
  ])('%s은 게시판을 한 번 싣고 물건 목록에는 두지 않는다', (_name, items) => {
    const view = projectRoomView(makeRoom({ items }), makeRoomViewSources(), OBSERVER)

    expect(view).toMatchObject({ services: ['board'], items: [] })
  })

  it.each([
    ['상점', [RSHOPP], ['shop', 'board']],
    ['전당포, 수리점', [RPAWNS, RREPAI], ['board', 'pawn', 'repair']],
    ['다섯 시설의 방', ALL_SERVICES, ['shop', 'bank', 'post', 'board', 'pawn', 'repair']],
  ])('%s에 게시판도 있으면 게시판은 우체국 뒤, 전당포 앞이다', (_name, bits, services) => {
    const room = makeRoom({ flags: roomFlags(...bits), items: [makeBoard('1:0')] })

    expect(projectRoomView(room, makeRoomViewSources(), OBSERVER).services).toEqual(services)
  })

  it('투명한 게시판은 투명체를 감지하는 관찰자에게만 싣는다', () => {
    const room = makeRoom({ items: [makeBoard('1:0', { flags: flagsHex(OSCENE, OINVIS) })] })
    const project = createRoomViewProjector(room, withSeer())

    expect(project(OBSERVER).services).toEqual([])
    expect(project('seer').services).toEqual(['board'])
  })

  it('투명한 것이 없는 방의 게시판은 투명체를 감지하는 관찰자에게도 싣는다', () => {
    const room = makeRoom({ items: [makeBoard('1:0')] })

    expect(projectRoomView(room, withSeer(), 'seer').services).toEqual(['board'])
  })

  it.each([
    ['게시판이 아닌 물건만 있는 방', [makeItem('1:0', '동전', flagsHex(), [], { type: 100 })]],
    ['게시판 표에 없는 type의 물건만 있는 방', [makeBoard('1:0', { type: 99 })]],
    [
      '표에 없는 type의 물건이 게시판보다 앞에 있는 방',
      [makeBoard('1:0', { type: 99 }), makeBoard('1:1')],
    ],
  ])('%s은 빈 배열이다', (_name, items) => {
    expect(projectRoomView(makeRoom({ items }), makeRoomViewSources(), OBSERVER).services).toEqual(
      [],
    )
  })
})

// 시설을 더하기 전에도 통과하는 회귀 시험이다.
describe('projectRoomView — 가려진 시설', () => {
  it('어두우면 게시판이 있는 방도 빈 배열이다', () => {
    const room = makeRoom({ flags: roomFlags(RDARKR), items: [makeBoard('1:0')] })

    expect(projectRoomView(room, makeRoomViewSources(), OBSERVER)).toMatchObject({
      obscured: 'dark',
      services: [],
    })
  })

  it('실명한 관찰자에게는 게시판이 있는 방도 빈 배열이다', () => {
    const room = makeRoom({ items: [makeBoard('1:0')] })
    const sources = makeRoomViewSources({ resolveActorFlags: () => flagsHex(PBLIND) })

    expect(projectRoomView(room, sources, OBSERVER)).toMatchObject({
      obscured: 'blind',
      services: [],
    })
  })

  it('어두우면 다섯을 함께 가진 방도 빈 배열이다', () => {
    const room = makeRoom({ flags: roomFlags(...ALL_SERVICES, RDARKR) })

    expect(projectRoomView(room, makeRoomViewSources(), OBSERVER)).toMatchObject({
      obscured: 'dark',
      services: [],
    })
  })

  it('실명한 관찰자에게는 다섯을 함께 가진 방도 빈 배열이다', () => {
    const room = makeRoom({ flags: roomFlags(...ALL_SERVICES) })
    const sources = makeRoomViewSources({ resolveActorFlags: () => flagsHex(PBLIND) })

    expect(projectRoomView(room, sources, OBSERVER)).toMatchObject({
      obscured: 'blind',
      services: [],
    })
  })
})
