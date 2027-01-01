import { describe, it, expect, vi } from 'vitest'
import type { Character, RoomNode } from 'shared'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import type { LiveCharacterEntry } from '../world/liveCharacterEntry.js'
import { XSECRT } from '../world/door.js'
import { OHIDDN, MHIDDN } from '../world/hexFlags.js'
import {
  exitFlags,
  flagsHex,
  HIDDEN_FLAGS,
  makeExitTo,
  makeItem,
  makeCreature,
  makeRoom as makeRoomBase,
  makeRoomViewSources,
} from '../world/roomFixtures.testutil.js'
import { buildRoomSummary, buildSessionLiveWorld } from './liveWorldBinding.js'

/**
 * buildRoomSummary — world:room emit용 방 뷰 파생 단위 스펙.
 *
 * exits는 반드시 exit **이름**(ExitEdge.name)이어야 한다(인덱스 아님 — tryMove selector 계약).
 * 미해석 방은 undefined를 반환해 enterCommand가 world:room을 건너뛴다. 가시성 필터·점유자 이름 해석
 * 규칙 자체는 `projectRoomView`(roomView.test.ts)가 담당하나, 이 파생기가 실제로 그 변환을 경유하는지는
 * 여기서 확인한다 — 위임이 끊기면 진입 경로만 조용히 숨김 개체를 노출한다.
 */

/**
 * 방 픽스처. 출구는 이름 문자열(플래그 없음) 또는 `{name, flags}` 쌍으로 준다 — 비밀 출구 케이스가
 * 플래그를 실을 수 있어야 한다. 나머지 필드는 overrides로 덮어쓴다.
 */
function makeRoom(
  roomId: number,
  exits: (string | { name: string; flags: number[] })[],
  overrides: Partial<RoomNode> = {},
): RoomNode {
  return makeRoomBase({
    roomId,
    name: `방-${roomId}`,
    shortDesc: '',
    longDesc: '',
    exits: exits.map((exit) => {
      const { name, flags } = typeof exit === 'string' ? { name: exit, flags: exitFlags() } : exit
      return makeExitTo(name, roomId + 1, flags)
    }),
    ...overrides,
  })
}

/** 이름을 해석하지 못하는 기본 리졸버 — 점유자를 다루지 않는 케이스의 잡음을 없앤다. */
const noNames = (): undefined => undefined

/** 숨은 점유자가 없는 기본 은신 판정. */
const noneHidden = (): string => ''

/** 이름·flags 리졸버만 바꾼 방 뷰 입력 묶음. */
const sourcesOf = (
  resolveCharacterName: (characterId: string) => string | undefined,
  resolveActorFlags: (characterId: string) => string,
) => makeRoomViewSources({ resolveCharacterName, resolveActorFlags })

/** 진입 관찰자 기본값 — 점유자를 다루지 않는 케이스에서는 의미가 없다. */
const OBSERVER = 'observer'

describe('buildRoomSummary', () => {
  it('해석된 방을 world:room 전 필드(이름·설명·출구·점유자·아이템·몬스터)로 변환한다', () => {
    const rooms = new Map<number, RoomNode>([
      [
        50,
        makeRoom(50, ['북', '남'], {
          name: '광장',
          longDesc: '넓은 광장이다.',
          items: [makeItem('obj-1', '단검')],
          creatures: [makeCreature('crt-1', '쥐')],
        }),
      ],
    ])
    const summary = buildRoomSummary((id) => rooms.get(id), sourcesOf(noNames, noneHidden))

    expect(summary(50, OBSERVER)).toEqual({
      roomId: 50,
      name: '광장',
      longDesc: '넓은 광장이다.',
      exits: ['북', '남'],
      exitPlaces: [null, null],
      occupants: [],
      items: [{ instanceId: 'obj-1', name: '단검' }],
      creatures: [{ instanceId: 'crt-1', name: '쥐', level: 3, unkillable: false }],
      trainingClass: null,
      services: [],
    })
  })

  it('출구가 없는 방은 빈 exits 배열을 준다', () => {
    const rooms = new Map<number, RoomNode>([[7, makeRoom(7, [])]])
    const summary = buildRoomSummary((id) => rooms.get(id), sourcesOf(noNames, noneHidden))

    expect(summary(7, OBSERVER)).toEqual({
      roomId: 7,
      name: '방-7',
      longDesc: '',
      exits: [],
      exitPlaces: [],
      occupants: [],
      items: [],
      creatures: [],
      trainingClass: null,
      services: [],
    })
  })

  it('미해석 방(resolveRoom undefined)은 undefined를 반환한다', () => {
    const summary = buildRoomSummary(() => undefined, sourcesOf(noNames, noneHidden))

    expect(summary(9999, OBSERVER)).toBeUndefined()
  })

  it('숨김 아이템·숨김 몬스터·비밀 출구를 걸러 낸다 (projectRoomView 위임 확인)', () => {
    const rooms = new Map<number, RoomNode>([
      [
        3,
        makeRoom(3, ['북', { name: '숨은문', flags: exitFlags(XSECRT) }], {
          items: [
            makeItem('obj-1', '보이는 단검'),
            makeItem('obj-2', '숨은 열쇠', flagsHex(OHIDDN)),
          ],
          creatures: [
            makeCreature('crt-1', '보이는 쥐'),
            makeCreature('crt-2', '숨은 도적', { flags: flagsHex(MHIDDN) }),
          ],
        }),
      ],
    ])
    const summary = buildRoomSummary((id) => rooms.get(id), sourcesOf(noNames, noneHidden))
    const view = summary(3, OBSERVER)

    expect(view?.exits).toEqual(['북'])
    expect(view?.items).toEqual([{ instanceId: 'obj-1', name: '보이는 단검' }])
    expect(view?.creatures).toEqual([
      { instanceId: 'crt-1', name: '보이는 쥐', level: 3, unkillable: false },
    ])
  })

  it('점유자 이름을 resolveCharacterName으로 해석하고 미해석 id는 제외한다', () => {
    const rooms = new Map<number, RoomNode>([
      [4, makeRoom(4, [], { occupants: new Set(['char-1', 'char-ghost']) })],
    ])
    const names = new Map<string, string>([['char-1', '타이']])
    const summary = buildRoomSummary(
      (id) => rooms.get(id),
      sourcesOf((id) => names.get(id), noneHidden),
    )

    expect(summary(4, OBSERVER)?.occupants).toEqual([{ characterId: 'char-1', name: '타이' }])
  })

  it('관찰자 기준으로 숨은 점유자를 빼고 관찰자 본인은 남긴다(projectRoomView 위임 확인)', () => {
    const rooms = new Map<number, RoomNode>([
      [4, makeRoom(4, [], { occupants: new Set(['char-1', 'char-2']) })],
    ])
    const summary = buildRoomSummary(
      (id) => rooms.get(id),
      sourcesOf(
        (id) => `이름:${id}`,
        (id) => (id === 'char-2' ? HIDDEN_FLAGS : ''),
      ),
    )

    expect(summary(4, 'char-1')?.occupants).toEqual([
      { characterId: 'char-1', name: '이름:char-1' },
    ])
    expect(summary(4, 'char-2')?.occupants).toEqual([
      { characterId: 'char-1', name: '이름:char-1' },
      { characterId: 'char-2', name: '이름:char-2' },
    ])
  })
})

describe('buildSessionLiveWorld', () => {
  it('hydrate/place는 진입 코어에 위임하고 roomSummary는 월드 그래프에서 파생하며 now는 묶음 시계이고 combatState는 통지기에 위임한다', async () => {
    const character = { _id: 'char-1', currentRoom: 12 } as unknown as Character
    const live: LiveCharacter = { character, inventory: [] }
    const hydrate = vi.fn(() => Promise.resolve(live))
    const place = vi.fn((l: LiveCharacter) => l)
    const entry: LiveCharacterEntry = {
      hydrate,
      place,
      release: vi.fn(),
      isFresh: () => true,
      captureRelease: (_characterId, run) => ({ result: run(), released: undefined }),
    }
    const rooms = new Map<number, RoomNode>([
      [12, makeRoom(12, ['위'], { occupants: new Set(['char-1']) })],
    ])

    const fighting = { type: 'combat:state' as const, fighting: true, opponentIds: ['crt-1'] }
    const enter = vi.fn(() => fighting)
    const liveWorld = buildSessionLiveWorld({
      entry,
      resolveRoom: (id) => rooms.get(id),
      ...sourcesOf((id) => (id === 'char-1' ? '타이' : undefined), noneHidden),
      now: () => 4321,
      combatState: { enter, sync: vi.fn() },
    })

    // 진입 뷰 스탯 시점은 라이브 월드 묶음 시계를 그대로 위임한다.
    expect(liveWorld.now()).toBe(4321)
    expect(liveWorld.combatState('char-1')).toBe(fighting)
    expect(enter).toHaveBeenCalledWith('char-1')
    await expect(liveWorld.hydrate('char-1')).resolves.toBe(live)
    expect(hydrate).toHaveBeenCalledWith('char-1')
    expect(liveWorld.place(live)).toBe(live)
    expect(place).toHaveBeenCalledWith(live)
    expect(liveWorld.roomSummary(12, 'char-1')).toEqual({
      roomId: 12,
      name: '방-12',
      longDesc: '',
      exits: ['위'],
      exitPlaces: [null],
      // 본인(char-1)도 그대로 실린다 — 본인 제외는 클라이언트 책임이다(스펙 §4).
      occupants: [{ characterId: 'char-1', name: '타이' }],
      items: [],
      creatures: [],
      trainingClass: null,
      services: [],
    })
  })
})
