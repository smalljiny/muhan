import type { Account } from 'shared'
import { outranks } from '../auth/assertRole.js'
import type { AdminStore } from './adminStore.js'
import { RESTRICT_MESSAGES } from './messages.js'

/** 한 계정의 접속 — 소켓은 구현(`ws/adminSessions.ts`)만 안다. */
export interface AccountConnections {
  /** 그 계정에 게임 안의 세션이나 열린 접속이 남았는지. */
  isConnected(accountId: string): boolean
  /** 그 계정의 접속을 모두 끊는다. 던지지 않는다. */
  disconnect(accountId: string): void
}

export interface RestrictAccountDeps {
  readonly store: Pick<AdminStore, 'findTarget' | 'setStatus'>
  readonly connections: AccountConnections
}

/** 친 사람의 계정. */
export interface RestrictActor {
  readonly accountId: string
  readonly role: Account['role']
}

export type RestrictOutcome =
  | { readonly ok: true; readonly name: string; readonly released: boolean }
  | { readonly ok: false; readonly message: string }

const RELEASE_WORD = '해제'

const rejected = (message: string): RestrictOutcome => ({ ok: false, message })

/** `<사용자> [해제]`. 문법에 맞지 않으면 undefined다. */
function parseArgs(
  args: readonly string[],
): { readonly name: string; readonly released: boolean } | undefined {
  const [name, option] = args
  if (name === undefined || args.length > 2) return undefined
  if (option !== undefined && option !== RELEASE_WORD) return undefined
  return { name, released: option === RELEASE_WORD }
}

/**
 * `*제한` — 캐릭터의 계정을 막거나 푼다(essential-admin-commands 스펙 §3.5).
 *
 * 문법, 없는 캐릭터, 자기 계정, 역할, 지금 상태의 차례로 본다. 막을 때는 상태를 저장한 뒤에 끊는다 — 저장이
 * 실패하면 그대로 던지고 아무도 끊지 않는다. 이미 막힌 계정에 접속이 남았으면 저장하지 않고 끊기만 한다.
 */
export async function restrictAccount(
  { store, connections }: RestrictAccountDeps,
  actor: RestrictActor,
  args: readonly string[],
): Promise<RestrictOutcome> {
  const parsed = parseArgs(args)
  if (parsed === undefined) return rejected(RESTRICT_MESSAGES.syntax)
  const target = await store.findTarget(parsed.name)
  if (target === null) return rejected(RESTRICT_MESSAGES.notFound)
  const { name, accountId, status } = target
  if (accountId === actor.accountId) return rejected(RESTRICT_MESSAGES.self)
  if (!outranks(actor, target)) return rejected(RESTRICT_MESSAGES.outranked)

  if (parsed.released) {
    if (status !== 'banned') return rejected(RESTRICT_MESSAGES.notRestricted)
    await store.setStatus(accountId, 'active')
    return { ok: true, name, released: true }
  }
  if (status !== 'banned') await store.setStatus(accountId, 'banned')
  else if (!connections.isConnected(accountId)) return rejected(RESTRICT_MESSAGES.already)
  connections.disconnect(accountId)
  return { ok: true, name, released: false }
}
