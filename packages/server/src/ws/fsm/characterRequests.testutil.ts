import { vi, type Mock } from 'vitest'
import { serverEventSchema, type CharacterSummary, type ServerEvent } from 'shared'
import type { SessionAuthPort } from '../../auth/sessionAuthPort.js'
import {
  ConnectionState,
  handleSessionFrame,
  type FsmContext,
  type SessionContext,
  type SessionLiveWorld,
} from './sessionFsm.js'

/** 선택 상태에서 한 번에 만들고 지우는 명령을 보는 테스트의 연결과 표본. 프레임은 전이까지 관통한다. */

export const ACCOUNT = 'acc-1'
export const CREATE = {
  type: 'session:createCharacter',
  name: '한별',
  gender: 2,
  class: 4,
  race: 5,
  stats: [12, 10, 12, 10, 10],
  weapon: 2,
  alignment: 1,
  id: 'c1',
}
export const DELETE = {
  type: 'session:deleteCharacter',
  characterId: 'char-1',
  confirm: '찐짜로',
  id: 'd1',
}
export const CREATED: CharacterSummary = { characterId: 'char-9', name: '한별', class: 4, race: 5, level: 1 }
export const OWNED: CharacterSummary[] = [
  { characterId: 'char-2', name: '남은이', class: 1, race: 1, level: 3 },
]

export const LIST = { type: 'session:characterList', characters: OWNED }
export const LIMIT_ERROR = {
  type: 'error',
  code: 'rule_rejected',
  message: '캐릭터는 다섯까지 만들 수 있습니다. 새로 만들려면 먼저 캐릭터를 삭제하십시요.',
  correlationId: 'c1',
}
export const UNAUTHORIZED = {
  type: 'error',
  code: 'unauthorized',
  message: '해당 캐릭터에 대한 권한이 없다',
  correlationId: 'd1',
}
export const nameRejected = (reason: string) => ({
  type: 'session:nameRejected',
  reason,
  correlationId: 'c1',
})

type AuthMocks = {
  readonly [K in Exclude<keyof SessionAuthPort, 'cookieName'>]: Mock<SessionAuthPort[K]>
}

export interface SelectSession {
  readonly ctx: FsmContext
  readonly events: ServerEvent[]
  readonly auth: AuthMocks
  readonly rearmDeadline: Mock<() => void>
  readonly clearDeadline: Mock<() => void>
  readonly enterWorld: Mock<SessionContext['enterWorld']>
  readonly send: (frame: unknown) => Promise<void>
  /** 저장소가 답하기 직전에 소켓이 닫힌다. */
  readonly closeThen: <T>(settle: () => Promise<T>) => () => Promise<T>
}

export function openSelect(liveWorld?: SessionLiveWorld): SelectSession {
  const events: ServerEvent[] = []
  let closed = false
  const auth: AuthMocks = {
    validateSessionCookie: vi.fn<SessionAuthPort['validateSessionCookie']>(() => Promise.resolve(null)),
    listCharacters: vi.fn<SessionAuthPort['listCharacters']>(() => Promise.resolve(OWNED)),
    isCharacterNameTaken: vi.fn<SessionAuthPort['isCharacterNameTaken']>(() => Promise.resolve(false)),
    createCharacter: vi.fn<SessionAuthPort['createCharacter']>(() => Promise.resolve(CREATED)),
    assertOwnership: vi.fn<SessionAuthPort['assertOwnership']>(() => Promise.resolve()),
    deleteCharacter: vi.fn<SessionAuthPort['deleteCharacter']>(() => Promise.resolve()),
  }
  const rearmDeadline = vi.fn<() => void>()
  const clearDeadline = vi.fn<() => void>()
  const enterWorld = vi.fn<SessionContext['enterWorld']>(() => 'entered')
  const session: SessionContext = {
    account: { accountId: ACCOUNT },
    sessionAuth: auth,
    emit: (event) => {
      events.push(serverEventSchema.parse(event))
    },
    rearmDeadline,
    clearDeadline,
    enterWorld,
    isClosed: () => closed,
    ...(liveWorld === undefined ? {} : { liveWorld }),
  }
  const ctx: FsmContext = {
    state: ConnectionState.characterSelect,
    createProgress: null,
    deleteProgress: null,
  }
  return {
    ctx,
    events,
    auth,
    rearmDeadline,
    clearDeadline,
    enterWorld,
    send: (frame: unknown): Promise<void> => handleSessionFrame(ctx, session, frame),
    closeThen: (settle) => () => {
      closed = true
      return settle()
    },
  }
}
