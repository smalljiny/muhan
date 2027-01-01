import type { Account } from 'shared'
import type { AccountRepository } from '../repo/accountRepository.js'
import type { CharacterRepository } from '../repo/characterRepository.js'

/** 관리 명령이 쓰는 저장소와 기록 계약(essential-admin-commands 스펙 §3.2·§3.5). 역할을 쓰는 메서드는 두지 않는다. */

/** 권한을 볼 때 읽는 계정의 값. 이메일 같은 나머지 필드는 넘기지 않는다. */
export type AdminAccount = Pick<Account, 'role' | 'status'>

/** 제한할 상대 — 캐릭터의 저장된 이름과 그 계정. */
export type AdminTarget = AdminAccount & { readonly name: string; readonly accountId: string }

/** 시도를 남기는 구조화 로거. */
export interface AdminAuditLogger {
  info(fields: Record<string, unknown>, message: string): void
  warn(fields: Record<string, unknown>, message: string): void
}

export interface AdminStore {
  /** 계정의 역할과 상태. 문서가 없으면 null이고 저장소 오류는 그대로 던진다. 저장해 두지 않고 부를 때마다 읽는다. */
  findAccount(accountId: string): Promise<AdminAccount | null>
  /**
   * 캐릭터의 이름으로 그 계정을 찾는다. 이름 규칙은 `findActiveByName`과 같고, 살아 있는 캐릭터가 없으면 지운
   * 캐릭터에서 찾는다. 그런 캐릭터가 없으면 null이고, 캐릭터는 있는데 계정 문서가 없으면 던진다.
   */
  findTarget(name: string): Promise<AdminTarget | null>
  /** 계정의 상태를 저장한다. 저장소 오류는 그대로 던진다. */
  setStatus(accountId: string, status: Account['status']): Promise<void>
  /** 저장소와 한 묶음으로 받는다 — 기록할 곳 없이 관리 명령만 등록되지 않는다. */
  readonly auditLogger: AdminAuditLogger
}

/** 부팅 조립 — 계정·캐릭터 저장소와 기록 로거를 묶는다. */
export function createAdminStore(
  accounts: Pick<AccountRepository, 'findById' | 'setStatus'>,
  characters: Pick<CharacterRepository, 'findAccountRefByName'>,
  auditLogger: AdminAuditLogger,
): AdminStore {
  const findAccount: AdminStore['findAccount'] = async (accountId) => {
    const account = await accounts.findById(accountId)
    return account === null ? null : { role: account.role, status: account.status }
  }
  return {
    findAccount,
    findTarget: async (wanted) => {
      const ref = await characters.findAccountRefByName(wanted)
      if (ref === null) return null
      const account = await findAccount(ref.accountId)
      if (account === null) throw new Error('캐릭터의 계정 문서가 없다')
      return { ...account, name: ref.name, accountId: ref.accountId }
    },
    setStatus: (accountId, status) => accounts.setStatus(accountId, status),
    auditLogger,
  }
}
