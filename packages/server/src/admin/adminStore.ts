import type { Account } from 'shared'
import type { AccountRepository } from '../repo/accountRepository.js'

/** 관리 명령이 쓰는 저장소와 기록 계약(essential-admin-commands 스펙 §3.2). */

/** 권한을 볼 때 읽는 계정의 값. 이메일 같은 나머지 필드는 넘기지 않는다. */
export type AdminAccount = Pick<Account, 'role' | 'status'>

/** 시도를 남기는 구조화 로거. */
export interface AdminAuditLogger {
  info(fields: Record<string, unknown>, message: string): void
  warn(fields: Record<string, unknown>, message: string): void
}

export interface AdminStore {
  /** 계정의 역할과 상태. 문서가 없으면 null이고 저장소 오류는 그대로 던진다. 저장해 두지 않고 부를 때마다 읽는다. */
  findAccount(accountId: string): Promise<AdminAccount | null>
  /** 저장소와 한 묶음으로 받는다 — 기록할 곳 없이 관리 명령만 등록되지 않는다. */
  readonly auditLogger: AdminAuditLogger
}

/** 부팅 조립 — 계정 저장소의 조회와 기록 로거를 묶는다. */
export function createAdminStore(
  accounts: Pick<AccountRepository, 'findById'>,
  auditLogger: AdminAuditLogger,
): AdminStore {
  return {
    findAccount: async (accountId) => {
      const account = await accounts.findById(accountId)
      return account === null ? null : { role: account.role, status: account.status }
    },
    auditLogger,
  }
}
