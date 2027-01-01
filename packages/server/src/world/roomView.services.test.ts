import { describe, expect, it } from 'vitest'
import { MINVIS, PBLIND, PDINVI } from './hexFlags.js'
import { RBANK, RDARKR, RPAWNS, RPOSTO, RREPAI, RSHOPP } from './roomFlags.js'
import {
  flagsHex,
  makeCreature,
  makeRoom,
  makeRoomViewSources,
  roomFlags,
} from './roomFixtures.testutil.js'
import { createRoomViewProjector, projectRoomView } from './roomView.js'

/** 방 뷰의 `services` — 상점, 은행, 우체국의 차례로 그 방의 시설을 싣고, 없거나 가려졌으면 빈 배열이다. */

const OBSERVER = 'me'
/** 값의 차례와 다르게 둔 세 시설의 비트. */
const ALL_SERVICES = [RPOSTO, RBANK, RSHOPP]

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
  ])('%s이면 그 값 하나를 싣는다', (_name, bit, service) => {
    expect(servicesOf(bit)).toEqual([service])
  })

  it('시설이 없는 방은 빈 배열이다', () => {
    expect(servicesOf()).toEqual([])
  })

  it('셋을 함께 가진 방은 상점, 은행, 우체국의 차례다', () => {
    expect(servicesOf(...ALL_SERVICES)).toEqual(['shop', 'bank', 'post'])
  })

  it('전당포와 수리점은 싣지 않는다', () => {
    expect(servicesOf(RPAWNS, RREPAI)).toEqual([])
  })

  it('투명체를 감지하는 관찰자와 아닌 관찰자에게 같은 값을 싣는다', () => {
    const room = makeRoom({
      flags: roomFlags(RSHOPP),
      creatures: [makeCreature('1:m0', '유령', { flags: flagsHex(MINVIS) })],
    })
    const project = createRoomViewProjector(
      room,
      makeRoomViewSources({
        resolveActorFlags: (id) => (id === 'seer' ? flagsHex(PDINVI) : ''),
      }),
    )

    expect(project('seer')).toMatchObject({ services: ['shop'], creatures: [{ name: '유령' }] })
    expect(project(OBSERVER)).toMatchObject({ services: ['shop'], creatures: [] })
  })
})

describe('projectRoomView — 가려진 시설', () => {
  it('어두우면 셋을 함께 가진 방도 빈 배열이다', () => {
    const room = makeRoom({ flags: roomFlags(...ALL_SERVICES, RDARKR) })

    expect(projectRoomView(room, makeRoomViewSources(), OBSERVER)).toMatchObject({
      obscured: 'dark',
      services: [],
    })
  })

  it('실명한 관찰자에게는 셋을 함께 가진 방도 빈 배열이다', () => {
    const room = makeRoom({ flags: roomFlags(...ALL_SERVICES) })
    const sources = makeRoomViewSources({ resolveActorFlags: () => flagsHex(PBLIND) })

    expect(projectRoomView(room, sources, OBSERVER)).toMatchObject({
      obscured: 'blind',
      services: [],
    })
  })
})
