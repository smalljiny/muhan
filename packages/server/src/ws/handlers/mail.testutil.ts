import { expect, vi, type Mock } from 'vitest'
import { serverEventSchema, type ClientCommand, type RoomNode, type ServerEvent } from 'shared'
import { createBankLane, type BankLane } from '../../bank/bankLane.js'
import type { MailStore, StoredLetter } from '../../mail/mailStore.js'
import { createKeyedSerial } from '../../util/keyedSerial.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../../world/liveCharacterRegistry.js'
import { RPOSTO } from '../../world/roomFlags.js'
import { makeRoom, roomFlags } from '../../world/roomFixtures.testutil.js'
import type { ActorContext } from '../actorContext.js'
import type { MailHandlerDeps } from '../mailDeps.js'
import { createMailHandler } from './mail.js'

/**
 * 우편 명령 핸들러 테스트 공용 하네스(test-only).
 *
 * `bankCommand.testutil.ts`의 패턴(실 라이브 레지스트리·실 직렬 레인·가짜 송신기·logger)을 우편용으로 옮긴다.
 * 저장소는 가짜 `MailStore`다 — 받는 사람 이름은 대소문자를 무시해 찾고, 편지는 받는 사람별 배열에 쌓는다.
 * `hold(method)`로 저장소 메서드 하나의 정착을 손으로 붙잡아 레인 대기·직렬 순서를 만든다.
 */

export const CHAR_ID = 'char-1'
export const OTHER_ID = 'char-2'
export const KIM_ID = 'char-kim'
export const NOW = new Date('2026-12-21T06:00:00.000Z')

export const actor: ActorContext = { accountId: 'acc-1', characterId: CHAR_ID }
export const otherActor: ActorContext = { accountId: 'acc-2', characterId: OTHER_ID }

/** 저장소에 있는 캐릭터 이름(찾기 대상). */
const KNOWN = [{ _id: KIM_ID, name: 'Kim' }] as const

export interface MailSetupOptions {
  /** 행위자 방이 우체국(RPOSTO)인지. 기본 true. */
  readonly postOffice?: boolean
  /** 받는 사람(`KIM_ID`) 우편함에 미리 넣을 편지 수. 기본 0. */
  readonly kimLetters?: number
  /** 행위자(`CHAR_ID`) 우편함의 편지. 기본 없음. */
  readonly ownLetters?: readonly StoredLetter[]
  /** 라이브 등록 여부. 기본 true. */
  readonly live?: boolean
}

type StoreMethod = keyof MailStore

export interface MailHarness {
  readonly deps: MailHandlerDeps
  readonly registry: LiveCharacterRegistry
  readonly lane: BankLane
  readonly store: { readonly [K in StoreMethod]: Mock<MailStore[K]> }
  readonly sendToCharacter: Mock<MailHandlerDeps['sendToCharacter']>
  readonly logger: { readonly error: Mock }
  /** 행위자 방을 우체국 안·밖으로 바꾼다. */
  readonly setPostOffice: (inside: boolean) => void
  /** 받는 사람별 저장된 편지. */
  readonly lettersOf: (recipientId: string) => readonly StoredLetter[]
  /** 저장소 메서드 하나의 다음 호출부터 정착을 붙잡는다 — 돌려받은 함수를 부르면 놓아준다. */
  readonly hold: (method: StoreMethod) => () => void
  readonly run: (command: ClientCommand, who?: ActorContext) => unknown
  /** 한 캐릭터에게 보낸 이벤트(스키마 검증 포함). */
  readonly sentTo: (characterId?: string) => ServerEvent[]
}

/** 레인·저장소 정착을 끝까지 흘려보낸다(모든 단계가 microtask라 macrotask 한 번이면 끝난다). */
export async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

export function storedLetter(lines: string[], sentAt = NOW): StoredLetter {
  return { _id: `l-${lines.join('')}`, senderId: KIM_ID, senderName: 'Kim', sentAt, lines }
}

export function setupMail(options: MailSetupOptions = {}): MailHarness {
  const registry = createLiveCharacterRegistry()
  if (options.live !== false) {
    registry.register({ character: makeCharacter({ _id: CHAR_ID, name: '철수' }), inventory: [] })
  }
  registry.register({ character: makeCharacter({ _id: OTHER_ID, name: '영희' }), inventory: [] })
  const postRoom = makeRoom({ flags: roomFlags(RPOSTO) })
  const plainRoom = makeRoom({ flags: roomFlags() })
  let inside = options.postOffice !== false
  const resolveRoom = (id: string): RoomNode | undefined => {
    if (id === CHAR_ID) return inside ? postRoom : plainRoom
    if (id === OTHER_ID) return postRoom
    return undefined
  }

  const boxes = new Map<string, StoredLetter[]>()
  boxes.set(
    KIM_ID,
    Array.from({ length: options.kimLetters ?? 0 }, (_, i) => storedLetter([`old ${i}`])),
  )
  boxes.set(CHAR_ID, [...(options.ownLetters ?? [])])
  const boxOf = (id: string): StoredLetter[] => {
    const box = boxes.get(id) ?? []
    boxes.set(id, box)
    return box
  }

  const gates = new Map<StoreMethod, Promise<void>>()
  const hold = (method: StoreMethod): (() => void) => {
    let release = (): void => undefined
    gates.set(
      method,
      new Promise<void>((resolve) => {
        release = () => {
          gates.delete(method)
          resolve()
        }
      }),
    )
    return release
  }
  const gated = async <T>(method: StoreMethod, work: () => T): Promise<T> => {
    await gates.get(method)
    return work()
  }

  const store = {
    findActiveByName: vi.fn<MailStore['findActiveByName']>((name) =>
      gated('findActiveByName', () => {
        const found = KNOWN.find((c) => c.name.toLowerCase() === name.toLowerCase())
        return found === undefined ? null : { ...found }
      }),
    ),
    insertLetter: vi.fn<MailStore['insertLetter']>((letter) =>
      gated('insertLetter', () => {
        const box = boxOf(letter.recipientId)
        box.push({ _id: `new-${box.length}`, ...letter })
      }),
    ),
    listForRecipient: vi.fn<MailStore['listForRecipient']>((id) =>
      gated('listForRecipient', () => [...boxOf(id)]),
    ),
    hasLetters: vi.fn<MailStore['hasLetters']>((id) =>
      gated('hasLetters', () => boxOf(id).length > 0),
    ),
    countForRecipient: vi.fn<MailStore['countForRecipient']>((id) =>
      gated('countForRecipient', () => boxOf(id).length),
    ),
    countFromSender: vi.fn<MailStore['countFromSender']>((id, senderId) =>
      gated('countFromSender', () => boxOf(id).filter((l) => l.senderId === senderId).length),
    ),
    deleteAllForRecipient: vi.fn<MailStore['deleteAllForRecipient']>((id) =>
      gated('deleteAllForRecipient', () => {
        boxes.set(id, [])
      }),
    ),
    deleteLetters: vi.fn<MailStore['deleteLetters']>((id, letterIds) =>
      gated('deleteLetters', () => {
        boxes.set(
          id,
          boxOf(id).filter((letter) => !letterIds.includes(letter._id)),
        )
      }),
    ),
  }

  const logger = { error: vi.fn() }
  const lane = createBankLane({
    onTaskError: (err, characterId) => {
      logger.error({ err, characterId }, 'lane')
    },
  })
  const sendToCharacter = vi.fn<MailHandlerDeps['sendToCharacter']>()
  const deps: MailHandlerDeps = {
    liveRegistry: registry,
    resolveRoom,
    sendToCharacter,
    logger,
    store,
    lane,
    perRecipient: createKeyedSerial(),
    nowDate: () => NOW,
  }
  const handler = createMailHandler(deps)

  return {
    deps,
    registry,
    lane,
    store,
    sendToCharacter,
    logger,
    setPostOffice: (next) => {
      inside = next
    },
    lettersOf: (id) => boxes.get(id) ?? [],
    hold,
    run: (command, who = actor) => handler(command, who),
    sentTo: (characterId = CHAR_ID) => {
      const events = sendToCharacter.mock.calls
        .filter(([id]) => id === characterId)
        .map(([, event]) => event)
      for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
      return events
    },
  }
}

/** 규칙 거부 이벤트. */
export function ruleError(message: string, correlationId = 'm1'): ServerEvent {
  return { type: 'error', code: 'rule_rejected', message, correlationId }
}

/** 저장소 호출 총 횟수. */
export function storeCalls(harness: MailHarness): number {
  return Object.values(harness.store).reduce((sum, mock) => sum + mock.mock.calls.length, 0)
}
