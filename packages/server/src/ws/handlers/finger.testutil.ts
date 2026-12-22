import { expect, vi, type Mock } from 'vitest'
import { serverEventSchema, type Character, type ClientCommand, type ServerEvent } from 'shared'
import type { FingerProfile, FingerStore } from '../../finger/fingerStore.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../../world/liveCharacterRegistry.js'
import { assembleFingerDeps, type FingerHandlerDeps } from '../fingerDeps.js'
import type { CastHandlerDeps } from './combatHandlerDeps.js'
import { createFingerHandler } from './finger.js'
import { CHAR_ID, KIM_ID, actor } from './mail.testutil.js'

/**
 * 사용자정보 핸들러 테스트 공용 하네스(test-only).
 *
 * `memo.testutil.ts`의 패턴(실 라이브 레지스트리·실 직렬 레인·가짜 송신기·logger)과 우편 상수를 쓴다.
 * 묶음은 프로덕션 `assembleFingerDeps`로 만든다. 대상 Kim은 `online`이면 라이브에, `profile`이면 저장소에 있다.
 */

export type FakeFingerStore = { readonly [K in keyof FingerStore]: Mock<FingerStore[K]> }

/** Kim만 찾는 저장소. `mailAt`은 Kim 우편함의 가장 최근 편지 시각이다. */
export function fakeFingerStore(
  profile: Partial<FingerProfile> = {},
  mailAt: number | null = null,
): FakeFingerStore {
  const kim: FingerProfile = { _id: KIM_ID, name: 'Kim', class: 4, race: 2, ...profile }
  return {
    findProfileByName: vi.fn<FingerStore['findProfileByName']>((name) =>
      Promise.resolve(name.toLowerCase() === 'kim' ? kim : null),
    ),
    latestMailAt: vi.fn<FingerStore['latestMailAt']>((id) =>
      Promise.resolve(id === KIM_ID ? mailAt : null),
    ),
  }
}

export interface FingerSetupOptions {
  /** 관찰자 직업. 기본 4. */
  readonly viewerClass?: number
  /** 관찰자의 라이브 등록 여부. 기본 true. */
  readonly live?: boolean
  /** 접속 중인 Kim의 덮어쓸 필드. 없으면 Kim은 접속하지 않았다. */
  readonly online?: Partial<Character>
  /** 저장소 Kim 프로필의 덮어쓸 필드. */
  readonly profile?: Partial<FingerProfile>
  /** Kim 우편함의 가장 최근 편지 시각. 기본 null. */
  readonly mailAt?: number | null
}

export interface FingerHarness {
  readonly deps: FingerHandlerDeps
  readonly registry: LiveCharacterRegistry
  readonly store: FakeFingerStore
  readonly sendToCharacter: Mock<FingerHandlerDeps['sendToCharacter']>
  readonly logger: { readonly error: Mock }
  /** Kim을 라이브에 등록한다. */
  readonly connectKim: (overrides?: Partial<Character>) => void
  readonly run: (command: ClientCommand) => unknown
  /** 관찰자에게 보낸 이벤트(스키마 검증 포함). 다른 캐릭터에게 간 송신이 있으면 실패한다. */
  readonly sent: () => ServerEvent[]
}

export function setupFinger(options: FingerSetupOptions = {}): FingerHarness {
  const registry = createLiveCharacterRegistry()
  if (options.live !== false) {
    const character = makeCharacter({
      _id: CHAR_ID,
      name: '철수',
      class: options.viewerClass ?? 4,
    })
    registry.register({ character, inventory: [] })
  }
  const connectKim = (overrides: Partial<Character> = {}): void => {
    const character = makeCharacter({ _id: KIM_ID, name: 'Kim', class: 4, race: 2, ...overrides })
    registry.register({ character, inventory: [] })
  }
  if (options.online !== undefined) connectKim(options.online)

  const store = fakeFingerStore(options.profile, options.mailAt)
  const logger = { error: vi.fn() }
  const sendToCharacter = vi.fn<FingerHandlerDeps['sendToCharacter']>()
  const castDeps: Pick<CastHandlerDeps, 'liveRegistry' | 'sendToCharacter' | 'logger'> = {
    liveRegistry: registry,
    sendToCharacter,
    logger,
  }
  const deps = assembleFingerDeps(castDeps, store)
  if (deps === undefined) throw new Error('저장소를 줬는데 묶음이 없다')
  const handler = createFingerHandler(deps)
  return {
    deps,
    registry,
    store,
    sendToCharacter,
    logger,
    connectKim,
    run: (command) => handler(command, actor),
    sent: () =>
      sendToCharacter.mock.calls.map(([id, event]) => {
        expect(id).toBe(CHAR_ID)
        expect(serverEventSchema.safeParse(event).success).toBe(true)
        return event
      }),
  }
}

export function fingerCommand(name: string, id = 'm1'): ClientCommand {
  return { type: 'finger:lookup', name, id }
}
