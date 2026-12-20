import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, type Character, type RoomNode } from 'shared'
import { XLOCKD, XSECRT } from '../../world/door.js'
import { OHIDDN, MINVIS, MPGUAR } from '../../world/hexFlags.js'
import { RONFML, XFEMAL, XFLYSP, XNAKED, XPGUAR } from '../../world/moveGates.js'
import { noopApplyFall, noopReleaseStealth, type TryMoveDeps } from '../../world/tryMove.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { createStealthRelease } from '../stealthRelease.js'
import { createMarkCharacterDirty } from '../../world/markCharacterDirty.js'
import {
  exitFlags,
  flagsHex,
  HIDDEN_FLAGS,
  makeExitTo,
  makeItem,
  makeCreature,
  roomFlags,
  makeRoomViewSources,
} from '../../world/roomFixtures.testutil.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import type { ActorContext } from '../actorContext.js'
import { createMoveHandler, type MoveFallDeps, type MoveHandlerDeps } from './move.js'
import { dispatch, createCommandRegistry } from '../router.js'
import type { ChannelPort } from '../channelPort.js'
import type { PermissionPort } from '../permissionPort.js'

// ── 픽스처 팩토리 (world/roomFixtures.testutil.ts 공유 헬퍼 재사용) ────────────

// 방(8바이트=64비트 flags). roomId·exits·점유자를 지정하고, 나머지는 overrides로 덮어쓴다.
function makeRoom(
  roomId: number,
  exits: RoomNode['exits'],
  occupantIds: string[] = [],
  overrides: Partial<RoomNode> = {},
): RoomNode {
  return {
    roomId,
    name: `방${roomId}`,
    shortDesc: '',
    longDesc: '',
    exits,
    items: [],
    flags: [0, 0, 0, 0, 0, 0, 0, 0],
    occupants: new Set(occupantIds),
    creatures: [],
    permMon: [],
    random: [],
    traffic: 0,
    ...overrides,
  }
}

// 라이브 캐릭터 — 핸들러는 character.currentRoom만 읽고 in-place 갱신하지만, markCharacterDirty가
// 전체 Character 문서를 스냅샷하므로 픽스처도 전체 문서로 채운다(부분 cast는 스냅샷 경로에서 깨진다).
function makeCharacter(currentRoom: number): Character {
  return {
    _id: 'me',
    name: '무한전사',
    class: 4,
    race: 1,
    stats: [16, 18, 12, 10, 14],
    gold: 100,
    currentRoom,
    hpCurrent: 42,
    mpCurrent: 15,
    level: 7,
    experience: 0,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: 5,
    accountId: 'acc-1',
    status: 'active',
    alignment: 1,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
  }
}

function makeLive(currentRoom: number): LiveCharacter {
  return { character: makeCharacter(currentRoom), inventory: [] }
}

// tryMoveDeps 조립기 — 방 Map + vi.fn seam. resolveRoom을 spy로 둬 "tryMove 미호출"을 간접 검증한다
// (real tryMove의 첫 동작이 resolveRoom(currentRoomId)이므로 resolveRoom 미호출 = tryMove 미실행).
function makeTryMoveDeps(rooms: RoomNode[]) {
  const graph = new Map<number, RoomNode>()
  for (const room of rooms) graph.set(room.roomId, room)
  const deps: TryMoveDeps = {
    resolveRoom: vi.fn((roomId: number) => graph.get(roomId)),
    currentHour: () => 12,
    broadcastLeave: vi.fn(),
    broadcastJoin: vi.fn(),
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    stealthRng: vi.fn(() => 1),
    releaseStealth: noopReleaseStealth,
    climbRng: () => 100,
    applyFall: noopApplyFall,
  }
  return { deps, graph }
}

// 낙상 의존 — 이 파일의 케이스는 등반 출구를 쓰지 않아 어떤 seam도 불리지 않는다.
function makeFallDeps(): MoveFallDeps {
  return {
    liveRegistry: { get: vi.fn(), register: vi.fn() },
    combatRegistry: { get: vi.fn() },
    firePlayerDeath: vi.fn(),
    resolveRoomById: vi.fn(),
    sendToCharacter: vi.fn(),
    sendToRoom: vi.fn(),
    revival: {
      ...makeRoomViewSources(),
      resolveCharacterName: noNames,
      resolveActorFlags: () => '',
      presence: { broadcastLeave: vi.fn(), broadcastJoin: vi.fn() },
    },
    logger: { error: vi.fn() },
  }
}

// 이름을 해석하지 못하는 기본 리졸버 — 점유자를 다루지 않는 케이스의 잡음을 없앤다.
const noNames = (): undefined => undefined

// 방 200 도착 시 world:room 완성 기대값 — 출발 100→도착 200(출구 '서'), 점유자·아이템·몬스터 없음.
const ROOM_200_ARRIVAL_EVENT = {
  type: 'world:room',
  roomId: 200,
  name: '방200',
  longDesc: '',
  exits: ['서'],
  occupants: [],
  items: [],
  creatures: [],
} as const

// actor에는 방 필드가 없다(D2) — accountId/characterId만. 핸들러는 currentRoom을 오직 registry에서 읽는다.
const actor: ActorContext = { accountId: 'acc-1', characterId: 'me' }

// handler 조립기 — 4필드 리터럴 반복을 없앤다. overrides가 준 부분만 기본 deps를 덮어쓴다.
function makeHandler(rooms: RoomNode[], overrides: Partial<MoveHandlerDeps> = {}) {
  const { deps } = makeTryMoveDeps(rooms)
  const handler = createMoveHandler({
    liveRegistry: { get: vi.fn(() => makeLive(100)), register: vi.fn() },
    tryMoveDeps: deps,
    markCharacterDirty: vi.fn(),
    ...makeRoomViewSources(),
    resolveCharacterName: noNames,
    resolveActorFlags: () => '',
    now: () => 0,
    fall: makeFallDeps(),
    ...overrides,
  })
  return { handler, deps }
}

describe('createMoveHandler', () => {
  describe('성공 이동 (A≠B, non-vacuous)', () => {
    // 출발 방 A=100, 도착 방 B=200, A≠B. A는 '동'→B 출구를 갖고, B는 '서'→A 명명 출구를 가져
    // exits.map(e=>e.name)이 non-vacuous(['서'])다.
    it('점유자 재배치·live.currentRoom 갱신·world:room 이벤트를 낸다', () => {
      const dest = makeRoom(200, [makeExitTo('서', 100)])
      const source = makeRoom(100, [makeExitTo('동', 200)], ['me'])
      expect(source.roomId).not.toBe(dest.roomId) // A≠B 명시
      const live = makeLive(100)
      const markDirty = vi.fn()
      const { handler } = makeHandler([source, dest], {
        liveRegistry: { get: vi.fn(() => live), register: vi.fn() },
        markCharacterDirty: createMarkCharacterDirty(markDirty),
      })

      const event = handler({ type: 'world:move', direction: '동' }, actor)

      // tryMove가 점유자를 재배치했다(source에서 제거, dest에 추가).
      expect(source.occupants.has('me')).toBe(false)
      expect(dest.occupants.has('me')).toBe(true)
      // live 방 위치가 도착 방으로 갱신됐다(D-A1).
      expect(live.character.currentRoom).toBe(200)
      // world:room 상태 이벤트 — correlationId 없음. 점유자는 이름 미해석(noNames)이라 비어 있다
      // (해석 케이스는 아래 별도 it이 담당한다).
      expect(event).toEqual(ROOM_200_ARRIVAL_EVENT)
    })

    it('도착 방의 이름·설명·아이템·몬스터를 싣는다', () => {
      const dest = makeRoom(200, [makeExitTo('서', 100)], [], {
        name: '어두운 동굴',
        longDesc: '축축한 동굴이다.',
        items: [makeItem('obj-1', '녹슨 검')],
        creatures: [makeCreature('crt-1', '박쥐', { level: 2 })],
      })
      const source = makeRoom(100, [makeExitTo('동', 200)], ['me'])
      const { handler } = makeHandler([source, dest])

      const event = handler({ type: 'world:move', direction: '동' }, actor)

      expect(event).toMatchObject({
        name: '어두운 동굴',
        longDesc: '축축한 동굴이다.',
        items: [{ instanceId: 'obj-1', name: '녹슨 검' }],
        creatures: [{ instanceId: 'crt-1', name: '박쥐', level: 2 }],
      })
    })

    it('도착 방의 숨김 아이템·숨김 몬스터·비밀 출구를 걸러 낸다', () => {
      const dest = makeRoom(
        200,
        [makeExitTo('서', 100), makeExitTo('숨은문', 300, exitFlags(XSECRT))],
        [],
        {
          items: [makeItem('obj-1', '녹슨 검'), makeItem('obj-2', '숨은 열쇠', flagsHex(OHIDDN))],
          creatures: [
            makeCreature('crt-1', '박쥐', { level: 2 }),
            makeCreature('crt-2', '투명 유령', { level: 2, flags: flagsHex(MINVIS) }),
          ],
        },
      )
      const source = makeRoom(100, [makeExitTo('동', 200)], ['me'])
      const { handler } = makeHandler([source, dest])

      const event = handler({ type: 'world:move', direction: '동' }, actor)

      expect(event).toMatchObject({
        exits: ['서'],
        items: [{ instanceId: 'obj-1', name: '녹슨 검' }],
        creatures: [{ instanceId: 'crt-1', name: '박쥐', level: 2 }],
      })
    })

    it('도착 방 점유자 이름을 resolveCharacterName으로 해석하고 본인도 그대로 싣는다', () => {
      // 도착 방에 먼저 다른 사람(char-2)이 있고, 이동한 본인('me')도 tryMove가 추가한다.
      const dest = makeRoom(200, [makeExitTo('서', 100)], ['char-2'])
      const source = makeRoom(100, [makeExitTo('동', 200)], ['me'])
      const names = new Map<string, string>([
        ['me', '무한전사'],
        ['char-2', '테스토스'],
      ])
      const { handler } = makeHandler([source, dest], {
        resolveCharacterName: (id) => names.get(id),
      })

      const event = handler({ type: 'world:move', direction: '동' }, actor)

      // 본인 제외는 클라이언트 책임이므로 서버는 'me'를 그대로 싣는다(스펙 §4).
      expect(event).toMatchObject({ type: 'world:room' })
      const occupants = (event as { occupants: { characterId: string; name: string }[] }).occupants
      expect(new Set(occupants)).toEqual(
        new Set([
          { characterId: 'char-2', name: '테스토스' },
          { characterId: 'me', name: '무한전사' },
        ]),
      )
    })

    it('도착 방의 숨은 다른 점유자를 빼고 숨은 본인은 남긴다(이동자 기준, #247)', () => {
      const dest = makeRoom(200, [makeExitTo('서', 100)], ['char-2', 'char-3'])
      const source = makeRoom(100, [makeExitTo('동', 200)], ['me'])
      const hidden = new Set(['me', 'char-3'])
      const { handler } = makeHandler([source, dest], {
        resolveCharacterName: (id) => `이름:${id}`,
        resolveActorFlags: (id) => (hidden.has(id) ? HIDDEN_FLAGS : ''),
      })

      const event = handler({ type: 'world:move', direction: '동' }, actor)

      if (
        event === undefined ||
        Array.isArray(event) ||
        !('type' in event) ||
        event.type !== 'world:room'
      ) {
        throw new Error('world:room이 아니다')
      }
      expect(event.occupants.map((o) => o.characterId)).toEqual(['char-2', 'me'])
    })

    it('hook 순서: onRoomLeft는 source delete 후, onRoomEntered는 dest add 후 각 1회', () => {
      const dest = makeRoom(200, [makeExitTo('서', 100)])
      const source = makeRoom(100, [makeExitTo('동', 200)], ['me'])
      const { handler, deps } = makeHandler([source, dest])

      handler({ type: 'world:move', direction: '동' }, actor)

      expect(deps.onRoomLeft).toHaveBeenCalledTimes(1)
      expect(deps.onRoomLeft).toHaveBeenCalledWith(source, expect.anything())
      expect(deps.onRoomEntered).toHaveBeenCalledTimes(1)
      expect(deps.onRoomEntered).toHaveBeenCalledWith(dest, expect.anything())
    })
  })

  describe('거부 (막힌 방향/잠긴 문)', () => {
    it('rule_rejected 이벤트를 내고 점유자·live.currentRoom 불변, markCharacterDirty 미호출', () => {
      const dest = makeRoom(200, [])
      const source = makeRoom(100, [makeExitTo('동', 200, exitFlags(XLOCKD))], ['me'])
      const live = makeLive(100)
      const markDirty = vi.fn()
      const { handler } = makeHandler([source, dest], {
        liveRegistry: { get: vi.fn(() => live), register: vi.fn() },
        markCharacterDirty: createMarkCharacterDirty(markDirty),
      })

      const event = handler({ type: 'world:move', direction: '동' }, actor)

      expect(event).toMatchObject({
        type: 'error',
        code: 'rule_rejected',
        message: '문이 잠겨 있습니다',
      })
      expect(source.occupants.has('me')).toBe(true)
      expect(dest.occupants.size).toBe(0)
      expect(live.character.currentRoom).toBe(100)
      expect(markDirty).not.toHaveBeenCalled()
    })

    it('id가 있으면 rule_rejected 이벤트에 correlationId를 반향한다', () => {
      const source = makeRoom(100, [makeExitTo('동', 200, exitFlags(XLOCKD))], ['me'])
      const { handler } = makeHandler([source, makeRoom(200, [])])

      const event = handler({ type: 'world:move', direction: '동', id: 'm1' }, actor)

      expect(event).toMatchObject({ type: 'error', code: 'rule_rejected', correlationId: 'm1' })
    })
  })

  describe('이동 게이트 — 전투·레벨·경비 (G2)', () => {
    it('출발 방에서 싸우는 중이면 rule_rejected이고 재배치·방송·훅·영속화가 없다', () => {
      const dest = makeRoom(200, [makeExitTo('서', 100)], ['other'])
      const source = makeRoom(100, [makeExitTo('동', 200)], ['me'], {
        creatures: [makeCreature('crt-1', '오크', { enemies: ['me'] })],
      })
      const live = makeLive(100)
      const markDirty = vi.fn()
      const { handler, deps } = makeHandler([source, dest], {
        liveRegistry: { get: vi.fn(() => live), register: vi.fn() },
        markCharacterDirty: markDirty,
      })

      const event = handler({ type: 'world:move', direction: '동', id: 'm9' }, actor)

      expect(event).toEqual({
        type: 'error',
        code: 'rule_rejected',
        message: '싸우는 중에는 이동할 수 없습니다',
        correlationId: 'm9',
      })
      expect([...source.occupants]).toEqual(['me'])
      expect([...dest.occupants]).toEqual(['other'])
      expect(deps.broadcastLeave).not.toHaveBeenCalled()
      expect(deps.broadcastJoin).not.toHaveBeenCalled()
      expect(deps.onRoomLeft).not.toHaveBeenCalled()
      expect(deps.onRoomEntered).not.toHaveBeenCalled()
      expect(markDirty).not.toHaveBeenCalled()
      expect(live.character.currentRoom).toBe(100)
    })

    it('lolevel 방으로 level 미달 이동은 거부하고 now를 1회 호출한다', () => {
      // makeCharacter의 level은 7이다.
      const dest = makeRoom(200, [makeExitTo('서', 100)], [], { lolevel: 8 })
      const source = makeRoom(100, [makeExitTo('동', 200)], ['me'])
      const now = vi.fn(() => 500)
      const markDirty = vi.fn()
      const { handler, deps } = makeHandler([source, dest], { now, markCharacterDirty: markDirty })

      const event = handler({ type: 'world:move', direction: '동' }, actor)

      expect(event).toMatchObject({
        type: 'error',
        code: 'rule_rejected',
        message: '레벨 8 이상이어야 그 곳으로 갈 수 있습니다',
      })
      expect(now).toHaveBeenCalledTimes(1)
      expect(source.occupants.has('me')).toBe(true)
      expect(deps.broadcastLeave).not.toHaveBeenCalled()
      expect(markDirty).not.toHaveBeenCalled()
    })

    it('lolevel이 level과 같으면 통과한다(live.character.level을 넘긴다)', () => {
      const dest = makeRoom(200, [makeExitTo('서', 100)], [], { lolevel: 7 })
      const source = makeRoom(100, [makeExitTo('동', 200)], ['me'])
      const { handler } = makeHandler([source, dest])

      expect(handler({ type: 'world:move', direction: '동' }, actor)).toEqual(
        ROOM_200_ARRIVAL_EVENT,
      )
    })

    it('flags를 deps.now 시각으로 합성한다 — 투명 버프가 now에 활성이면 경비를 지나고, 만료면 막힌다', () => {
      const run = (nowTick: number) => {
        const dest = makeRoom(200, [makeExitTo('서', 100)])
        const source = makeRoom(100, [makeExitTo('동', 200, exitFlags(XPGUAR))], ['me'], {
          creatures: [makeCreature('crt-1', '문지기', { flags: flagsHex(MPGUAR) })],
        })
        const live: LiveCharacter = {
          character: {
            ...makeCharacter(100),
            buffs: { [String(SPELL_NO.SINVIS)]: { until: 100 } },
          },
          inventory: [],
        }
        const { handler } = makeHandler([source, dest], {
          liveRegistry: { get: vi.fn(() => live), register: vi.fn() },
          now: () => nowTick,
        })
        return handler({ type: 'world:move', direction: '동' }, actor)
      }

      expect(run(100)).toEqual(ROOM_200_ARRIVAL_EVENT)
      expect(run(101)).toMatchObject({
        type: 'error',
        code: 'rule_rejected',
        message: '문지기이(가) 당신의 길을 막습니다',
      })
    })
  })

  describe('이동 게이트 — 침묵·성별·무소지·비행 (이동자 입력 배선)', () => {
    // 출발 방 100의 '동' 출구에 bits를 세팅하고, 주어진 라이브 엔트리로 이동시킨다.
    const moveThrough = (bits: number[], live: LiveCharacter) => {
      const dest = makeRoom(200, [makeExitTo('서', 100)])
      const source = makeRoom(100, [makeExitTo('동', 200, exitFlags(...bits))], ['me'])
      const { handler } = makeHandler([source, dest], {
        liveRegistry: { get: vi.fn(() => live), register: vi.fn() },
      })
      return handler({ type: 'world:move', direction: '동' }, actor)
    }

    it('XNAKED 출구에서 인벤토리에 무게 있는 아이템이 있으면 rule_rejected다(carryState 소지 무게)', () => {
      const live: LiveCharacter = {
        character: makeCharacter(100),
        inventory: [makeObjectInstance({ name: '돌', weight: 5 })],
      }
      expect(moveThrough([XNAKED], live)).toEqual({
        type: 'error',
        code: 'rule_rejected',
        message: '뭘 가지고는 들어갈수 없습니다',
      })
      expect(live.character.currentRoom).toBe(100)
    })

    it('XNAKED 출구에서 착용 중인 아이템의 무게도 소지 무게로 세어 rule_rejected다', () => {
      const live: LiveCharacter = {
        character: makeCharacter(100),
        inventory: [makeObjectInstance({ name: '갑옷', weight: 5, equipped: true })],
      }
      expect(moveThrough([XNAKED], live)).toEqual({
        type: 'error',
        code: 'rule_rejected',
        message: '뭘 가지고는 들어갈수 없습니다',
      })
      expect(live.character.currentRoom).toBe(100)
    })

    it('XNAKED 출구라도 인벤토리가 비었으면 이동한다', () => {
      expect(moveThrough([XNAKED], makeLive(100))).toEqual(ROOM_200_ARRIVAL_EVENT)
    })

    it('XFEMAL 출구에서 gender 1(남성)이면 rule_rejected다(라이브 문서 gender)', () => {
      const live: LiveCharacter = {
        character: { ...makeCharacter(100), gender: 1 },
        inventory: [],
      }
      expect(moveThrough([XFEMAL], live)).toEqual({
        type: 'error',
        code: 'rule_rejected',
        message: '여성만 들어갈수 있습니다. 여탕인가~~',
      })
    })

    it('XFEMAL 출구에서 gender 미설정이면 남성이 아니라 이동한다', () => {
      expect(moveThrough([XFEMAL], makeLive(100))).toEqual(ROOM_200_ARRIVAL_EVENT)
    })

    it('XFLYSP 출구는 합성 flags의 PFLYSP를 읽는다 — 비상술 버프가 활성이면 지나고, 만료면 막힌다', () => {
      const run = (nowTick: number) => {
        const dest = makeRoom(200, [makeExitTo('서', 100)])
        const source = makeRoom(100, [makeExitTo('동', 200, exitFlags(XFLYSP))], ['me'])
        const live: LiveCharacter = {
          character: {
            ...makeCharacter(100),
            buffs: { [String(SPELL_NO.SFLYSP)]: { until: 100 } },
          },
          inventory: [],
        }
        const { handler } = makeHandler([source, dest], {
          liveRegistry: { get: vi.fn(() => live), register: vi.fn() },
          now: () => nowTick,
        })
        return handler({ type: 'world:move', direction: '동' }, actor)
      }

      expect(run(100)).toEqual(ROOM_200_ARRIVAL_EVENT)
      expect(run(101)).toMatchObject({
        type: 'error',
        code: 'rule_rejected',
        message: '그 쪽으로는 날아서 가야 될것 같군요',
      })
    })

    it('침묵은 합성 flags의 PSILNC를 읽는다 — statusEffects.silence가 활성이면 막히고, 만료면 이동한다', () => {
      const run = (nowTick: number) => {
        const dest = makeRoom(200, [makeExitTo('서', 100)])
        const source = makeRoom(100, [makeExitTo('동', 200)], ['me'])
        const live: LiveCharacter = {
          character: { ...makeCharacter(100), statusEffects: { silence: { until: 100 } } },
          inventory: [],
        }
        const { handler } = makeHandler([source, dest], {
          liveRegistry: { get: vi.fn(() => live), register: vi.fn() },
          now: () => nowTick,
        })
        return { result: handler({ type: 'world:move', direction: '동' }, actor), live }
      }

      const active = run(100)
      expect(active.result).toEqual({
        type: 'error',
        code: 'rule_rejected',
        message: '당신은 움직일수 없습니다',
      })
      expect(active.live.character.currentRoom).toBe(100)
      expect(run(101).result).toEqual(ROOM_200_ARRIVAL_EVENT)
    })
  })

  describe('이동 게이트 — 패거리 전용 (familyId 배선)', () => {
    // 패거리 3 소속 캐릭터가 RONFML 방(special 지정)으로 이동한다. familyId는 라이브 문서 family.id에서 온다.
    const moveIntoFamilyRoom = (special: number, family: { id: number } | null = { id: 3 }) => {
      const dest = makeRoom(200, [makeExitTo('서', 100)], [], { flags: roomFlags(RONFML), special })
      const source = makeRoom(100, [makeExitTo('동', 200)], ['me'])
      const live: LiveCharacter = {
        character: family === null ? makeCharacter(100) : { ...makeCharacter(100), family },
        inventory: [],
      }
      const { handler } = makeHandler([source, dest], {
        liveRegistry: { get: vi.fn(() => live), register: vi.fn() },
      })
      return { event: handler({ type: 'world:move', direction: '동' }, actor), live }
    }

    it('family.id와 special이 같은 RONFML 방은 통과한다', () => {
      const { event, live } = moveIntoFamilyRoom(3)
      expect(event).toMatchObject({ type: 'world:room', roomId: 200 })
      expect(live.character.currentRoom).toBe(200)
    })

    it('family.id와 special이 다르면 rule_rejected다', () => {
      const { event, live } = moveIntoFamilyRoom(4)
      expect(event).toEqual({
        type: 'error',
        code: 'rule_rejected',
        message: '그곳은 당신이 갈수 없는 곳입니다',
      })
      expect(live.character.currentRoom).toBe(100)
    })

    it('family가 없으면 familyId 0으로 읽어 special 0 방은 통과한다', () => {
      const { event, live } = moveIntoFamilyRoom(0, null)
      expect(event).toEqual(ROOM_200_ARRIVAL_EVENT)
      expect(live.character.currentRoom).toBe(200)
    })
  })

  describe('이동 은신 유지 단계 (#247 G2·D9)', () => {
    // 숨은 THIEF(8) L5 dex 17(bonus 2) → 유지 chance 23. 은신 만료 1000, now 0.
    function hiddenThief(currentRoom: number): LiveCharacter {
      const character: Character = {
        ...makeCharacter(currentRoom),
        class: 8,
        level: 5,
        stats: [16, 17, 12, 10, 14],
        hidden: { until: 1000 },
      }
      return { character, inventory: [] }
    }

    // 실 해제 헬퍼를 Map 레지스트리에 붙인다 — 해제가 엔트리를 새 객체로 교체하는 경로를 그대로 탄다.
    function setupHidden(roll: number, destOver: Partial<RoomNode> = {}, exitBits: number[] = []) {
      const dest = makeRoom(200, [makeExitTo('서', 100)], [], destOver)
      const source = makeRoom(100, [makeExitTo('동', 200, exitFlags(...exitBits))], ['me'])
      const entries = new Map<string, LiveCharacter>([['me', hiddenThief(100)]])
      const liveRegistry = {
        get: vi.fn((id: string) => entries.get(id)),
        register: vi.fn((entry: LiveCharacter) => {
          entries.set(entry.character._id, entry)
        }),
      }
      const markDirty = vi.fn()
      const markCharacterDirty = createMarkCharacterDirty(markDirty)
      const release = createStealthRelease({
        liveRegistry,
        markCharacterDirty,
        resolveRoom: () => source,
        presence: { broadcastVisibility: vi.fn() },
      })
      const { deps } = makeTryMoveDeps([source, dest])
      const tryMoveDeps: TryMoveDeps = {
        ...deps,
        stealthRng: vi.fn(() => roll),
        releaseStealth: (a) => {
          release(a.characterId)
        },
      }
      const handler = createMoveHandler({
        liveRegistry,
        tryMoveDeps,
        markCharacterDirty,
        ...makeRoomViewSources(),
        resolveCharacterName: noNames,
        resolveActorFlags: () => '',
        now: () => 0,
        fall: makeFallDeps(),
      })
      return { handler, entries, markDirty, source, dest }
    }

    it('굴림 실패(lost-roll)면 world:stealthFailed를 world:room보다 먼저 보낸다', () => {
      const { handler } = setupHidden(24)
      const events = handler({ type: 'world:move', direction: '동' }, actor)
      expect(events).toEqual([{ type: 'world:stealthFailed' }, ROOM_200_ARRIVAL_EVENT])
    })

    it('해제 뒤 재조회한 엔트리에 도착 방을 대입해 hidden === null과 currentRoom이 함께 마킹된다', () => {
      const { handler, entries, markDirty } = setupHidden(24)
      handler({ type: 'world:move', direction: '동' }, actor)

      const last = markDirty.mock.calls.at(-1)?.[2] as Character
      expect(last.hidden).toBeNull()
      expect(last.currentRoom).toBe(200)
      expect(entries.get('me')?.character).toMatchObject({ hidden: null, currentRoom: 200 })
    })

    it('자격 없는 숨은 이동자(lost-ineligible)는 알림 없이 해제되고 world:room 하나만 보낸다', () => {
      const { handler, entries, markDirty } = setupHidden(1)
      const thief = entries.get('me')
      if (thief === undefined) throw new Error('fixture')
      // FIGHTER(4)는 은신 이동 자격이 없다 — 굴림 없이 조용히 해제(원본 command2.c:467-492에 문구 없음).
      entries.set('me', { ...thief, character: { ...thief.character, class: 4 } })

      const event = handler({ type: 'world:move', direction: '동' }, actor)

      expect(event).toEqual(ROOM_200_ARRIVAL_EVENT)
      expect(entries.get('me')?.character).toMatchObject({ hidden: null, currentRoom: 200 })
      const last = markDirty.mock.calls.at(-1)?.[2] as Character
      expect(last).toMatchObject({ hidden: null, currentRoom: 200 })
    })

    it('굴림 n = chance(23)면 은신을 유지하고 world:room 하나만 보낸다(dex는 stats[dexterity])', () => {
      const { handler, entries } = setupHidden(23)
      const event = handler({ type: 'world:move', direction: '동' }, actor)
      expect(event).toEqual(ROOM_200_ARRIVAL_EVENT)
      expect(entries.get('me')?.character).toMatchObject({
        hidden: { until: 1000 },
        currentRoom: 200,
      })
    })

    it('목적지 측 거부(레벨)여도 굴림 실패면 world:stealthFailed 뒤 rule_rejected를 보내고 해제는 남는다', () => {
      const { handler, entries, source } = setupHidden(24, { lolevel: 11 })
      const events = handler({ type: 'world:move', direction: '동', id: 'c-1' }, actor)
      expect(events).toEqual([
        { type: 'world:stealthFailed' },
        {
          type: 'error',
          code: 'rule_rejected',
          message: '레벨 11 이상이어야 그 곳으로 갈 수 있습니다',
          correlationId: 'c-1',
        },
      ])
      expect(entries.get('me')?.character).toMatchObject({ hidden: null, currentRoom: 100 })
      expect(source.occupants.has('me')).toBe(true)
    })

    it('출발 측 거부(잠김)면 굴리지 않아 rule_rejected 하나만 보내고 은신이 그대로다', () => {
      const { handler, entries, markDirty } = setupHidden(24, {}, [XLOCKD])
      const events = handler({ type: 'world:move', direction: '동' }, actor)
      expect(events).toEqual({
        type: 'error',
        code: 'rule_rejected',
        message: '문이 잠겨 있습니다',
      })
      expect(markDirty).not.toHaveBeenCalled()
      expect(entries.get('me')?.character.hidden).toEqual({ until: 1000 })
    })
  })

  describe('성공 시 dirty 마킹 (A≠B, non-vacuous)', () => {
    it("markCharacterDirty를 ('characters', characterId, 전체 문서)로 1회 호출한다 — snapshot이 도착 방", () => {
      const dest = makeRoom(200, [makeExitTo('서', 100)])
      const source = makeRoom(100, [makeExitTo('동', 200)], ['me'])
      expect(source.roomId).not.toBe(dest.roomId) // A≠B 명시 — snapshot이 A가 아닌 B임을 증명하려면 필수
      const markDirty = vi.fn()
      const { handler } = makeHandler([source, dest], {
        // 실 헬퍼를 끼워 원시 seam에 도달한 스냅샷을 그대로 관찰한다(부분 스냅샷이면 여기서 드러난다).
        markCharacterDirty: createMarkCharacterDirty(markDirty),
      })

      handler({ type: 'world:move', direction: '동' }, actor)

      expect(markDirty).toHaveBeenCalledTimes(1)
      // collection·id 인자(핸들러가 actor.characterId를 넘긴다). 스냅샷은 아래에서 별도로 본다.
      expect(markDirty.mock.calls[0]?.slice(0, 2)).toEqual(['characters', 'me'])
      // 스냅샷은 mark 시점의 distinct 복사본이므로, currentRoom=B는 in-place 갱신이 마킹보다
      // 선행했음을 증명한다(순서가 뒤집혔다면 출발 방 A가 실린다).
      const snapshot = markDirty.mock.calls[0]?.[2] as Character
      expect(snapshot.currentRoom).toBe(200)
      // 부분 스냅샷이 아니라 전체 문서다 — 다른 필드가 함께 실린다(LWW write-loss 봉쇄 계약).
      expect(snapshot).toMatchObject({ _id: 'me', level: 7, gold: 100, currentRoom: 200 })
    })
  })

  describe('미등록 actor 격리', () => {
    it('liveRegistry.get이 undefined면 error{internal}, 이동·markCharacterDirty·tryMove 없음', () => {
      const source = makeRoom(100, [makeExitTo('동', 200)], ['me'])
      const markDirty = vi.fn()
      const { handler, deps } = makeHandler([source, makeRoom(200, [])], {
        liveRegistry: { get: vi.fn(() => undefined), register: vi.fn() },
        markCharacterDirty: createMarkCharacterDirty(markDirty),
      })

      const event = handler({ type: 'world:move', direction: '동' }, actor)

      expect(event).toMatchObject({ type: 'error', code: 'internal' })
      expect(source.occupants.has('me')).toBe(true)
      expect(markDirty).not.toHaveBeenCalled()
      // resolveRoom 미호출 = real tryMove 미실행(tryMove 첫 동작이 resolveRoom(currentRoomId)).
      expect(deps.resolveRoom).not.toHaveBeenCalled()
    })

    it('미등록 actor + id면 internal 이벤트에 correlationId를 반향한다', () => {
      const { handler } = makeHandler([], {
        liveRegistry: { get: vi.fn(() => undefined), register: vi.fn() },
      })

      const event = handler({ type: 'world:move', direction: '동', id: 'm2' }, actor)

      expect(event).toMatchObject({ type: 'error', code: 'internal', correlationId: 'm2' })
    })
  })

  describe('D2 신원 — currentRoom 출처는 registry', () => {
    it('핸들러는 currentRoom을 registry 엔트리에서 읽는다(actor에는 방 필드가 없다)', () => {
      // registry가 방 777을 준다. actor에는 어떤 방 정보도 없다. tryMove가 777을 source로 해석함을
      // resolveRoom 호출 인자로 확인한다 — 방 위치가 오직 registry에서 왔음을 증명한다.
      const dest = makeRoom(888, [makeExitTo('북', 777)])
      const source = makeRoom(777, [makeExitTo('동', 888)], ['me'])
      const { handler, deps } = makeHandler([source, dest], {
        liveRegistry: { get: vi.fn(() => makeLive(777)), register: vi.fn() },
      })

      handler({ type: 'world:move', direction: '동' }, actor)

      expect(deps.resolveRoom).toHaveBeenCalledWith(777)
    })

    it('defensive narrow: world:move가 아닌 명령은 undefined를 반환한다', () => {
      const { handler } = makeHandler([])
      expect(handler({ type: 'debug:echo', text: '핑' }, actor)).toBeUndefined()
    })
  })
})

// ── 도착 방 함정 번호에 따른 경계 해제 (D8) ─────────────────────────────────────

describe('createMoveHandler — 도착 방 경계 해제(D8)', () => {
  const PREPARING = { active: true, readyAt: 15 } as const

  // Map 레지스트리 — register가 엔트리를 교체하는 경로를 그대로 탄다. get·register는 spy다.
  function setupPrepare(options: {
    readonly dest?: Partial<RoomNode>
    readonly trapPrepare?: Character['trapPrepare']
  }) {
    const dest = makeRoom(200, [makeExitTo('서', 100)], [], options.dest)
    const source = makeRoom(100, [makeExitTo('동', 200)], ['me'])
    const base = makeLive(100)
    const start: LiveCharacter =
      options.trapPrepare === undefined
        ? base
        : { ...base, character: { ...base.character, trapPrepare: options.trapPrepare } }
    const entries = new Map<string, LiveCharacter>([['me', start]])
    const liveRegistry = {
      get: vi.fn((id: string) => entries.get(id)),
      register: vi.fn((entry: LiveCharacter) => {
        entries.set(entry.character._id, entry)
      }),
    }
    const markDirty = vi.fn()
    const markCharacterDirty = vi.fn(createMarkCharacterDirty(markDirty))
    const { handler } = makeHandler([source, dest], { liveRegistry, markCharacterDirty })
    const doc = (): Character => {
      const entry = entries.get('me')
      if (entry === undefined) throw new Error('라이브 엔트리 없음')
      return entry.character
    }
    const snapshot = () => markDirty.mock.calls.at(-1)?.[2] as Character | undefined
    return { handler, liveRegistry, markCharacterDirty, doc, snapshot }
  }

  it('경계 중 trap 0 방에 도착하면 active만 꺼지고 readyAt은 그대로다(라이브·스냅샷 모두)', () => {
    const h = setupPrepare({ dest: { trap: 0 }, trapPrepare: PREPARING })

    expect(h.handler({ type: 'world:move', direction: '동' }, actor)).toEqual(
      ROOM_200_ARRIVAL_EVENT,
    )

    expect(h.doc()).toMatchObject({ currentRoom: 200, trapPrepare: { active: false, readyAt: 15 } })
    expect(h.liveRegistry.register).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty.mock.calls[0]?.[1]).toBe(h.doc())
    expect(h.snapshot()).toMatchObject({
      currentRoom: 200,
      trapPrepare: { active: false, readyAt: 15 },
    })
  })

  it('trap 1~7 방(예: 7)과 trap 필드 없는 리터럴 방도 해제한다', () => {
    const seven = setupPrepare({ dest: { trap: 7 }, trapPrepare: PREPARING })
    seven.handler({ type: 'world:move', direction: '동' }, actor)
    expect(seven.doc().trapPrepare).toEqual({ active: false, readyAt: 15 })

    const literal = setupPrepare({ trapPrepare: PREPARING })
    literal.handler({ type: 'world:move', direction: '동' }, actor)
    expect(literal.doc().trapPrepare).toEqual({ active: false, readyAt: 15 })
  })

  it('trap 49(정의 없는 값) 방에 도착하면 경계를 유지하고 register 없이 1회 마킹한다', () => {
    const h = setupPrepare({ dest: { trap: 49 }, trapPrepare: PREPARING })

    h.handler({ type: 'world:move', direction: '동' }, actor)

    expect(h.doc()).toMatchObject({ currentRoom: 200, trapPrepare: PREPARING })
    expect(h.liveRegistry.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.snapshot()?.trapPrepare).toEqual(PREPARING)
  })

  it('경계 없는 캐릭터는 trap 0 방에 도착해도 register를 부르지 않고 1회 마킹한다', () => {
    const off = setupPrepare({ dest: { trap: 0 } })
    off.handler({ type: 'world:move', direction: '동' }, actor)
    expect(off.liveRegistry.register).not.toHaveBeenCalled()
    expect(off.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(off.doc().trapPrepare).toBeUndefined()

    const inactive = setupPrepare({
      dest: { trap: 0 },
      trapPrepare: { active: false, readyAt: 15 },
    })
    inactive.handler({ type: 'world:move', direction: '동' }, actor)
    expect(inactive.liveRegistry.register).not.toHaveBeenCalled()
    expect(inactive.markCharacterDirty).toHaveBeenCalledTimes(1)
  })

  it('거부(목적지 레벨)면 경계를 유지하고 register·마킹이 없다', () => {
    const h = setupPrepare({ dest: { trap: 0, lolevel: 50 }, trapPrepare: PREPARING })

    const event = h.handler({ type: 'world:move', direction: '동', id: 'p1' }, actor)

    expect(event).toMatchObject({ type: 'error', code: 'rule_rejected', correlationId: 'p1' })
    expect(h.doc()).toMatchObject({ currentRoom: 100, trapPrepare: PREPARING })
    expect(h.liveRegistry.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })
})

// ── 조건부 등록 (router 확장) ────────────────────────────────────────────────

describe('createCommandRegistry — world:move 조건부 등록', () => {
  const testChannelPort: ChannelPort = { deliver: () => {} }
  const testPermission: PermissionPort = { check: () => true }

  it('moveDeps 없이 만들면 world:move는 미등록 → unknown_type', () => {
    const registry = createCommandRegistry(testChannelPort)
    const result = dispatch(
      registry,
      { type: 'world:move', direction: '동' },
      actor,
      testPermission,
    )
    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })

  it('moveDeps를 주면 world:move가 move 핸들러로 디스패치된다', () => {
    const dest = makeRoom(200, [makeExitTo('서', 100)])
    const source = makeRoom(100, [makeExitTo('동', 200)], ['me'])
    const { deps } = makeTryMoveDeps([source, dest])
    const registry = createCommandRegistry(testChannelPort, {
      move: {
        liveRegistry: { get: vi.fn(() => makeLive(100)), register: vi.fn() },
        tryMoveDeps: deps,
        markCharacterDirty: vi.fn(),
        ...makeRoomViewSources(),
        resolveCharacterName: noNames,
        resolveActorFlags: () => '',
        now: () => 0,
        fall: makeFallDeps(),
      },
    })

    const result = dispatch(
      registry,
      { type: 'world:move', direction: '동' },
      actor,
      testPermission,
    )

    expect(result.outcome).toBe('handled')
    expect(result.events[0]).toEqual(ROOM_200_ARRIVAL_EVENT)
  })
})
