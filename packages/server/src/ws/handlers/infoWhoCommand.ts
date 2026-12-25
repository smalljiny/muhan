import { ageFromPlayedSeconds, type ClientCommand, type ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { toShownFamilyName } from '../../family/familyName.js'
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
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { InfoHandlerDeps } from '../infoDeps.js'
import type { HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'
import { titleField } from '../../character/titleDescription.js'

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
type WhoResult = Extract<ServerEvent, { type: 'info:result'; action: 'who' }>
type WhoPlayer = WhoResult['players'][number]

/** 전쟁 중인 두 패거리(command5.c:489-491). 전쟁이 아니면 키를 싣지 않는다. */
function warField({ familyWar }: InfoHandlerDeps): Pick<WhoResult, 'war'> {
  const status = familyWar?.current()
  if (status?.kind !== 'war') return {}
  const { accepter, challenger } = status
  return {
    war: { first: toShownFamilyName(accepter.name), second: toShownFamilyName(challenger.name) },
  }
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
  const entries = deps.liveRegistry.list()
  // 배치는 거르기 전 전체 수로 정한다(c5:385-390).
  const layout = whoLayout(entries.length, command.long)
  const players: WhoPlayer[] = []
  for (const entry of entries) {
    const { character } = entry
    const flags = composeCharacterFlags(character, now)
    if (!isListedInWho(observer, { id: character._id, flags })) continue
    const family = deps.familyDirectory?.get(character.family?.id)
    players.push({
      name: character.name,
      marked: isMarkedInWho(flags),
      level: character.level,
      class: character.class,
      race: character.race,
      familyId: character.family?.id ?? null,
      familyName: family === undefined ? null : toShownFamilyName(family.name),
      ...titleField(character),
    })
  }
  return { type: 'info:result', action: 'who', layout, players, ...warField(deps) }
}

/** 사용자검색 — 빈 인자 → 이름 찾기 → 가시성 → 한 명 상세(원본 whois, command5.c:503). */
export function runWhois(
  deps: InfoHandlerDeps,
  live: LiveCharacter,
  now: number,
  command: WhoisCommand,
): HandlerResult {
  if (command.target === '') return ruleRejected(INFO_MESSAGES.whoisMissingTarget, command.id)
  const target = findWhoTarget(deps.liveRegistry.list(), command.target, (e) => e.character.name)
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
    age: ageFromPlayedSeconds(character.playedSeconds),
    ...titleField(character),
  }
}
