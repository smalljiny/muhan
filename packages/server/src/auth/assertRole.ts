import type { Account } from 'shared'

/**
 * RBAC 인가 seam — 계정 role에 대한 계층적 권한 게이트.
 *
 * 정책은 계층적(hierarchical)이다: player < builder < dm < admin. 요구 role보다 rank가 높거나
 * 같으면 통과하고(예: dm은 builder 게이트를 통과, admin은 모든 게이트를 통과, player는 dm 게이트에서
 * 실패), 낮으면 RoleError를 던진다. exact-equality가 아니라 `>=` 비교다.
 *
 * 관리 명령의 처리기(`ws/handlers/admin.ts`)가 명령마다 계정을 읽어 부른다. 권한은 처리기가 보고,
 * dispatch의 `PermissionPort`는 그대로 모든 명령을 허용한다 — 그 포트의 거부는 `forbidden`으로 나가
 * 명령이 있다는 것을 드러낸다.
 */

/**
 * role rank 순서의 단일 출처. enum 인덱스에서 파생하지 않고 명시 map으로 고정한다 —
 * 순서(player < builder < dm < admin)는 이 map이 유일한 정의이며, enum 선언 순서 변경에
 * 영향받지 않는다.
 */
const ROLE_RANK: Record<Account['role'], number> = {
  player: 0,
  builder: 1,
  dm: 2,
  admin: 3,
}

/**
 * 권한 등급 부족 시 던지는 계약 에러 — assertRole이 계정 role rank가 요구 role rank보다
 * 낮을 때 던진다. OwnershipError·DocumentNotFoundError 선례처럼 어댑터가 아니라 인가 계약에
 * 산다. 관리 명령의 처리기가 이 에러만 잡아 없는 명령과 같은 답으로 바꾼다.
 */
export class RoleError extends Error {
  constructor(role: Account['role'], requiredRole: Account['role']) {
    super(`권한 등급이 부족합니다: role=${role} required=${requiredRole}`)
    this.name = 'RoleError'
  }
}

/** actor의 등급이 target보다 높은지. 같으면 거짓이고, 모르는 role이 섞여도 거짓이다(default-deny). */
export function outranks(actor: Pick<Account, 'role'>, target: Pick<Account, 'role'>): boolean {
  return ROLE_RANK[actor.role] > ROLE_RANK[target.role]
}

/**
 * 계정 role이 요구 role 이상인지 계층적으로 확인한다(순수 함수, 전역 상태 없음).
 * rank가 요구 rank 이상이면 void 반환, 미만이면 RoleError를 던진다. account는 role만 참조하므로
 * `Pick<Account, 'role'>`으로 받아 호출자가 계정 객체(또는 role만 담은 객체)를 그대로 넘길 수 있다.
 */
export function assertRole(account: Pick<Account, 'role'>, requiredRole: Account['role']): void {
  // fail-closed: enum 밖 role 값이 (미검증 DB 문서 등으로) 새어 들어오면 ROLE_RANK 조회가 undefined이고
  // `undefined >= n`·`n >= undefined`는 JS에서 false이므로 throw 경로로 떨어진다(default-deny).
  // 타입상 도달 불가하나 인가 primitive의 안전 속성으로 의도한 동작이다.
  if (ROLE_RANK[account.role] >= ROLE_RANK[requiredRole]) return
  throw new RoleError(account.role, requiredRole)
}
