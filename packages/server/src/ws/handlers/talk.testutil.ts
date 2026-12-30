import { expect, vi } from 'vitest'
import {
  serverEventSchema,
  type ClientCommand,
  type CreatureInstance,
  type ObjectInstance,
  type ServerEvent,
  type TalkAction,
  type TalkEntry,
} from 'shared'
import { makeObjectTemplate, makeTemplateIndex } from '../../items/objectFixtures.testutil.js'
import { ORENCH } from '../../items/flags.js'
import type { ObjectTemplateIndex } from '../../items/objectTemplate.js'
import type { TalkEntriesByFile } from '../../talk/talkCorpus.js'
import { MTALKS } from '../../world/hexFlags.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { flagsHex, makeCreature } from '../../world/roomFixtures.testutil.js'
import type { SendToRoom } from '../roomBroadcast.js'
import { normalizeHandlerEvents } from '../router.js'
import type { TalkHandlerDeps } from '../talkDeps.js'
import {
  ACTOR,
  ACTOR_ID,
  receivedBy,
  setupItemHandler,
  type ItemHandlerSetupOptions,
} from './itemHandler.testutil.js'
import { makeSpellWorld } from './spellWorld.testutil.js'
import { createTalkHandler } from './talk.js'

/**
 * 대화 핸들러 테스트 공용 픽스처 — `setupItemHandler`(행위자·관찰자·감지 관찰자 방, 마킹 기록) 위에 대화 몬스터와
 * 합성 말뭉치, 템플릿 인덱스를 더한다.
 *
 * - `calls`는 핸들러의 register와 아이템 마킹을 시간순으로 남긴다. 은신 해제 헬퍼의 register는 섞지 않는다.
 * - `fire`와 `heardBy`는 돌려주는 이벤트가 모두 `serverEventSchema`를 통과하는지 함께 확인한다.
 */

export const MOB_NAME = '포졸'
const MOB_LEVEL = 57
export const MOB_FILE = `${MOB_NAME}-${String(MOB_LEVEL)}`
export const BASE_TALK = '순찰 중이오.'
const ACTOR_NAME = '무한도사'
export const NEW_OBJECT_ID = '650000000000000000000001'
const COMMAND_ID = 'k1'

/** 정상 주기 아이템, 임무 아이템, 저장 스키마를 어기는 아이템, 랜덤 인챈트 아이템, 없는 번호. */
export const KEY_ITEM = 301
const QUEST_ITEM = 302
export const BROKEN_ITEM = 303
const ENCHANT_ITEM = 304
const MISSING_ITEM = 999

const TEMPLATES = makeTemplateIndex([
  makeObjectTemplate({ objnum: KEY_ITEM, name: '열쇠', keys: ['열쇠'], weight: 1 }),
  makeObjectTemplate({ objnum: QUEST_ITEM, name: '비급', questnum: 6 }),
  // 저장 스키마의 type 상한(14)을 넘는다 — 소유 문서 변환이 실패한다.
  makeObjectTemplate({ objnum: BROKEN_ITEM, name: '깨진 물건', type: 99 }),
  makeObjectTemplate({ objnum: ENCHANT_ITEM, name: '보검', pdice: 1, flags: flagsHex(ORENCH) }),
])

export function entry(key: string, action: TalkAction | null = null): TalkEntry {
  return { key, response: `${key} 응답`, action }
}

const ENTRIES: readonly TalkEntry[] = [
  entry('안녕'),
  entry('덤벼', { kind: 'attack' }),
  entry('사랑', { kind: 'social', verb: '뽀뽀', targetPlayer: true }),
  entry('구경', { kind: 'social', verb: '보아', targetPlayer: false }),
  entry('치료', { kind: 'cast', spell: '회복' }),
  entry('열쇠', { kind: 'give', objectId: KEY_ITEM }),
  entry('비급', { kind: 'give', objectId: QUEST_ITEM }),
  entry('파편', { kind: 'give', objectId: BROKEN_ITEM }),
  entry('보검', { kind: 'give', objectId: ENCHANT_ITEM }),
  entry('유령', { kind: 'give', objectId: MISSING_ITEM }),
]

export function mob(overrides: Partial<CreatureInstance> = {}): CreatureInstance {
  return makeCreature('mon-1', MOB_NAME, {
    level: MOB_LEVEL,
    flags: flagsHex(MTALKS),
    talk: BASE_TALK,
    ...overrides,
  })
}

/** `포졸 [키워드] 대화` 명령. */
export function ask(
  keyword?: string,
  target = MOB_NAME,
): Extract<ClientCommand, { type: 'talk:ask' }> {
  const base = { type: 'talk:ask' as const, target, id: COMMAND_ID }
  return keyword === undefined ? base : { ...base, keyword }
}

/** 이름 대신 `instanceId`로 지목하는 대화 명령(서수 없음). */
export function askById(instanceId: string, keyword?: string): ClientCommand {
  const base = { type: 'talk:ask' as const, instanceId, id: COMMAND_ID }
  return keyword === undefined ? base : { ...base, keyword }
}

export interface TalkSetupOptions extends ItemHandlerSetupOptions {
  readonly creatures?: readonly CreatureInstance[]
  readonly templates?: ObjectTemplateIndex
  readonly corpus?: TalkEntriesByFile
  /** 인챈트 굴림 값. */
  readonly roll?: number
}

export function setupTalk(options: TalkSetupOptions = {}) {
  const base = setupItemHandler({
    ...options,
    room: { creatures: [...(options.creatures ?? [mob()])], ...options.room },
  })
  const { registry } = base
  const calls: string[] = []
  const register = vi.fn<LiveCharacterRegistry['register']>((live) => {
    calls.push(`register:${live.character._id}`)
    registry.register(live)
  })
  const markObjectDirty = vi.fn((doc: ObjectInstance) => {
    calls.push(`objectDirty:${doc._id}`)
    base.deps.markObjectDirty(doc)
  })
  const markCharacterDirtyRelocating = vi.fn<TalkHandlerDeps['markCharacterDirtyRelocating']>(
    (id, character) => {
      calls.push(`characterRelocating:${id}`)
      base.deps.markCharacterDirtyRelocating(id, character)
    },
  )
  const rng = vi.fn<TalkHandlerDeps['rng']>(() => options.roll ?? 1)
  const logError = vi.fn<TalkHandlerDeps['logger']['error']>()
  const deps: TalkHandlerDeps = {
    liveRegistry: { ...registry, register },
    resolveRoom: base.deps.resolveRoom,
    now: base.deps.now,
    sendToRoom: base.deps.sendToRoom,
    resolveCharacterName: base.deps.resolveCharacterName,
    resolveActorFlags: base.deps.resolveActorFlags,
    releaseStealth: base.deps.releaseStealth,
    rng,
    logger: { error: logError },
    markObjectDirty,
    markCharacterDirtyRelocating,
    newObjectId: base.deps.newObjectId,
    objectTemplates: options.templates ?? TEMPLATES,
    corpus: options.corpus ?? new Map([[MOB_FILE, ENTRIES]]),
    combatRegistry: base.deps.combatRegistry,
    markCharacterDirty: base.deps.markCharacterDirty,
    sendToCharacter: vi.fn(),
    fireCreatureDeath: vi.fn(),
    firePlayerDeath: vi.fn(),
    presence: { broadcastVisibility: vi.fn() },
    pvp: {
      ...base.deps,
      resolveRoomById: () => undefined,
      sendToCharacter: vi.fn(),
      revival: { ...base.deps, presence: { broadcastLeave: vi.fn(), broadcastJoin: vi.fn() } },
    },
    resolveSightTraits: base.deps.resolveSightTraits,
    resolveKnownRoom: base.deps.resolveKnownRoom,
    currentHour: base.deps.currentHour,
    spellWorld: makeSpellWorld(),
  }
  const fire = (
    command: ClientCommand = ask(),
    overrides: Partial<TalkHandlerDeps> = {},
  ): readonly ServerEvent[] =>
    expectValid(
      normalizeHandlerEvents(createTalkHandler({ ...deps, ...overrides })(command, ACTOR)),
    )
  return { ...base, deps, calls, register, markObjectDirty, rng, logError, fire }
}

/** 한 명령을 처리하고 명령 전 라이브 엔트리·응답 이벤트를 함께 돌려준다. */
export function runTalk(options: TalkSetupOptions = {}, command: ClientCommand = ask()) {
  const h = setupTalk(options)
  const before = h.registry.get(ACTOR_ID)
  return { ...h, before, events: h.fire(command) }
}

function expectValid(events: readonly ServerEvent[]): readonly ServerEvent[] {
  for (const event of events) {
    expect(serverEventSchema.safeParse(event).error).toBeUndefined()
    // undefined 값을 가진 키가 남지 않는다 — JSON 왕복과 엄격 비교한다.
    expect(JSON.parse(JSON.stringify(event))).toStrictEqual(event)
  }
  return events
}

/** 그 사람이 방 송신으로 받은 이벤트. */
export function heardBy(
  h: { readonly sendToRoom: ReturnType<typeof vi.fn<SendToRoom>> },
  recipientId: string,
): readonly ServerEvent[] {
  return expectValid(receivedBy(h.sendToRoom, recipientId))
}

export function rejected(message: string): ServerEvent[] {
  return [{ type: 'error', code: 'rule_rejected', message, correlationId: COMMAND_ID }]
}

type Replied = Extract<ServerEvent, { type: 'talk:replied' }>
type Observed = Extract<ServerEvent, { type: 'talk:observed' }>

export function replied(reply: Replied['reply'], action?: Replied['action']): ServerEvent {
  const event = { type: 'talk:replied' as const, creatureName: MOB_NAME, reply }
  return action === undefined ? event : { ...event, action }
}

export function observed(
  keyword: string | null,
  reply: Observed['reply'],
  action?: Observed['action'],
): ServerEvent {
  const event = {
    type: 'talk:observed' as const,
    actor: { characterId: ACTOR_ID, name: ACTOR_NAME },
    creatureName: MOB_NAME,
    keyword,
    reply,
  }
  return action === undefined ? event : { ...event, action }
}

/** `entry(key)`의 응답. */
export function said(key: string): { readonly kind: 'said'; readonly text: string } {
  return { kind: 'said', text: `${key} 응답` }
}
