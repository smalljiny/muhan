import { describe, it, expect, vi } from 'vitest'
import { XINVIS, XNOSEE, XSECRT } from './door.js'
import { MHIDDN, MINVIS, OHIDDN, OINVIS, OSCENE, PDINVI, PHIDDN, PINVIS } from './hexFlags.js'
import { createRoomViewProjector, projectRoomView } from './roomView.js'
import type { ResolveActorFlags } from './occupantVisibility.js'
import {
  exitFlags,
  flagsHex,
  makeCreature,
  makeExit,
  makeItem,
  makeRoom,
  makeRoomViewSources,
} from './roomFixtures.testutil.js'

/**
 * 방 표시의 관찰자 기준 투명 필터(스펙 §3.9, D12) — 점유자 목록은 `isHiddenFrom`(PHIDDN, 또는 관찰자가
 * 감지하지 못하는 PINVIS)으로 거르고, 투명체 감지(PDINVI) 관찰자는 MINVIS 몬스터·OINVIS 아이템·XINVIS
 * 출구까지 본다(room.c:570·637·672, object.c:190).
 */

const resolveAll = (characterId: string): string => `이름:${characterId}`

/** 이름은 `이름:<id>`로 해석하고 flags 리졸버만 바꾼 방 뷰 입력 묶음. */
const withFlags = (resolveActorFlags: ResolveActorFlags) =>
  makeRoomViewSources({ resolveCharacterName: resolveAll, resolveActorFlags })

/** characterId → 비트 목록 표로 합성 flags 리졸버를 만든다. 표에 없으면 빈 hex다. */
function flagsResolver(table: Record<string, number[]>): ResolveActorFlags {
  return (id) => flagsHex(...(table[id] ?? []))
}

const occupantIds = (view: { occupants: readonly { characterId: string }[] }): string[] =>
  view.occupants.map((o) => o.characterId)

describe('projectRoomView — 점유자 투명 필터(PINVIS·PDINVI)', () => {
  const room = makeRoom({ occupants: new Set(['plain', 'ghost', 'seer']) })
  const resolveActorFlags = flagsResolver({ ghost: [PINVIS], seer: [PDINVI] })

  it('투명 점유자를 감지 없는 관찰자 목록에서 뺀다', () => {
    const view = projectRoomView(room, withFlags(resolveActorFlags), 'plain')
    expect(occupantIds(view)).toEqual(['plain', 'seer'])
  })

  it('투명체 감지 관찰자에게는 투명 점유자가 남는다', () => {
    const view = projectRoomView(room, withFlags(resolveActorFlags), 'seer')
    expect(occupantIds(view)).toEqual(['ghost', 'plain', 'seer'])
  })

  it('투명한 본인은 자기 뷰에 남는다', () => {
    const view = projectRoomView(room, withFlags(resolveActorFlags), 'ghost')
    expect(occupantIds(view)).toEqual(['ghost', 'plain', 'seer'])
  })

  it('은신(PHIDDN) 점유자는 투명체 감지 관찰자에게도 빠진다', () => {
    const hiddenRoom = makeRoom({ occupants: new Set(['hider', 'seer']) })
    const view = projectRoomView(
      hiddenRoom,
      withFlags(flagsResolver({ hider: [PHIDDN], seer: [PDINVI] })),
      'seer',
    )
    expect(occupantIds(view)).toEqual(['seer'])
  })
})

describe('projectRoomView — 투명체 감지 관찰자의 출구·아이템·몬스터', () => {
  const room = makeRoom({
    occupants: new Set(['plain', 'seer']),
    exits: [
      makeExit('동'),
      makeExit('투명문', exitFlags(XINVIS)),
      makeExit('비밀문', exitFlags(XSECRT)),
      makeExit('불가시문', exitFlags(XNOSEE)),
      makeExit('비밀투명문', exitFlags(XINVIS, XSECRT)),
    ],
    items: [
      makeItem('1:0', '동전'),
      makeItem('1:1', '투명 반지', flagsHex(OINVIS)),
      makeItem('1:2', '숨긴 열쇠', flagsHex(OHIDDN)),
      makeItem('1:3', '풍경', flagsHex(OSCENE)),
      makeItem('1:4', '숨긴 투명 구슬', flagsHex(OINVIS, OHIDDN)),
    ],
    creatures: [
      makeCreature('1:m0', '들쥐'),
      makeCreature('1:m1', '유령', { flags: flagsHex(MINVIS) }),
      makeCreature('1:m2', '숨은 자객', { flags: flagsHex(MHIDDN) }),
      makeCreature('1:m3', '죽은 유령', { flags: flagsHex(MINVIS), hpcur: 0 }),
    ],
  })
  const resolveActorFlags = flagsResolver({ seer: [PDINVI] })

  it('감지 관찰자에게는 XINVIS 출구·OINVIS 아이템·MINVIS 몬스터를 싣는다', () => {
    const view = projectRoomView(room, withFlags(resolveActorFlags), 'seer')

    expect(view.exits).toEqual(['동', '투명문'])
    expect(view.items).toEqual([
      { instanceId: '1:0', name: '동전' },
      { instanceId: '1:1', name: '투명 반지' },
    ])
    expect(view.creatures).toEqual([
      { instanceId: '1:m0', name: '들쥐', level: 3, unkillable: false },
      { instanceId: '1:m1', name: '유령', level: 3, unkillable: false },
    ])
  })

  it('감지 없는 관찰자에게는 투명 개체를 지금처럼 뺀다', () => {
    const view = projectRoomView(room, withFlags(resolveActorFlags), 'plain')

    expect(view.exits).toEqual(['동'])
    expect(view.items).toEqual([{ instanceId: '1:0', name: '동전' }])
    expect(view.creatures).toEqual([
      { instanceId: '1:m0', name: '들쥐', level: 3, unkillable: false },
    ])
  })
})

describe('createRoomViewProjector — 관찰자 투명 감지 캐시', () => {
  const room = makeRoom({
    occupants: new Set(['plain', 'ghost', 'seer', 'seer2']),
    exits: [makeExit('동'), makeExit('투명문', exitFlags(XINVIS))],
    creatures: [makeCreature('1:m0', '유령', { flags: flagsHex(MINVIS) })],
  })
  const table = { ghost: [PINVIS], seer: [PDINVI], seer2: [PDINVI] }

  it('관찰자 3명을 투영해도 flags 리졸버는 캐릭터당 1회만 부른다', () => {
    const resolve = vi.fn(flagsResolver(table))
    const project = createRoomViewProjector(room, withFlags(resolve))

    for (const observerId of ['plain', 'seer', 'ghost']) project(observerId)

    const calls = resolve.mock.calls.map(([id]) => id).sort()
    expect(calls).toEqual(['ghost', 'plain', 'seer', 'seer2'].sort())
  })

  it('관찰자마다 projectRoomView와 같은 뷰를 돌려준다', () => {
    const resolveActorFlags = flagsResolver(table)
    const project = createRoomViewProjector(room, withFlags(resolveActorFlags))

    for (const observerId of ['plain', 'ghost', 'seer', 'seer2', 'outsider']) {
      expect(project(observerId)).toEqual(
        projectRoomView(room, withFlags(resolveActorFlags), observerId),
      )
    }
  })

  it('투명 개체가 있는 방에서 관찰자 flags 리졸버가 던지면 그 관찰자 호출만 던지고 다음 관찰자의 base·뷰는 정상이다', () => {
    const boom = new Error('flags down')
    const resolveActorFlags = flagsResolver(table)
    const project = createRoomViewProjector(
      room,
      withFlags((id) => {
        if (id === 'broken') throw boom
        return resolveActorFlags(id)
      }),
    )

    expect(() => project('broken')).toThrow(boom)

    for (const observerId of ['seer', 'plain']) {
      expect(project(observerId)).toEqual(
        projectRoomView(room, withFlags(resolveActorFlags), observerId),
      )
    }
    expect(project('seer').exits).toEqual(['동', '투명문'])
    expect(project('plain').exits).toEqual(['동'])
  })

  it('base는 감지 유무별로 한 벌씩만 만들어 같은 쪽 관찰자끼리 공유한다', () => {
    const project = createRoomViewProjector(room, withFlags(flagsResolver(table)))

    const plain = project('plain')
    const ghost = project('ghost')
    const seer = project('seer')
    const seer2 = project('seer2')

    expect(plain.exits).toBe(ghost.exits)
    expect(plain.creatures).toBe(ghost.creatures)
    expect(seer.exits).toBe(seer2.exits)
    expect(seer.creatures).toBe(seer2.creatures)
    expect(seer.exits).not.toBe(plain.exits)
    expect(seer.exits).toEqual(['동', '투명문'])
    expect(plain.exits).toEqual(['동'])
  })
})
