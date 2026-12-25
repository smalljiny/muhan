import type { Family } from '../repo/familyRepository.js'
import type { FamilyDirectory } from './familyDirectory.js'
import type { FamilyTracker } from './familyTracker.js'

/**
 * 패거리 전쟁의 상태(family-war 스펙 §3.1) — 서버에 하나뿐이고 메모리에만 둔다. 원본의 전역 변수 `AT_WAR`,
 * `CALLWAR1`(건 패거리), `CALLWAR2`(받은 패거리)에 해당하며, 서버를 다시 켜면 사라진다(D1).
 */
export type WarStatus =
  | { readonly kind: 'none' }
  | { readonly kind: 'declared'; readonly challenger: Family; readonly target: Family }
  | { readonly kind: 'war'; readonly accepter: Family; readonly challenger: Family }

const NO_WAR: WarStatus = { kind: 'none' }

export interface FamilyWar {
  /**
   * 지금 상태. 두 패거리는 표 캐시의 지금 문서다. 한쪽이라도 문서가 없거나 해체됐거나 같은 번호로 다시
   * 만들어졌으면 상태를 없음으로 되돌리고 답한다(D2).
   */
  current(): WarStatus
  change(next: WarStatus): void
  /** PvP 판정(`checkWar`)에 주는 원본의 `AT_WAR` — 받아들인 번호 * 16 + 건 번호. 전쟁이 아니면 0이다. */
  atWar(): number
  /**
   * 공격을 허용할지 볼 때의 `atWar`. 소속을 아직 확인하지 못한 사람이 끼면 0이다 — 접속하지 않은 동안 추방된
   * 사람은 접속 정리가 끝날 때까지 옛 패거리원으로 보인다.
   */
  atWarFor(attackerId: string, victimId: string): number
}

export function createFamilyWar(
  directory: Pick<FamilyDirectory, 'get'>,
  tracker: Pick<FamilyTracker, 'isUnverified'>,
): FamilyWar {
  let held: WarStatus = NO_WAR

  /** 기억한 패거리의 지금 문서. 이제 그 패거리가 아니면 `undefined`다. */
  const refresh = ({ id, createdAt }: Family): Family | undefined => {
    const now = directory.get(id)
    if (now === undefined || now.dissolved) return undefined
    return now.createdAt.getTime() === createdAt.getTime() ? now : undefined
  }
  const refreshed = (status: WarStatus): WarStatus => {
    if (status.kind === 'none') return NO_WAR
    const challenger = refresh(status.challenger)
    const other = refresh(status.kind === 'war' ? status.accepter : status.target)
    if (challenger === undefined || other === undefined) return NO_WAR
    return status.kind === 'war'
      ? { kind: 'war', accepter: other, challenger }
      : { kind: 'declared', challenger, target: other }
  }
  const current = (): WarStatus => {
    held = refreshed(held)
    return held
  }

  const atWar = (): number => {
    const status = current()
    return status.kind === 'war' ? status.accepter.id * 16 + status.challenger.id : 0
  }

  return {
    current,
    change: (next) => {
      held = next
    },
    atWar,
    atWarFor: (attackerId, victimId) =>
      tracker.isUnverified(attackerId) || tracker.isUnverified(victimId) ? 0 : atWar(),
  }
}
