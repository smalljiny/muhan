import { vi } from 'vitest'
import {
  serverEventSchema,
  SPELL_NO,
  type Character,
  type ClientCommand,
  type GroupNotice,
  type ServerEvent,
} from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { createFollowRegistry } from '../../group/followRegistry.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { makeCreature, makeRoom } from '../../world/roomFixtures.testutil.js'
import {
  createRoomPlayerResolver,
  type RoomPlayerResolver,
} from '../../world/roomTargetResolvers.js'
import type { GroupHandlerDeps } from '../groupDeps.js'
import { createConnectionContext, type ConnectionContext } from '../connection.js'
import { createRoomBroadcast } from '../roomBroadcast.js'
import type { CommandHandler } from '../commandHandler.js'
import { normalizeHandlerEvents } from '../router.js'
import { ruleRejected } from '../socialChatDeps.testutil.js'

/**
 * 추종 핸들러 테스트 공용 픽스처 — 진짜 라이브·추종 레지스트리와 방 플레이어 리졸버·방 송신기를 쓰고, 한 사람에게
 * 가는 송신을 `sent`에 순서대로 남긴다. 은신 해제와 대상 해석은 `steps`에 순서를 남긴다.
 */

export const NOW = 100
export const SELF = 'self'
export const HERE = 1
export const AWAY = 2

/** 본인이 대장이고 목록은 최근 순으로 b, a다. */
export const LEADING = [
  ['a', SELF],
  ['b', SELF],
] as const
/** 대장은 a이고 목록은 최근 순으로 b, 본인이다. */
export const FOLLOWING = [
  [SELF, 'a'],
  ['b', 'a'],
] as const

/** 인증하고 캐릭터에 묶인 연결. */
export const connectionOf = (id: string): ConnectionContext => ({
  ...createConnectionContext(),
  account: { accountId: `acct-${id}` },
  boundCharacterId: id,
})

/** `AWAY` 방에 도착한 화면. */
export const arrivedEvent = (name: string): ServerEvent => ({
  type: 'world:room',
  roomId: AWAY,
  name,
  longDesc: '',
  exits: [],
  exitPlaces: [],
  occupants: [],
  items: [],
  creatures: [],
  trainingClass: null,
  services: [],
})

/** 투명(PINVIS)·투명 감지(PDINVI) 버프가 켜진 캐릭터 조각. */
export const INVISIBLE = { buffs: { [String(SPELL_NO.SINVIS)]: { until: NOW + 100 } } }
export const DETECTS = { buffs: { [String(SPELL_NO.SDINVI)]: { until: NOW + 100 } } }

export interface Person extends Partial<Character> {
  readonly _id: string
  readonly name: string
}

export interface Sent {
  readonly to: string
  readonly event: ServerEvent
}

export interface FollowSetupOptions {
  /** 행위자 덮어쓰기. `null`이면 라이브에 등록하지 않는다. */
  readonly self?: Partial<Character> | null
  readonly others?: readonly Person[]
  /** 먼저 맺어 둘 관계 `[따르는 사람, 대장]`, 순서대로. */
  readonly follows?: ReadonlyArray<readonly [string, string]>
  readonly overrides?: Partial<GroupHandlerDeps>
  /** 이 사람에게 보내면 던진다. */
  readonly throwsFor?: string
}

export function setupFollow(options: FollowSetupOptions = {}) {
  const liveRegistry = createLiveCharacterRegistry()
  const people: Person[] = [...(options.others ?? [])]
  if (options.self !== null) people.push({ name: '무한도사', ...options.self, _id: SELF })
  for (const person of people) {
    const character = makeCharacter({ currentRoom: HERE, ...person })
    liveRegistry.register({ character, inventory: [] })
  }
  const idsIn = (roomId: number) =>
    people.filter((p) => (p.currentRoom ?? HERE) === roomId).map((p) => p._id)
  const rooms = new Map(
    [HERE, AWAY].map((roomId) => [
      roomId,
      makeRoom({
        roomId,
        occupants: new Set(idsIn(roomId)),
        creatures: [makeCreature('mon-1', '허준')],
      }),
    ]),
  )

  const followRegistry = createFollowRegistry()
  for (const [follower, leader] of options.follows ?? []) followRegistry.follow(follower, leader)

  const sent: Sent[] = []
  const steps: string[] = []
  const logError = vi.fn<GroupHandlerDeps['logger']['error']>()
  const sendToCharacter = vi.fn((to: string, event: ServerEvent) => {
    if (to === options.throwsFor) throw new Error('send boom')
    sent.push({ to, event })
  })
  const sendToRoom = vi.fn(createRoomBroadcast({ sendToCharacter, logger: { error: logError } }))
  const releaseStealth = vi.fn<GroupHandlerDeps['releaseStealth']>((id) => {
    steps.push(`release:${id}`)
    return liveRegistry.get(id)
  })
  const nameOf = (id: string) => liveRegistry.get(id)?.character.name
  const flagsOf = (id: string) => {
    const live = liveRegistry.get(id)
    return live === undefined ? '' : composeCharacterFlags(live.character, NOW)
  }
  const resolvePlayer = createRoomPlayerResolver(nameOf, flagsOf)
  const now = vi.fn(() => NOW)
  const deps: GroupHandlerDeps = {
    liveRegistry,
    resolveRoom: (id) => rooms.get(liveRegistry.get(id)?.character.currentRoom ?? -1),
    resolveRoomPlayer: vi.fn<RoomPlayerResolver>((...args) => {
      steps.push('resolve')
      return resolvePlayer(...args)
    }),
    resolveActorFlags: flagsOf,
    resolveCharacterName: nameOf,
    sendToRoom,
    sendToCharacter,
    releaseStealth,
    now,
    logger: { error: logError },
    followRegistry,
    combatRegistry: createCombatRegistry(),
    resolveConnection: () => undefined,
    ...options.overrides,
  }

  /** 핸들러를 한 번 실행한다. 응답과 송신이 모두 와이어 스키마에 맞는지도 확인한다. */
  const fire = (create: (deps: GroupHandlerDeps) => CommandHandler, command: ClientCommand) => {
    const actor = { accountId: 'acct-1', characterId: SELF }
    const events = normalizeHandlerEvents(create(deps)(command, actor))
    for (const event of [...events, ...sent.map((s) => s.event)]) serverEventSchema.parse(event)
    return events
  }
  return {
    deps,
    followRegistry,
    sent,
    steps,
    logError,
    sendToRoom,
    releaseStealth,
    now,
    fire,
  }
}

export const noticeTo = (to: string, notice: GroupNotice): Sent => ({
  to,
  event: { type: 'group:notice', notice },
})

/** `id: 'g1'`로 보낸 명령의 거부 한 건. */
export const rejected = (message: string) => ruleRejected(message, 'g1')
