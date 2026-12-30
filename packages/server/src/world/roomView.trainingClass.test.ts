import { describe, expect, it } from 'vitest'
import { trainingFlagsForClass } from '../progression/train.testutil.js'
import { RTRAIN } from '../progression/train.js'
import { setFlag } from './door.js'
import { MINVIS, PBLIND, PDINVI } from './hexFlags.js'
import { RDARKR } from './roomFlags.js'
import { flagsHex, makeCreature, makeRoom, makeRoomViewSources } from './roomFixtures.testutil.js'
import { createRoomViewProjector, projectRoomView } from './roomView.js'

/** 방 뷰의 `trainingClass` — 수련장이면 그 수련장의 직업(1~8), 아니거나 가려졌으면 `null`이다. */

const CLASSES = [1, 2, 3, 4, 5, 6, 7, 8]
const OBSERVER = 'me'

/** 직업 `cls`의 수련장 비트에 다른 방 비트를 더한 flags. */
function trainingFlags(cls: number, ...bits: number[]): number[] {
  const flags = trainingFlagsForClass(cls)
  for (const bit of bits) setFlag(flags, bit)
  return flags
}

describe('projectRoomView — 수련장의 직업', () => {
  it.each(CLASSES)('직업 %i의 수련장이면 그 직업을 싣는다', (cls) => {
    const room = makeRoom({ flags: trainingFlags(cls) })

    expect(projectRoomView(room, makeRoomViewSources(), OBSERVER).trainingClass).toBe(cls)
  })

  it('수련장이 아닌 방은 null이다', () => {
    expect(projectRoomView(makeRoom(), makeRoomViewSources(), OBSERVER).trainingClass).toBeNull()
  })

  it('직업 비트만 있고 RTRAIN이 없으면 null이다', () => {
    const flags: number[] = [0]
    for (const offset of [1, 2, 3]) setFlag(flags, RTRAIN + offset)

    const view = projectRoomView(makeRoom({ flags }), makeRoomViewSources(), OBSERVER)

    expect(view.trainingClass).toBeNull()
  })

  it('투명체를 감지하는 관찰자와 아닌 관찰자에게 같은 값을 싣는다', () => {
    const room = makeRoom({
      flags: trainingFlags(5),
      creatures: [makeCreature('1:m0', '유령', { flags: flagsHex(MINVIS) })],
    })
    const project = createRoomViewProjector(
      room,
      makeRoomViewSources({
        resolveActorFlags: (id) => (id === 'seer' ? flagsHex(PDINVI) : ''),
      }),
    )

    expect(project('seer')).toMatchObject({ trainingClass: 5, creatures: [{ name: '유령' }] })
    expect(project(OBSERVER)).toMatchObject({ trainingClass: 5, creatures: [] })
  })
})

describe('projectRoomView — 가려진 수련장', () => {
  it.each(CLASSES)('어두우면 직업 %i의 수련장도 null이다', (cls) => {
    const room = makeRoom({ flags: trainingFlags(cls, RDARKR) })

    expect(projectRoomView(room, makeRoomViewSources(), OBSERVER)).toMatchObject({
      obscured: 'dark',
      trainingClass: null,
    })
  })

  it.each(CLASSES)('실명한 관찰자에게는 직업 %i의 수련장도 null이다', (cls) => {
    const room = makeRoom({ flags: trainingFlags(cls) })
    const sources = makeRoomViewSources({ resolveActorFlags: () => flagsHex(PBLIND) })

    expect(projectRoomView(room, sources, OBSERVER)).toMatchObject({
      obscured: 'blind',
      trainingClass: null,
    })
  })
})
