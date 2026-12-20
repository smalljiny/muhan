import type { ClientCommand, ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { MALE } from '../../items/flags.js'
import { INFO_MESSAGES } from '../../info/messages.js'
import {
  findWhoTarget,
  isFoundByWhois,
  isListedInWho,
  isMarkedInWho,
  whoLayout,
} from '../../info/whoList.js'
import { F_ISSET, PBLIND } from '../../world/hexFlags.js'
import type { LiveCharacter, LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import type { InfoHandlerDeps } from '../infoDeps.js'
import { makeErrorEvent } from '../serverEvent.js'
import type { HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'

/**
 * 정보 명령 누구(who, command5.c:367)·사용자검색(whois, command5.c:503) — info-who-list 스펙 §3.2·§3.3.
 *
 * `infoCommand.ts`가 라이브·방 해석(계획 P2)을 마친 뒤 action 분기에서 위임한다. 판정은 `info/whoList.ts`
 * 순수 함수가 하고, 여기서는 라이브 레지스트리 전체를 진입 순으로 읽어 결과를 조립한다. 부수효과가 없다.
 *
 * - 누구: 관찰자 실명(PBLIND) → 거르기 전 전체 수로 배치 판정 → 엔트리마다 같은 `now`로 P-flag를 합성해
 *   가시성으로 거르고 (*) 표시·정수 코드를 싣는다.
 * - 사용자검색: 빈 인자 → 이름 찾기(ASCII 대소문자 무시, 계획 P4) → 가시성(계획 P3) → 한 명 상세.
 *
 * `infoCommand.ts`를 import하지 않는다(순환 방지) — 명령 타입은 shared에서 직접 뽑는다.
 */

type WhoCommand = Extract<ClientCommand, { type: 'info:query'; action: 'who' }>
type WhoisCommand = Extract<ClientCommand, { type: 'info:query'; action: 'whois' }>
type WhoPlayer = Extract<ServerEvent, { type: 'info:result'; action: 'who' }>['players'][number]

/**
 * 라이브 접속자 전체를 진입 순으로 읽는다. 없으면 undefined(조립 오류).
 *
 * `InfoHandlerDeps.liveRegistry`는 시전 묶음의 `Pick<LiveCharacterRegistry, 'get' | 'register'>`라 타입에
 * `list`가 없다. 프로덕션(`liveWorldWiring`의 `bundle.liveRegistry`)과 테스트 하네스 모두 실제 레지스트리
 * 인스턴스를 넘기므로 런타임에 `list`가 있다. 조립 모듈(`infoDeps.ts`·`commandRegistryDeps.ts`)을 바꾸지
 * 않으려고 여기서 확인 후 좁힌다. 병렬 토픽(info-look-target) 병합 뒤 `InfoHandlerDeps.liveRegistry`에
 * `list`를 넣으면 이 가드와 `registryUnavailable`을 지운다.
 */
function listLive(registry: object): readonly LiveCharacter[] | undefined {
  if (!('list' in registry) || typeof registry.list !== 'function') return undefined
  return (registry as Pick<LiveCharacterRegistry, 'list'>).list()
}

/** 레지스트리를 열람하지 못할 때의 조립 오류(`resolveLiveScope`와 같은 error{internal}). */
function registryUnavailable(correlationId: string | undefined): HandlerResult {
  return makeErrorEvent('internal', '라이브 접속자 목록을 읽을 수 없습니다', correlationId)
}

/** 누구 — 실명 → 배치 판정 → 가시성 거르기(원본 who, command5.c:367). */
export function runWho(
  deps: InfoHandlerDeps,
  live: LiveCharacter,
  now: number,
  command: WhoCommand,
): HandlerResult {
  const observerFlags = composeCharacterFlags(live.character, now)
  if (F_ISSET(observerFlags, PBLIND)) return ruleRejected(INFO_MESSAGES.whoBlind, command.id)
  const observer = { id: live.character._id, class: live.character.class, flags: observerFlags }
  const entries = listLive(deps.liveRegistry)
  if (entries === undefined) return registryUnavailable(command.id)
  // 배치는 거르기 전 전체 수로 정한다(c5:385-390).
  const layout = whoLayout(entries.length, command.long)
  const players: WhoPlayer[] = []
  for (const entry of entries) {
    const { character } = entry
    const flags = composeCharacterFlags(character, now)
    if (!isListedInWho(observer, { id: character._id, flags })) continue
    players.push({
      name: character.name,
      marked: isMarkedInWho(flags),
      level: character.level,
      class: character.class,
      race: character.race,
      familyId: character.family?.id ?? null,
    })
  }
  return { type: 'info:result', action: 'who', layout, players }
}

/** 사용자검색 — 빈 인자 → 이름 찾기 → 가시성 → 한 명 상세(원본 whois, command5.c:503). */
export function runWhois(
  deps: InfoHandlerDeps,
  live: LiveCharacter,
  now: number,
  command: WhoisCommand,
): HandlerResult {
  if (command.target === '') return ruleRejected(INFO_MESSAGES.whoisMissingTarget, command.id)
  const entries = listLive(deps.liveRegistry)
  if (entries === undefined) return registryUnavailable(command.id)
  const target = findWhoTarget(entries, command.target, (e) => e.character.name)
  if (target === undefined) return ruleRejected(INFO_MESSAGES.whoisNotFound, command.id)
  const observerFlags = composeCharacterFlags(live.character, now)
  const targetFlags = composeCharacterFlags(target.character, now)
  if (!isFoundByWhois(observerFlags, targetFlags)) {
    return ruleRejected(INFO_MESSAGES.whoisNotFound, command.id)
  }
  const { character } = target
  return {
    type: 'info:result',
    action: 'whois',
    name: character.name,
    // 원본은 PMALES 비트로 남·여를 가른다 — gender 1만 남자이고 2·없음은 여자다.
    gender: character.gender === MALE ? 'male' : 'female',
    level: character.level,
    class: character.class,
    race: character.race,
  }
}
