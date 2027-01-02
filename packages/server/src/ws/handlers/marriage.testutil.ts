import { vi } from 'vitest'
import {
  AGE_BASE_YEARS,
  SECONDS_PER_AGE_YEAR,
  serverEventSchema,
  type Character,
  type ClientCommand,
  type MarriageNotice,
  type ServerEvent,
} from 'shared'
import { createBankLane } from '../../bank/bankLane.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { FEMALE, MALE } from '../../items/flags.js'
import type { MailStore } from '../../mail/mailStore.js'
import { createMarriageLedger } from '../../marriage/marriageLedger.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { makeRoom, roomFlags } from '../../world/roomFixtures.testutil.js'
import { RMARRI } from '../../world/roomFlags.js'
import type { MarriageHandlerDeps } from '../marriageDeps.js'
import { normalizeHandlerEvents } from '../router.js'
import type { CommandHandler } from '../commandHandler.js'
import { ruleRejected } from '../socialChatDeps.testutil.js'
import { createWorldAnnouncer } from '../worldNotice.js'
import { createWorldNoticeCooldown } from '../worldNoticeCooldown.js'

/**
 * 결혼 핸들러 테스트 공용 픽스처 — 진짜 라이브·전투 레지스트리와 원장·공지 송신기를 쓰고, 한 사람에게 가는
 * 송신을 `sent`에 순서대로 남긴다. 남녀 한 쌍(`GROOM`·`BRIDE`)이 결혼식장에 결혼할 나이로 있다.
 */

export const NOW = 100
/** 결혼식장 방과 보통 방. */
const HALL = 1
export const AWAY = 2

export const GROOM = 'groom'
export const BRIDE = 'bride'
export const GROOM_NAME = '견우'
export const BRIDE_NAME = '직녀'

/** 그 나이가 되는 누적 접속 시간(초). */
export const secondsForAge = (age: number): number => (age - AGE_BASE_YEARS) * SECONDS_PER_AGE_YEAR

export interface Person extends Partial<Character> {
  readonly _id: string
  readonly name: string
}

export interface Sent {
  readonly to: string
  readonly event: ServerEvent
}

export interface MarriageSetupOptions {
  /** 신랑(명령을 보내는 쪽) 덮어쓰기. `null`이면 라이브에 등록하지 않는다. */
  readonly groom?: Partial<Character> | null
  readonly bride?: Partial<Character> | null
  readonly others?: readonly Person[]
  /** 먼저 적어 둘 청혼 `[청혼자, 상대]`. */
  readonly proposals?: ReadonlyArray<readonly [string, string]>
  /** 이 사람들에게 보내면 던진다. */
  readonly throwsFor?: readonly string[]
}

export function setupMarriage(options: MarriageSetupOptions = {}) {
  const liveRegistry = createLiveCharacterRegistry()
  const add = (person: Person): void => {
    const character = makeCharacter({
      currentRoom: HALL,
      playedSeconds: secondsForAge(30),
      ...person,
    })
    liveRegistry.register({ character, inventory: [] })
  }
  if (options.groom !== null) {
    add({ name: GROOM_NAME, gender: MALE, ...options.groom, _id: GROOM })
  }
  if (options.bride !== null) {
    add({ name: BRIDE_NAME, gender: FEMALE, ...options.bride, _id: BRIDE })
  }
  for (const other of options.others ?? []) add(other)

  const rooms = new Map([
    [HALL, makeRoom({ roomId: HALL, flags: roomFlags(RMARRI) })],
    [AWAY, makeRoom({ roomId: AWAY, flags: roomFlags() })],
  ])
  const ledger = createMarriageLedger()
  for (const [from, to] of options.proposals ?? []) ledger.propose(from, to)

  const sent: Sent[] = []
  const logError = vi.fn<MarriageHandlerDeps['logger']['error']>()
  const markCharacterDirty = vi.fn<MarriageHandlerDeps['markCharacterDirty']>()
  const sendToCharacter = vi.fn((to: string, event: ServerEvent) => {
    if (options.throwsFor?.includes(to) === true) throw new Error('send boom')
    sent.push({ to, event })
  })
  const findActiveByName = vi.fn<MailStore['findActiveByName']>(() => Promise.resolve(null))
  const combatRegistry = createCombatRegistry()
  const logger = { error: logError }
  const now = vi.fn(() => NOW)
  const deps: MarriageHandlerDeps = {
    liveRegistry,
    combatRegistry,
    resolveRoom: (id) => rooms.get(liveRegistry.get(id)?.character.currentRoom ?? -1),
    sendToCharacter,
    markCharacterDirty,
    now,
    logger,
    ledger,
    announce: createWorldAnnouncer({ liveRegistry, sendToCharacter, logger }),
    characterNames: { findActiveByName },
    lookupLane: createBankLane({
      onTaskError: (err, characterId) => {
        logError({ err, characterId }, 'lane')
      },
    }),
    noticeCooldown: createWorldNoticeCooldown(),
  }

  /** 핸들러를 한 번 실행한다. 응답과 송신이 모두 와이어 스키마에 맞는지도 확인한다. */
  const fire = (
    create: (deps: MarriageHandlerDeps) => CommandHandler,
    who: string,
    command: ClientCommand,
  ): readonly ServerEvent[] => {
    const actor = { accountId: 'acct-1', characterId: who }
    const events = normalizeHandlerEvents(create(deps)(command, actor))
    for (const event of [...events, ...sent.map((s) => s.event)]) serverEventSchema.parse(event)
    return events
  }
  const spouseOf = (id: string) => liveRegistry.get(id)?.character.spouseName
  return {
    deps,
    liveRegistry,
    combatRegistry,
    ledger,
    sent,
    logError,
    markCharacterDirty,
    findActiveByName,
    now,
    fire,
    spouseOf,
  }
}

export const noticeTo = (to: string, notice: MarriageNotice): Sent => ({
  to,
  event: { type: 'marriage:notice', notice },
})

/** `id: 'm1'`로 보낸 명령의 거부 한 건. */
export const rejected = (message: string) => ruleRejected(message, 'm1')
