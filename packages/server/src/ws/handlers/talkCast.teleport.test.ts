import { SPELL_NO, type Character, type CreatureInstance, type RoomNode } from 'shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ASSASSIN } from '../../combat/constants.js'
import { maxRollRng } from '../../combat/dice.testutil.js'
import {
  grantBlind,
  grantFear,
  grantSilence,
  INDEFINITE_UNTIL,
  isFearActive,
} from '../../combat/statusEffects.js'
import { isCursed } from '../../items/flags.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { talkFileKey } from '../../talk/talkCorpus.js'
import { MDINVI, MTALKS, OCURSE } from '../../world/hexFlags.js'
import { flagsHex, makeRoom } from '../../world/roomFixtures.testutil.js'
import { NOW, receivedBy } from './attack.testutil.js'
import { createTalkHandler } from './talk.js'
import {
  DESTINATION_ID,
  monster,
  MONSTER_NAME,
  NO_OUTPUT,
  OBSERVER_ID,
  player,
  PLAYER_ID,
  setupTalkCast,
} from './talkCast.testutil.js'

/** 대화 주문 실행기 — 축지법과 저주해소(command8.c:928-968, magic4.c:262-386, magic6.c:216-308, D5·D7·D14). */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

afterEach(() => {
  vi.clearAllMocks()
})

const TELEPORT = '축지법'
const UNCURSE = '저주해소'
const MANA = 20
const SOURCE_ID = 1
/** 보마진이 걸린 상태. */
const RESISTING = { buffs: { [String(SPELL_NO.SRMAGI)]: { until: NOW + 100 } } }

const teleportAction = (resisted: boolean): object => ({
  kind: 'cast',
  spellName: TELEPORT,
  result: { kind: 'support', effect: { kind: 'teleport', resisted } },
})
const SEEN_TELEPORT = { kind: 'cast', spellName: TELEPORT, result: { kind: 'support' } }

interface TeleportOptions {
  readonly creature?: Partial<CreatureInstance>
  readonly character?: Partial<Character>
  readonly rooms?: readonly RoomNode[]
}

type Scene = ReturnType<typeof setupTalkCast>

function setupTeleport({ creature, character, rooms }: TeleportOptions = {}): Scene {
  return setupTalkCast({
    creature: monster([TELEPORT], creature),
    character: player(character),
    ...(rooms === undefined ? {} : { rooms }),
  })
}

const occupantsOf = (h: Scene): string[][] =>
  [h.room, ...h.rooms].map(({ occupants }) => [...occupants])

/** 아무도 움직이지 않았다 — 점유·위치·저장 표시·이동 방송. */
function expectNotMoved(h: Scene): void {
  expect(occupantsOf(h)).toEqual([[PLAYER_ID, OBSERVER_ID], ...h.rooms.map(() => [])])
  expect(h.characterOf().currentRoom).toBe(SOURCE_ID)
  expect(h.spellWorld.relocate.broadcastLeave).not.toHaveBeenCalled()
  expect(h.markCharacterDirty).not.toHaveBeenCalled()
}

/** 시전하고 미룬 이동을 돌려준다. */
function castDeferred(h: Scene): () => void {
  const { afterResponse } = h.cast(TELEPORT)
  if (afterResponse === undefined) throw new Error('미룬 이동이 없다')
  return afterResponse
}

describe('executeTalkCast — 축지법', () => {
  it('성공이면 본인·관찰자 행동과 미룬 이동을 돌려주고, 부르기 전에는 옮기지 않는다', () => {
    const h = setupTeleport()
    const outcome = h.cast(TELEPORT)

    expect(outcome).toEqual({
      actor: teleportAction(false),
      seen: SEEN_TELEPORT,
      trailing: [],
      afterResponse: expect.any(Function) as unknown,
    })
    expect(h.creature.mpcur).toBe(100 - MANA)
    expectNotMoved(h)
    expect(h.sendToCharacter).not.toHaveBeenCalled()
  })

  it('미룬 이동을 부르면 위치만 바꾸고 도착 방 화면을 본인에게 보낸다', () => {
    const h = setupTeleport()
    const before = h.liveOf()
    castDeferred(h)()

    expect(occupantsOf(h)).toEqual([[OBSERVER_ID], [PLAYER_ID]])
    expect(h.liveOf()).toEqual({
      ...before,
      character: { ...before.character, currentRoom: DESTINATION_ID },
    })
    expect(h.markCharacterDirty).toHaveBeenCalledExactlyOnceWith(PLAYER_ID, h.characterOf())
    expect(receivedBy(h.sendToCharacter, PLAYER_ID)).toEqual([
      expect.objectContaining({ type: 'world:room', roomId: DESTINATION_ID, name: '도착방' }),
    ])
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('목적지는 플레이어가 아니라 몬스터 레벨로 거른다 // magic4.c:364-370', () => {
    const rooms = [
      makeRoom({ roomId: 600, lolevel: 26 }),
      makeRoom({ roomId: 601, hilevel: 24 }),
      makeRoom({ roomId: 602, lolevel: 25, hilevel: 25 }),
    ]
    const h = setupTeleport({ character: { level: 60 }, rooms })
    castDeferred(h)()
    expect(h.characterOf().currentRoom).toBe(602)
  })

  it('저항이면 본인 행동만 싣고 도력을 쓴다. 사과도 이동도 없다 // magic4.c:341-347', () => {
    const h = setupTeleport({ creature: { level: 5 }, character: { ...RESISTING, level: 1 } })

    expect(h.cast(TELEPORT)).toEqual({ actor: teleportAction(true), trailing: [] })
    expect(h.creature.mpcur).toBe(100 - MANA)
    expectNotMoved(h)
    expect(h.sendToCharacter).not.toHaveBeenCalled()
  })

  // 플레이어 레벨 1은 단계 1이다. 몬스터 단계가 6(레벨 21)이 되어야 차이 5로 저항을 넘는다.
  it.each([
    [20, true],
    [21, false],
  ])('저항은 몬스터 레벨로 판정한다 — 레벨 %i이면 저항 %s', (level, resisted) => {
    const h = setupTeleport({ creature: { level }, character: { ...RESISTING, level: 1 } })
    expect(h.cast(TELEPORT).actor).toEqual(teleportAction(resisted))
  })

  it('갈 수 있는 방이 없으면 도력을 쓰지 않고 내부 오류만 낸다. 사과하지 않는다 // D3', () => {
    const h = setupTeleport({ rooms: [makeRoom({ roomId: 600, lolevel: 26 })] })

    expect(h.cast(TELEPORT)).toEqual({
      trailing: [{ type: 'error', code: 'internal', message: '이동할 방을 찾을 수 없습니다' }],
    })
    expect(h.creature.mpcur).toBe(100)
    expect(h.rng).not.toHaveBeenCalled()
    expectNotMoved(h)
  })

  it('spell_fail에 실패하면 도력만 쓰고 출력도 사과도 없다', () => {
    const creature = monster([TELEPORT], { class: ASSASSIN })
    const h = setupTalkCast({ creature, rng: maxRollRng })
    expect(h.cast(TELEPORT)).toEqual(NO_OUTPUT)
    expect(creature.mpcur).toBe(100 - MANA)
    expectNotMoved(h)
  })
})

describe('executeTalkCast — 미룬 이동의 방어', () => {
  it('그 사이 접속이 끝났으면 점유를 만들지 않고 로그만 남긴다', () => {
    const h = setupTeleport()
    const move = castDeferred(h)
    h.liveRegistry.remove(PLAYER_ID)
    h.room.occupants.delete(PLAYER_ID)

    move()

    expect(occupantsOf(h)).toEqual([[OBSERVER_ID], []])
    expect(h.liveRegistry.get(PLAYER_ID)).toBeUndefined()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })

  it('그 사이 다른 방으로 갔으면 그대로 두고 로그만 남긴다', () => {
    const h = setupTeleport()
    const move = castDeferred(h)
    h.room.occupants.delete(PLAYER_ID)
    h.liveRegistry.register({
      ...h.liveOf(),
      character: { ...h.characterOf(), currentRoom: 900 },
    })

    move()

    expect(occupantsOf(h)).toEqual([[OBSERVER_ID], []])
    expect(h.characterOf().currentRoom).toBe(900)
    expect(h.sendToCharacter).not.toHaveBeenCalled()
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })

  it('도착 방 화면 송신이 던져도 이동은 남고 예외가 새지 않는다', () => {
    const h = setupTeleport()
    const move = castDeferred(h)
    h.sendToCharacter.mockImplementation(() => {
      throw new Error('소켓 끊김')
    })

    expect(move).not.toThrow()
    expect(h.characterOf().currentRoom).toBe(DESTINATION_ID)
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })

  it('이동 방송이 던져도 예외가 새지 않는다', () => {
    const h = setupTeleport()
    h.spellWorld.relocate.broadcastLeave.mockImplementation(() => {
      throw new Error('방송 실패')
    })

    expect(castDeferred(h)).not.toThrow()
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })
})

describe('executeTalkCast — 저주해소', () => {
  const cursed = makeObjectInstance({ _id: 'ring', equipped: true, flags: flagsHex(OCURSE) })

  function setupUncurse(character: Character): Scene {
    const h = setupTalkCast({ creature: monster([UNCURSE]), character })
    h.liveRegistry.register({ ...h.liveOf(), inventory: [cursed] })
    return h
  }

  const feared = grantFear(player(), INDEFINITE_UNTIL)

  it.each([
    ['공포만 걸린', feared],
    ['침묵까지 걸린', grantSilence(feared, INDEFINITE_UNTIL)],
    ['실명까지 걸린', grantBlind(feared, INDEFINITE_UNTIL)],
  ])('%s 플레이어의 착용품 저주와 공포를 푼다 // magic6.c:259-262', (_name, character) => {
    const h = setupUncurse(character)

    expect(h.cast(UNCURSE)).toEqual({
      actor: {
        kind: 'cast',
        spellName: UNCURSE,
        result: { kind: 'support', effect: { kind: 'uncurse' } },
      },
      seen: { kind: 'cast', spellName: UNCURSE, result: { kind: 'support' } },
      trailing: [],
    })
    const [ring] = h.liveOf().inventory
    expect(ring && isCursed(ring.flags)).toBe(false)
    expect(isFearActive(h.characterOf(), NOW)).toBe(false)
    expect(h.spellWorld.markObjectDirty).toHaveBeenCalledExactlyOnceWith(ring)
    expect(h.sentTypes()).toEqual(['character:stats'])
    expect(h.creature.mpcur).toBe(82)
  })
})

describe('executeTalkCast — 두 주문의 적대 거부 // command8.c:956-959', () => {
  it.each([TELEPORT, UNCURSE])('%s: 적이면 거부하고 도력을 쓰지 않는다', (spell) => {
    const h = setupTalkCast({ creature: monster([spell], { enemies: [PLAYER_ID] }) })
    expect(h.cast(spell)).toEqual({ actor: { kind: 'castRefused' }, trailing: [] })
    expect(h.creature.mpcur).toBe(100)
    expectNotMoved(h)
  })
})

describe('createTalkHandler — 축지법의 순서(D14)', () => {
  /** 송신과 점유 이동을 일어난 순서대로 적는다. */
  function setupHandler(options: TeleportOptions = {}) {
    const h = setupTeleport({
      ...options,
      creature: { flags: flagsHex(MDINVI, MTALKS), ...options.creature },
    })
    const timeline: string[] = []
    h.sendToCharacter.mockImplementation((id, { type }) => {
      timeline.push(`${type}→${id}`)
    })
    const { relocate } = h.spellWorld
    relocate.broadcastLeave.mockImplementation(({ roomId }) => {
      timeline.push(`leave:${String(roomId)}`)
    })
    relocate.broadcastJoin.mockImplementation(({ roomId }) => {
      timeline.push(`join:${String(roomId)}`)
    })
    const action = { kind: 'cast' as const, spell: TELEPORT }
    const handler = createTalkHandler({
      ...h.deps,
      liveRegistry: h.liveRegistry,
      resolveRoom: () => h.room,
      now: () => NOW,
      releaseStealth: h.releaseStealth,
      markObjectDirty: vi.fn(),
      markCharacterDirtyRelocating: vi.fn(),
      newObjectId: () => '650000000000000000000001',
      objectTemplates: new Map(),
      corpus: new Map([[talkFileKey(h.creature), [{ key: '이동', response: '가거라', action }]]]),
    })
    const ask = () =>
      handler(
        { type: 'talk:ask', target: MONSTER_NAME, keyword: '이동' },
        { accountId: 'acc-1', characterId: PLAYER_ID },
      )
    return { ...h, ask, timeline }
  }

  it('관찰자 통지 → 본인 응답 → 이동 → 도착 방 화면 순이다', () => {
    const h = setupHandler()

    expect(h.ask()).toBeUndefined()
    expect(h.timeline).toEqual([
      `talk:observed→${OBSERVER_ID}`,
      `talk:replied→${PLAYER_ID}`,
      `leave:${String(SOURCE_ID)}`,
      `join:${String(DESTINATION_ID)}`,
      `world:room→${PLAYER_ID}`,
    ])
  })

  it('저항이면 관찰자는 응답만 보고 주문을 보지 못한다', () => {
    const h = setupHandler({ creature: { level: 5 }, character: { ...RESISTING, level: 1 } })
    const reply = { kind: 'said', text: '가거라' }

    expect(h.ask()).toEqual([
      { type: 'talk:replied', creatureName: MONSTER_NAME, reply, action: teleportAction(true) },
    ])
    const [seen] = receivedBy(h.sendToCharacter, OBSERVER_ID)
    expect(seen).toMatchObject({ type: 'talk:observed', reply })
    expect(seen).not.toHaveProperty('action')
    expectNotMoved(h)
  })
})
