import type { Character } from 'shared'
import { setFamily } from '../../character/personalityFlags.js'
import {
  familyStanding,
  reconcileFamily,
  type FamilyStanding,
} from '../../family/familyReconcile.js'
import type { FamilyStore } from '../../family/familyStore.js'
import { findWhoTarget, foldAscii } from '../../info/whoList.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import type { FamilyHandlerDeps } from '../familyDeps.js'

/** 소속 정리와 거울 갱신 — 패거리 명령 핸들러와 접속 정리가 함께 쓴다(family-guild-membership 스펙 §3.4). */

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

/** 소속 행과 그 패거리 문서를 읽는다. 아무것도 고치지 않는다. */
async function readMembership(store: FamilyStore, characterId: string) {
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

/**
 * 소속 문서로 캐릭터 거울을 다시 맞춘다 — 읽기 → 해체된 소속 행 삭제 → 라이브 재조회 → 적용. 재조회부터
 * 적용까지는 같은 동기 구간이다. 그 사이 나갔거나 `isCurrent`가 거짓이면 적용하지 않고 `undefined`다.
 *
 * 다른 레인(허가·추방)이 읽는 동안 거울을 바꿨으면 읽은 행이 낡았을 수 있어 다시 읽는다. 꺼진 거울에는
 * 추방·되돌리기가 흔적을 남기지 않으므로, 꺼진 거울을 켰을 때도 다시 읽어 확인한다. 켠 뒤의 추방은 거울을
 * 끄므로 남는 틈이 없다.
 */
export async function reconcileActor(
  deps: MirrorDeps & Pick<FamilyHandlerDeps, 'store'>,
  characterId: string,
  isCurrent: () => boolean = () => true,
): Promise<ReconciledActor | undefined> {
  const { store, liveRegistry } = deps
  const current = () => (isCurrent() ? liveRegistry.get(characterId) : undefined)
  let live = current()
  while (live !== undefined) {
    const { membership, family } = await readMembership(store, characterId)
    const { mirror, dropMembership } = reconcileFamily(live.character, membership, family)
    if (membership !== null && dropMembership) {
      if (membership.status === 'member') await store.removeMember(characterId, membership.familyId)
      else await store.cancelApplication(characterId, membership.familyId)
    }
    const latest = current()
    if (latest === undefined || mirrorId(latest) !== mirrorId(live)) {
      live = latest
      continue
    }
    const applied = applyMirror(deps, latest, mirror?.id ?? null)
    if (mirrorId(latest) !== null || mirrorId(applied) === null) {
      return { live: applied, standing: familyStanding(latest.character, membership, family) }
    }
    live = applied
  }
  return undefined
}
