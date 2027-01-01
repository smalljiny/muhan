import { expect, vi, type Mock } from 'vitest'
import {
  clientCommandSchema,
  serverEventSchema,
  type Account,
  type Character,
  type ClientCommand,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import type { AdminAccount, AdminStore, AdminTarget } from '../../admin/adminStore.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../../world/liveCharacterRegistry.js'
import { makeRoom } from '../../world/roomFixtures.testutil.js'
import { assembleAdminDeps, type AdminHandlerDeps } from '../adminDeps.js'
import type { AdminSession, AdminSessions } from '../adminSessions.js'
import { createAdminHandler } from './admin.js'
import { CHAR_ID, actor } from './mail.testutil.js'

/**
 * 관리 명령 핸들러 테스트 공용 하네스(test-only).
 *
 * `finger.testutil.ts`의 패턴(실 라이브 레지스트리·실 직렬 레인·가짜 송신기·logger)을 쓴다. 묶음은 프로덕션
 * `assembleAdminDeps`로 만든다. 친 사람은 철수(`CHAR_ID`, 계정 `acc-1`)다.
 */

export interface FakeAdminStore extends AdminStore {
  readonly findAccount: Mock<AdminStore['findAccount']>
  readonly findTarget: Mock<AdminStore['findTarget']>
  readonly setStatus: Mock<AdminStore['setStatus']>
  readonly auditLogger: { readonly info: Mock; readonly warn: Mock }
}

/** 제한할 상대 — 기본은 막히지 않은 보통 사람 Kim이다. */
export function adminTarget(over: Partial<AdminTarget> = {}): AdminTarget {
  return { name: 'Kim', accountId: 'acc-kim', role: 'player', status: 'active', ...over }
}

export function fakeAdminStore(
  role: Account['role'] = 'dm',
  target: AdminTarget | null = null,
): FakeAdminStore {
  const account: AdminAccount = { role, status: 'active' }
  return {
    findAccount: vi.fn<AdminStore['findAccount']>(() => Promise.resolve(account)),
    findTarget: vi.fn<AdminStore['findTarget']>(() => Promise.resolve(target)),
    setStatus: vi.fn<AdminStore['setStatus']>(() => Promise.resolve()),
    auditLogger: { info: vi.fn(), warn: vi.fn() },
  }
}

type FakeAdminSessions = { readonly [K in keyof AdminSessions]: Mock<AdminSessions[K]> }

/** 접속 묶음 — 기본은 아무도 없다. */
export function fakeAdminSessions(
  list: AdminSessions['list'] = () => [],
  connected = false,
): FakeAdminSessions {
  return {
    list: vi.fn<AdminSessions['list']>(list),
    isConnected: vi.fn<AdminSessions['isConnected']>(() => connected),
    disconnect: vi.fn<AdminSessions['disconnect']>(),
  }
}

/** 월드 시계의 지금(초). */
export const NOW_TICK = 1_000

/** 접속 하나 — 기본은 방금 명령을 쳤고 끊기지 않았다. */
export function adminSession(characterId: string, over: Partial<AdminSession> = {}): AdminSession {
  return { characterId, idleSeconds: 0, disconnected: false, ...over }
}

export interface AdminSetupOptions {
  /** 친 사람의 계정 역할. 기본 dm. */
  readonly role?: Account['role']
  /** 친 사람의 라이브 등록 여부. 기본 true. */
  readonly live?: boolean
  /** 친 사람의 캐릭터에서 바꿀 값. */
  readonly self?: Partial<Character>
  /** 함께 접속한 사람. */
  readonly others?: readonly Partial<Character>[]
  /** 접속 목록. 기본은 라이브 전부가 방금 명령을 친 접속이다. */
  readonly sessions?: readonly AdminSession[]
  /** 이름으로 찾은 제한할 상대. 기본은 없음. */
  readonly target?: AdminTarget
  /** 상대의 계정에 남은 접속이 있는지. 기본 false. */
  readonly connected?: boolean
  /** 있는 방. 기본은 1번 광장 하나다. */
  readonly rooms?: readonly RoomNode[]
}

/** 기록 한 줄 — 수준과 필드. */
interface AuditLine {
  readonly level: 'info' | 'warn'
  readonly fields: unknown
}

export interface AdminHarness {
  readonly deps: AdminHandlerDeps
  readonly registry: LiveCharacterRegistry
  readonly store: FakeAdminStore
  readonly sessions: FakeAdminSessions
  readonly resolveRoomById: Mock<AdminHandlerDeps['resolveRoomById']>
  readonly sendToCharacter: Mock<AdminHandlerDeps['sendToCharacter']>
  readonly logger: { readonly error: Mock }
  readonly run: (command: ClientCommand) => unknown
  /** 보낸 차례대로의 받은 사람과 이벤트(스키마 검증 포함). */
  readonly sent: () => { readonly id: string; readonly event: ServerEvent }[]
  /** 남긴 기록 전부. */
  readonly audit: () => AuditLine[]
}

export function setupAdmin(options: AdminSetupOptions = {}): AdminHarness {
  const registry = createLiveCharacterRegistry()
  if (options.live !== false) {
    const character = makeCharacter({ _id: CHAR_ID, name: '철수', ...options.self })
    registry.register({ character, inventory: [] })
  }
  for (const other of options.others ?? []) {
    registry.register({ character: makeCharacter(other), inventory: [] })
  }
  const store = fakeAdminStore(options.role, options.target)
  const logger = { error: vi.fn() }
  const sendToCharacter = vi.fn<AdminHandlerDeps['sendToCharacter']>()
  const sessions = fakeAdminSessions(
    () => options.sessions ?? registry.list().map(({ character }) => adminSession(character._id)),
    options.connected,
  )
  const rooms = new Map(
    (options.rooms ?? [makeRoom({ roomId: 1, name: '광장' })]).map((room) => [room.roomId, room]),
  )
  const resolveRoomById = vi.fn<AdminHandlerDeps['resolveRoomById']>((id) => rooms.get(id))
  const castDeps = { liveRegistry: registry, sendToCharacter, logger, now: () => NOW_TICK }
  const deps = assembleAdminDeps(castDeps, store, sessions, resolveRoomById)
  if (deps === undefined) throw new Error('저장소를 줬는데 묶음이 없다')
  const handler = createAdminHandler(deps)
  const linesOf = (level: AuditLine['level']): AuditLine[] =>
    store.auditLogger[level].mock.calls.map(([fields]: unknown[]) => ({ level, fields }))
  return {
    deps,
    registry,
    store,
    sessions,
    resolveRoomById,
    sendToCharacter,
    logger,
    run: (command) => handler(clientCommandSchema.parse(command), actor),
    sent: () =>
      sendToCharacter.mock.calls.map(([id, event]) => {
        expect(serverEventSchema.safeParse(event).success).toBe(true)
        return { id, event }
      }),
    audit: () => [...linesOf('info'), ...linesOf('warn')],
  }
}

/** `<내용> *방송`을 친 명령. `id`를 주지 않으면 키도 없다. */
export function broadcastCommand(text: string, id?: string): ClientCommand {
  return {
    type: 'admin:run',
    line: `${text} *방송`,
    action: { kind: 'broadcast', text },
    ...(id === undefined ? {} : { id }),
  }
}

/** `*누구`를 친 명령. `id`를 주지 않으면 키도 없다. */
export function usersCommand(id?: string): ClientCommand {
  return {
    type: 'admin:run',
    line: '*누구',
    action: { kind: 'users' },
    ...(id === undefined ? {} : { id }),
  }
}

/** `<단어들> *제한`을 친 명령. `id`를 주지 않으면 키도 없다. */
export function restrictCommand(args: readonly string[], id?: string): ClientCommand {
  return {
    type: 'admin:run',
    line: [...args, '*제한'].join(' '),
    action: { kind: 'restrict', args: [...args] },
    ...(id === undefined ? {} : { id }),
  }
}
