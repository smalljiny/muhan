import { vi, type Mock } from 'vitest'
import type { Character, ClientCommand, ItemInstance, RoomNode, ServerEvent } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { makeRoom, makeRoomViewSources } from '../../world/roomFixtures.testutil.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { THIEF } from '../../combat/constants.js'
import { createHideCooldowns, type HideCooldowns } from '../hideCooldowns.js'
import type { SendToRoom } from '../roomBroadcast.js'
import { normalizeHandlerEvents } from '../router.js'
import { createHideItemHandler, type HideItemHandlerDeps } from './hideItem.js'

/** 물건 숨기기 핸들러 단위 테스트 하네스(test-only). 굴림·시계·관찰자 flags를 주입한다. */

export const NOW = 1000
export const ACTOR = 'char-1'
export const OBSERVER = 'char-2'
export const ACTOR_NAME = '테스토스'
export const ROOM_ID = 5
/** dex 17 → bonus 2. THIEF L5 B2 물건 숨기기 확률 = min(90, 10 + 5*2 + 5*2) = 30. */
const DEX_B2 = 17
export const THIEF_CHANCE = 30

export function thief(over: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: ACTOR,
    name: ACTOR_NAME,
    class: THIEF,
    level: 5,
    stats: [10, DEX_B2, 10, 10, 10],
    currentRoom: ROOM_ID,
    ...over,
  })
}

export interface HideItemHarnessOptions {
  readonly character?: Character
  readonly registered?: boolean
  readonly items?: ItemInstance[]
  /** 방 필드 덮어쓰기. `null`이면 방이 해석되지 않는다. */
  readonly room?: Partial<RoomNode> | null
  readonly rolls?: readonly number[]
  readonly name?: string | undefined
  /** 캐릭터 id별 합성 flags(관찰자 투명 감지 판정). 미지정이면 빈 hex다. */
  readonly flags?: Readonly<Record<string, string>>
}

/** 굴림이 불린 순간의 대기·방 물건 표시·전송 수 — 순서 단언용. */
interface RollSnapshot {
  readonly wait: number
  readonly flags: readonly string[]
  readonly sent: number
}

export interface HideItemHarness {
  readonly deps: HideItemHandlerDeps
  readonly live: LiveCharacter
  readonly room: RoomNode | undefined
  readonly cooldowns: HideCooldowns
  readonly rollSnapshots: readonly RollSnapshot[]
  readonly sendToRoom: Mock<SendToRoom>
  readonly stealthRng: Mock<() => number>
  readonly error: Mock<() => void>
  setNow(tick: number): void
  run(command: ClientCommand): readonly ServerEvent[]
  /** 그 수신자가 받은 이벤트(전송 순서). 수신자별 빌더도 푼다. */
  receivedBy(characterId: string): ServerEvent[]
}

export function makeHideItemHarness(opts: HideItemHarnessOptions = {}): HideItemHarness {
  const live: LiveCharacter = { character: opts.character ?? thief(), inventory: [] }
  const get = vi.fn((id: string) => (opts.registered !== false && id === ACTOR ? live : undefined))
  const room =
    opts.room === null
      ? undefined
      : makeRoom({
          roomId: ROOM_ID,
          occupants: new Set([ACTOR, OBSERVER]),
          items: opts.items ?? [],
          ...opts.room,
        })
  const rolls = [...(opts.rolls ?? [])]
  const cooldowns = createHideCooldowns()
  const rollSnapshots: RollSnapshot[] = []
  const sendToRoom = vi.fn<SendToRoom>()
  const stealthRng = vi.fn(() => {
    rollSnapshots.push({
      wait: cooldowns.remaining(ACTOR, NOW),
      flags: (room?.items ?? []).map((item) => item.flags),
      sent: sendToRoom.mock.calls.length,
    })
    const n = rolls.shift()
    if (n === undefined) throw new Error('굴림 스크립트 소진')
    return n
  })
  let clock = NOW
  const error = vi.fn<() => void>()
  const flags = opts.flags ?? {}
  const deps: HideItemHandlerDeps = {
    ...makeRoomViewSources({
      resolveCharacterName: (id) => (id === ACTOR ? ('name' in opts ? opts.name : ACTOR_NAME) : id),
      resolveActorFlags: (id) => flags[id] ?? '',
    }),
    liveRegistry: { get },
    resolveRoom: () => room,
    now: () => clock,
    stealthRng,
    cooldowns,
    sendToRoom,
    logger: { error },
  }
  const handler = createHideItemHandler(deps)
  return {
    deps,
    live,
    room,
    cooldowns,
    rollSnapshots,
    sendToRoom,
    stealthRng,
    error,
    setNow: (t: number) => {
      clock = t
    },
    run: (command: ClientCommand): readonly ServerEvent[] =>
      normalizeHandlerEvents(handler(command, { accountId: 'a-1', characterId: ACTOR })),
    receivedBy: (id: string): ServerEvent[] =>
      sendToRoom.mock.calls.flatMap(([, event, exclude]) => {
        if (exclude?.has(id)) return []
        const sent = typeof event === 'function' ? event(id) : event
        return sent === undefined ? [] : [sent]
      }),
  }
}

/** 이름 지목 명령. */
export function hideItem(target: string, ordinal?: number, id?: string): ClientCommand {
  return {
    type: 'world:hideItem',
    target,
    ...(ordinal === undefined ? {} : { ordinal }),
    ...(id === undefined ? {} : { id }),
  }
}
