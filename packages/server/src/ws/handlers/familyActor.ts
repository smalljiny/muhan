import type { Character } from 'shared'
import { setFamily } from '../../character/personalityFlags.js'
import {
  familyStanding,
  reconcileFamily,
  type FamilyStanding,
} from '../../family/familyReconcile.js'
import type { FamilyStore } from '../../family/familyStore.js'
import { findWhoTarget, foldAscii } from '../../info/whoList.js'
import type { Family, FamilyMembership } from '../../repo/familyRepository.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import type { FamilyHandlerDeps } from '../familyDeps.js'

/** 소속 정리와 거울 갱신 — 패거리 명령 핸들러와 접속 정리, 주기 점검이 함께 쓴다(family-guild-membership 스펙 §3.4). */

type MirrorDeps = Pick<FamilyHandlerDeps, 'liveRegistry' | 'markCharacterDirty'>

/** 거울의 패거리 번호. 꺼져 있으면 null이다. */
export const mirrorId = ({ character }: LiveCharacter): number | null =>
  character.family?.id ?? null

/**
 * 바꾼 캐릭터를 라이브에 등록하고 마킹한다. 금화와 거울을 함께 바꾸는 명령은 둘을 합친 캐릭터로 한 번만
 * 부른다. `live`는 같은 동기 구간에서 다시 읽은 엔트리여야 한다.
 */
export function commitCharacter(
  deps: MirrorDeps,
  live: LiveCharacter,
  character: Character,
  mark: MarkCharacterDirty = deps.markCharacterDirty,
): LiveCharacter {
  const updated = { ...live, character }
  deps.liveRegistry.register(updated)
  mark(character._id, character)
  return updated
}

/** 접속 중인 사람을 이름으로 찾는다(원본 `find_who`). 끊긴 사람도 찾고 가시성은 보지 않는다. */
export const findOnline = (
  { liveRegistry }: Pick<FamilyHandlerDeps, 'liveRegistry'>,
  name: string,
): LiveCharacter | undefined =>
  findWhoTarget(liveRegistry.list(), name, ({ character }) => character.name)

/** 이름이 ASCII 대소문자를 무시하고 같은 접속자를 모두 찾는다. `abc`와 `Abc`가 함께 있을 수 있다. */
export function findAllOnline(
  { liveRegistry }: Pick<FamilyHandlerDeps, 'liveRegistry'>,
  name: string,
): readonly LiveCharacter[] {
  const wanted = foldAscii(name)
  return liveRegistry.list().filter(({ character }) => foldAscii(character.name) === wanted)
}

/** 접속 중인 두목을 찾는다. 두목 권한 판정(`familyStanding`)처럼 이름이 완전히 같은 사람만 본다. */
export const findOnlineBoss = (
  { liveRegistry }: Pick<FamilyHandlerDeps, 'liveRegistry'>,
  bossName: string,
): LiveCharacter | undefined =>
  liveRegistry.list().find(({ character }) => character.name === bossName)

/** 라이브 캐릭터의 패거리 거울만 바꾼다. 이미 같으면 받은 엔트리를 그대로 돌려준다. */
export function applyMirror(
  deps: MirrorDeps,
  live: LiveCharacter,
  id: number | null,
): LiveCharacter {
  if (mirrorId(live) === id) return live
  return commitCharacter(deps, live, setFamily(live.character, id))
}

/** 소속 행과 그 행이 가리키는 패거리 문서. */
export interface MembershipRead {
  readonly membership: FamilyMembership | null
  readonly family: Family | null
}

/** 소속 행과 그 패거리 문서를 읽는다. 아무것도 고치지 않는다. */
export async function readMembership(
  store: FamilyStore,
  characterId: string,
): Promise<MembershipRead> {
  const membership = await store.findMembership(characterId)
  const family = membership === null ? null : await store.getFamily(membership.familyId)
  return { membership, family }
}

/** 소속 행과 문서로 판정 입력을 만든다. 행도 거울도 고치지 않는다. */
export async function readStanding(
  store: FamilyStore,
  character: Pick<Character, '_id' | 'name'>,
): Promise<FamilyStanding> {
  const { membership, family } = await readMembership(store, character._id)
  return familyStanding(character, membership, family)
}

export interface ReconciledActor {
  /** 정리를 적용한 라이브 엔트리. */
  readonly live: LiveCharacter
  readonly standing: FamilyStanding
}

/** 읽는 동안 소속 판이 바뀌었을 때 소속을 읽는 최대 횟수. */
export const MAX_MEMBERSHIP_READS = 5

/** 최대 횟수까지 읽어도 소속 판이 계속 바뀌었다는 오류. */
export const unstableMembership = (characterId: string): Error =>
  new Error(`소속을 ${MAX_MEMBERSHIP_READS}번 읽는 동안 계속 바뀌었다: ${characterId}`)

/**
 * 소속 문서로 캐릭터 거울을 다시 맞춘다 — 소속 판 기억 → 읽기 → 해체된 소속 행 삭제 → 라이브와 판 재조회 →
 * 적용(family-membership-hardening 스펙 §3.2). 재조회부터 적용까지는 같은 동기 구간이다. 그 사이 나갔거나
 * `isCurrent`가 거짓이면 적용하지 않고 `undefined`다.
 *
 * 해체된 행을 지우기 직전에도 `isCurrent`를 본다. 거짓이면 지우지 않고 `undefined`다 — 늦게 돌아온 정리가 그 사이
 * 같은 번호로 새로 만든 패거리의 행을 지우지 않게 한다(family-sweep-recovery 스펙 §3.1). 접속은 보지 않으므로
 * 읽는 동안 나간 사람의 해체된 행은 지운다.
 *
 * 판이 바뀌었으면 읽은 소속이 낡았을 수 있어 거울을 건드리지 않고 다시 읽는다. 꺼진 거울의 추방이나 켜진 거울의
 * 탈퇴 되돌리기처럼 거울에 흔적이 없는 쓰기도 판에는 남는다. 해체된 행을 여기서 지웠을 때도 판이 올라 한 번 더
 * 읽는다. `MAX_MEMBERSHIP_READS`번 읽어도 판이 계속 바뀌면 거울을 그대로 두고 던진다.
 *
 * 적용할 때 시작 시점 배치의 미확인 표시를 지운다. 그 뒤 새로 배치됐으면 토큰이 달라 표시가 남는다.
 */
export async function reconcileActor(
  deps: MirrorDeps & Pick<FamilyHandlerDeps, 'store'>,
  characterId: string,
  isCurrent: () => boolean = () => true,
): Promise<ReconciledActor | undefined> {
  const { store, liveRegistry } = deps
  const { tracker } = store
  const placement = tracker.unverifiedTokenOf(characterId)
  const current = () => (isCurrent() ? liveRegistry.get(characterId) : undefined)
  let live = current()
  for (let reads = 0; live !== undefined && reads < MAX_MEMBERSHIP_READS; reads += 1) {
    const revision = tracker.revisionOf(characterId)
    const { membership, family } = await readMembership(store, characterId)
    const { mirror, dropMembership } = reconcileFamily(live.character, membership, family)
    if (membership !== null && dropMembership) {
      if (!isCurrent()) return undefined
      if (membership.status === 'member') await store.removeMember(characterId, membership.familyId)
      else await store.cancelApplication(characterId, membership.familyId)
    }
    live = current()
    if (live !== undefined && tracker.revisionOf(characterId) === revision) {
      const applied = applyMirror(deps, live, mirror?.id ?? null)
      if (placement !== undefined) tracker.clearUnverified(characterId, placement)
      return { live: applied, standing: familyStanding(applied.character, membership, family) }
    }
  }
  if (live === undefined) return undefined
  throw unstableMembership(characterId)
}
