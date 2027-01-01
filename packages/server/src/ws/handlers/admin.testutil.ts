import { expect, vi, type Mock } from 'vitest'
import {
  clientCommandSchema,
  serverEventSchema,
  type Account,
  type Character,
  type ClientCommand,
  type ServerEvent,
} from 'shared'
import type { AdminAccount, AdminStore } from '../../admin/adminStore.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../../world/liveCharacterRegistry.js'
import { assembleAdminDeps, type AdminHandlerDeps } from '../adminDeps.js'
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
  readonly auditLogger: { readonly info: Mock; readonly warn: Mock }
}

export function fakeAdminStore(role: Account['role'] = 'dm'): FakeAdminStore {
  const account: AdminAccount = { role, status: 'active' }
  return {
    findAccount: vi.fn<AdminStore['findAccount']>(() => Promise.resolve(account)),
    auditLogger: { info: vi.fn(), warn: vi.fn() },
  }
}

export interface AdminSetupOptions {
  /** 친 사람의 계정 역할. 기본 dm. */
  readonly role?: Account['role']
  /** 친 사람의 라이브 등록 여부. 기본 true. */
  readonly live?: boolean
  /** 함께 접속한 사람. */
  readonly others?: readonly Partial<Character>[]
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
    registry.register({ character: makeCharacter({ _id: CHAR_ID, name: '철수' }), inventory: [] })
  }
  for (const other of options.others ?? []) {
    registry.register({ character: makeCharacter(other), inventory: [] })
  }
  const store = fakeAdminStore(options.role)
  const logger = { error: vi.fn() }
  const sendToCharacter = vi.fn<AdminHandlerDeps['sendToCharacter']>()
  const deps = assembleAdminDeps({ liveRegistry: registry, sendToCharacter, logger }, store)
  if (deps === undefined) throw new Error('저장소를 줬는데 묶음이 없다')
  const handler = createAdminHandler(deps)
  const linesOf = (level: AuditLine['level']): AuditLine[] =>
    store.auditLogger[level].mock.calls.map(([fields]: unknown[]) => ({ level, fields }))
  return {
    deps,
    registry,
    store,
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
