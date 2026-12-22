import { FINGER_TEXT, type Character, type FingerResultEvent } from 'shared'
import { findWhoTarget } from '../info/whoList.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { judgeFingerOffline, judgeFingerOnline, resolveLastSeenAt } from './fingerRules.js'
import type { FingerProfile, FingerStore } from './fingerStore.js'

/**
 * 사용자정보 조회 흐름(user-finger-lookup 스펙 §3.5 2단계, 원본 command11.c:409-466).
 *
 * ## 판정 순서
 * 접속 중 찾기(:409-410) → 없으면 저장소 프로필(:414-417) → 갈래별 판정 → 편지 줄(:457-466).
 * 저장소에서 찾은 캐릭터가 그 사이 접속했으면 라이브 엔트리로 접속 갈래를 탄다(D10).
 *
 * 결과는 돌려주기만 하고 송신은 핸들러가 한다. 저장소 오류는 잡지 않고 그대로 전파한다(로그·`internal`
 * 응답은 핸들러 몫).
 */

/** 조회 결과 — 보낼 이벤트 또는 거부 문구. */
export type FingerLookupResult =
  | { readonly kind: 'found'; readonly event: FingerResultEvent }
  | { readonly kind: 'rejected'; readonly message: string }

/** 조회 흐름이 읽는 라이브 레지스트리와 저장소. */
export interface FingerLookupDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'list'>
  readonly store: FingerStore
}

function rejected(message: string): FingerLookupResult {
  return { kind: 'rejected', message }
}

function found(
  target: Pick<FingerProfile, 'name' | 'race' | 'class'>,
  presence: FingerResultEvent['presence'],
  mail: FingerResultEvent['mail'],
): FingerLookupResult {
  const { name, race, class: classId } = target
  return {
    kind: 'found',
    event: { type: 'finger:result', name, race, class: classId, presence, mail },
  }
}

/** 편지 줄(:457-466) — 읽은 편지 갈래(:463-464)는 읽음 기록이 없어 옮기지 않는다(D7). */
async function mailLine(store: FingerStore, targetId: string): Promise<FingerResultEvent['mail']> {
  const at = await store.latestMailAt(targetId)
  return at === null ? { kind: 'none' } : { kind: 'arrived', at }
}

/** 접속 갈래(:439-454). 위장은 직전 접속 시각만 보이고 편지를 조회하지 않는다(D8). */
async function lookupOnline(
  store: FingerStore,
  viewerClass: number,
  target: Character,
): Promise<FingerLookupResult> {
  const verdict = judgeFingerOnline(viewerClass, target)
  if (verdict === 'forbidden') return rejected(FINGER_TEXT.forbidden)
  if (verdict === 'disguise') {
    return found(target, { kind: 'offline', lastSeenAt: resolveLastSeenAt(target) }, null)
  }
  return found(target, { kind: 'online' }, await mailLine(store, target._id))
}

/** 비접속 갈래(:419-432). */
async function lookupOffline(
  store: FingerStore,
  viewerClass: number,
  target: FingerProfile,
): Promise<FingerLookupResult> {
  if (judgeFingerOffline(viewerClass, target.class) === 'forbidden') {
    return rejected(FINGER_TEXT.forbidden)
  }
  const presence = { kind: 'offline', lastSeenAt: resolveLastSeenAt(target) } as const
  return found(target, presence, await mailLine(store, target._id))
}

/** 이름으로 한 사람을 조회한다. 관찰자 라이브가 없으면(세션 종료) `undefined`다. */
export async function lookupFinger(
  deps: FingerLookupDeps,
  viewerId: string,
  name: string,
): Promise<FingerLookupResult | undefined> {
  const { liveRegistry, store } = deps
  const viewer = liveRegistry.get(viewerId)
  if (viewer === undefined) return undefined
  const viewerClass = viewer.character.class

  const online = findWhoTarget(liveRegistry.list(), name, (entry) => entry.character.name)
  if (online !== undefined) return lookupOnline(store, viewerClass, online.character)

  const profile = await store.findProfileByName(name)
  if (profile === null) return rejected(FINGER_TEXT.noSuchUser)
  const entered = liveRegistry.get(profile._id)
  return entered === undefined
    ? lookupOffline(store, viewerClass, profile)
    : lookupOnline(store, viewerClass, entered.character)
}
