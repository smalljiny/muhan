import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import type { RoomNode } from 'shared'
import { intInRangeArb } from 'shared/property/arbitraries.testutil'
import { resolveBoard } from '../board/boardGates.js'
import { RTRAIN } from '../progression/train.js'
import { XINVIS, XSECRT } from './door.js'
import {
  MHIDDN,
  MINVIS,
  OINVIS,
  OSCENE,
  PBLIND,
  PDINVI,
  PHIDDN,
  PINVIS,
  PLIGHT,
} from './hexFlags.js'
import { RBANK, RDARKN, RDARKR, RPAWNS, RPOSTO, RREPAI, RSHOPP } from './roomFlags.js'
import { isRoomDark, judgeSight, type SightTraits } from './roomSight.js'
import {
  createRoomViewProjector,
  projectRoomView,
  visibleCreatureIds,
  type RoomViewSources,
} from './roomView.js'
import {
  exitFlags,
  flagsHex,
  makeCreature,
  makeExit,
  makeItem,
  makeRoom,
  roomFlags,
} from './roomFixtures.testutil.js'

/**
 * 방 뷰 시야 게이트 property 테스트(스펙 §3.3·§3.8, `docs/specs/property-testing.md` 규약).
 *
 * 무작위 방(RDARKR/RDARKN 비트·수련장 비트·시설 비트·출구·아이템·게시판·몬스터)·점유자·캐릭터 flags·게임 시각·시야 특성에서
 * - (a) `obscured`가 있으면 내용 필드(name·longDesc·배열 여섯·trainingClass)가 모두 비었고 roomId는 남는다.
 * - (b) `judgeSight`가 `clear`인 관찰자의 뷰는 시야 입력을 모두 밝게 둔 투영(낮 12시, 어둠 비트 제거)과 같다.
 *   `clear`가 아니면 `obscured`가 판정 결과와 같다.
 * - (c) PBLIND 관찰자는 늘 `obscured === 'blind'`다.
 * - (d) `visibleCreatureIds`는 같은 관찰자의 방 뷰가 싣는 몬스터 id와 같다.
 * - (e) 가려지지 않은 뷰의 `services`에 `board`가 있는지는 관찰자의 진짜 flags로 부른 `resolveBoard`의 통과와 같다.
 *
 * 비-vacuity: 어둠 비트·PBLIND·빛을 독립적으로 뽑아 clear·dark·blind 세 결과가 모두 나온다. 판정 순서를
 * 일부러 뒤집으면(예: 실명보다 빛을 먼저) (c)가 shrink된 반례를 보고한다.
 */

const IDS = ['c0', 'c1', 'c2', 'c3'] as const
const OUTSIDER = 'outsider'

/** 캐릭터 P-flag 후보 — 실명·은신·투명·투명체 감지·발광. */
const charFlagsArb = fc
  .subarray([PBLIND, PHIDDN, PINVIS, PDINVI, PLIGHT])
  .map((bits) => flagsHex(...bits))

const traitsArb: fc.Arbitrary<SightTraits> = fc.record({
  race: intInRangeArb(0, 8),
  charClass: intInRangeArb(0, 13),
  hasLight: fc.boolean(),
})

const characterArb = fc.record({ flags: charFlagsArb, traits: traitsArb })

const scenarioArb = fc.record({
  darkBits: fc.subarray([RDARKR, RDARKN]),
  /** 수련장 비트와 직업 비트 셋. 가려진 방이 수련장의 직업을 흘리지 않는지 본다. */
  trainingBits: fc.subarray([RTRAIN, RTRAIN + 1, RTRAIN + 2, RTRAIN + 3]),
  /** 방 플래그로 정하는 다섯 시설의 비트. 가려진 방이 시설을 흘리지 않는지 본다. */
  serviceBits: fc.subarray([RSHOPP, RBANK, RPOSTO, RPAWNS, RREPAI]),
  hour: intInRangeArb(0, 23),
  occupants: fc.subarray([...IDS]),
  characters: fc.record({
    c0: characterArb,
    c1: characterArb,
    c2: characterArb,
    c3: characterArb,
    [OUTSIDER]: characterArb,
  }),
  exitBits: fc.subarray([XSECRT, XINVIS]),
  itemInvisible: fc.boolean(),
  /** 게시판 물건 0~2개. 99는 게시판 표에 없는 type이다. */
  boards: fc.array(fc.record({ type: fc.constantFrom(100, 107, 99), invisible: fc.boolean() }), {
    maxLength: 2,
  }),
  creatureInvisible: fc.boolean(),
  observer: fc.constantFrom<string>(...IDS, OUTSIDER),
})

type Scenario = typeof scenarioArb extends fc.Arbitrary<infer T> ? T : never

/** 시나리오의 캐릭터 표에서 한 캐릭터를 꺼낸다(관찰자·점유자 id는 모두 표에 있다). */
function characterOf(s: Scenario, id: string): { flags: string; traits: SightTraits } {
  const found = (s.characters as Record<string, { flags: string; traits: SightTraits }>)[id]
  if (found === undefined) throw new Error(`캐릭터 ${id} 없음`)
  return found
}

function roomOf(s: Scenario, darkBits: readonly number[]): RoomNode {
  return makeRoom({
    roomId: 7,
    flags: roomFlags(...darkBits, ...s.trainingBits, ...s.serviceBits),
    exits: [makeExit('동'), makeExit('숨은문', exitFlags(...s.exitBits))],
    items: [
      makeItem('7:0', '동전', s.itemInvisible ? flagsHex(OINVIS) : flagsHex()),
      ...s.boards.map(({ type, invisible }, i) =>
        makeItem(
          `7:${i + 1}`,
          '게시판',
          invisible ? flagsHex(OSCENE, OINVIS) : flagsHex(OSCENE),
          [],
          { keys: ['게시판'], type },
        ),
      ),
    ],
    creatures: [
      makeCreature('7:m0', '들쥐', { flags: s.creatureInvisible ? flagsHex(MINVIS) : flagsHex() }),
    ],
    occupants: new Set(s.occupants),
  })
}

function sourcesOf(s: Scenario, hour: number): RoomViewSources {
  const character = (id: string) => characterOf(s, id)
  return {
    resolveCharacterName: (id) => `이름:${id}`,
    resolveActorFlags: (id) => character(id).flags,
    resolveSightTraits: (id) => character(id).traits,
    currentHour: () => hour,
    resolveKnownRoom: () => undefined,
  }
}

/** 투영기와 독립적으로 판정 모듈만으로 낸 기대 시야. */
function expectedSight(s: Scenario) {
  const character = (id: string) => characterOf(s, id)
  return judgeSight({
    observerFlags: character(s.observer).flags,
    observerTraits: () => character(s.observer).traits,
    roomDark: isRoomDark(roomFlags(...s.darkBits), s.hour),
    anyOccupantLit: () => s.occupants.some((id) => character(id).traits.hasLight),
  })
}

describe('createRoomViewProjector — 시야 게이트 (property)', () => {
  it('(a) obscured가 있으면 내용 필드가 모두 비었고 roomId는 남는다', () => {
    fc.assert(
      fc.property(scenarioArb, (s) => {
        const view = createRoomViewProjector(
          roomOf(s, s.darkBits),
          sourcesOf(s, s.hour),
        )(s.observer)
        if (view.obscured === undefined) return
        expect(view).toEqual({
          roomId: 7,
          name: '',
          longDesc: '',
          exits: [],
          exitPlaces: [],
          occupants: [],
          items: [],
          creatures: [],
          trainingClass: null,
          services: [],
          obscured: view.obscured,
        })
      }),
    )
  })

  it('(b) clear 관찰자의 뷰는 시야 입력을 밝게 둔 투영과 같고, 아니면 obscured가 판정과 같다', () => {
    fc.assert(
      fc.property(scenarioArb, (s) => {
        const sight = expectedSight(s)
        const view = projectRoomView(roomOf(s, s.darkBits), sourcesOf(s, s.hour), s.observer)
        if (sight === 'clear') {
          const bright = projectRoomView(roomOf(s, []), sourcesOf(s, 12), s.observer)
          expect(view).toEqual(bright)
          expect(view.obscured).toBeUndefined()
        } else {
          expect(view.obscured).toBe(sight)
        }
      }),
    )
  })

  it('(c) PBLIND 관찰자는 늘 blind다', () => {
    fc.assert(
      fc.property(scenarioArb, (s) => {
        const blinded: Scenario = {
          ...s,
          characters: {
            ...s.characters,
            [s.observer]: { ...characterOf(s, s.observer), flags: flagsHex(PBLIND) },
          },
        }
        const view = projectRoomView(
          roomOf(blinded, blinded.darkBits),
          sourcesOf(blinded, blinded.hour),
          blinded.observer,
        )
        expect(view.obscured).toBe('blind')
      }),
    )
  })

  it('(e) 가려지지 않은 뷰에 board가 있는지는 게시판 명령의 판정과 같다', () => {
    fc.assert(
      fc.property(scenarioArb, (s) => {
        const room = roomOf(s, s.darkBits)
        const view = projectRoomView(room, sourcesOf(s, s.hour), s.observer)
        if (view.obscured !== undefined) return
        const { flags } = characterOf(s, s.observer)
        expect(view.services.includes('board')).toBe(
          resolveBoard(room, flags, { requireSpecial: false }).ok,
        )
      }),
    )
  })
})

/** 숨음·투명·죽음이 섞인 몬스터들. id는 배열 차례로 붙인다. */
const creaturesArb = fc.array(
  fc.record({ bits: fc.subarray([MHIDDN, MINVIS]), hpcur: fc.constantFrom(0, 10) }),
  { maxLength: 5 },
)

describe('visibleCreatureIds (property)', () => {
  it('(d) 방 뷰가 싣는 몬스터의 id와 같다', () => {
    fc.assert(
      fc.property(scenarioArb, creaturesArb, (s, creatures) => {
        const room: RoomNode = {
          ...roomOf(s, s.darkBits),
          creatures: creatures.map(({ bits, hpcur }, i) =>
            makeCreature(`7:m${i}`, '들쥐', { flags: flagsHex(...bits), hpcur }),
          ),
        }
        const sources = sourcesOf(s, s.hour)
        const shown = projectRoomView(room, sources, s.observer).creatures
        expect([...visibleCreatureIds(room, sources, s.observer)]).toEqual(
          shown.map((creature) => creature.instanceId),
        )
      }),
    )
  })
})
