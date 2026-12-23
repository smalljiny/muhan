import { expect, vi, type Mock } from 'vitest'
import { serverEventSchema, type ClientCommand, type ServerEvent } from 'shared'
import { createBankLane } from '../../bank/bankLane.js'
import type { MemoStore } from '../../memo/memoStore.js'
import { createKeyedSerial } from '../../util/keyedSerial.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../../world/liveCharacterRegistry.js'
import type { MemoHandlerDeps } from '../memoDeps.js'
import { CHAR_ID, KIM_ID, NOW, actor } from './mail.testutil.js'
import { createMemoHandler } from './memo.js'

/**
 * 메모 명령 핸들러 테스트 공용 하네스(test-only).
 *
 * `mail.testutil.ts`의 패턴(실 라이브 레지스트리·실 직렬 레인·가짜 송신기·logger)과 상수를 그대로 쓴다.
 * 받는 사람 Kim도 라이브로 등록해 접속 중인 받는 사람에게 송신이 없는지 볼 수 있다.
 */

export type FakeMemoStore = { readonly [K in keyof MemoStore]: Mock<MemoStore[K]> }

/** Kim만 찾는 저장소. `count`는 받는 사람 앞에 이미 쌓인 메모 수다. */
export function fakeMemoStore(count = 0): FakeMemoStore {
  return {
    findActiveByName: vi.fn<MemoStore['findActiveByName']>((name) =>
      Promise.resolve(name.toLowerCase() === 'kim' ? { _id: KIM_ID, name: 'Kim' } : null),
    ),
    insertMemo: vi.fn<MemoStore['insertMemo']>(() => Promise.resolve()),
    countForRecipient: vi.fn<MemoStore['countForRecipient']>(() => Promise.resolve(count)),
    countFromSender: vi.fn<MemoStore['countFromSender']>(() => Promise.resolve(0)),
    listForRecipient: vi.fn<MemoStore['listForRecipient']>(() => Promise.resolve([])),
    deleteDelivered: vi.fn<MemoStore['deleteDelivered']>(() => Promise.resolve()),
  }
}

export interface MemoSetupOptions {
  /** 받는 사람 앞에 이미 쌓인 메모 수. 기본 0. */
  readonly count?: number
  /** 행위자의 라이브 등록 여부. 기본 true. */
  readonly live?: boolean
}

export interface MemoHarness {
  readonly deps: MemoHandlerDeps
  readonly registry: LiveCharacterRegistry
  readonly store: FakeMemoStore
  readonly logger: { readonly error: Mock }
  readonly run: (command: ClientCommand) => unknown
  /** 한 캐릭터에게 보낸 이벤트(스키마 검증 포함). */
  readonly sentTo: (characterId?: string) => ServerEvent[]
}

export function setupMemo(options: MemoSetupOptions = {}): MemoHarness {
  const registry = createLiveCharacterRegistry()
  if (options.live !== false) {
    registry.register({ character: makeCharacter({ _id: CHAR_ID, name: '철수' }), inventory: [] })
  }
  registry.register({ character: makeCharacter({ _id: KIM_ID, name: 'Kim' }), inventory: [] })
  const store = fakeMemoStore(options.count)
  const logger = { error: vi.fn() }
  const sendToCharacter = vi.fn<MemoHandlerDeps['sendToCharacter']>()
  const deps: MemoHandlerDeps = {
    liveRegistry: registry,
    sendToCharacter,
    logger,
    store,
    lane: createBankLane({
      onTaskError: (err, characterId) => {
        logger.error({ err, characterId }, 'lane')
      },
    }),
    perRecipient: createKeyedSerial(),
    nowDate: () => NOW,
  }
  const handler = createMemoHandler(deps)
  return {
    deps,
    registry,
    store,
    logger,
    run: (command) => handler(command, actor),
    sentTo: (characterId = CHAR_ID) => {
      const events = sendToCharacter.mock.calls
        .filter(([id]) => id === characterId)
        .map(([, event]) => event)
      for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
      return events
    },
  }
}

export function memoCommand(recipient: string, text: string, id = 'm1'): ClientCommand {
  return { type: 'memo:write', recipient, text, id }
}
