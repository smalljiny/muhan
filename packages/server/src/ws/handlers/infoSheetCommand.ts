import {
  computeAc,
  resolveEffectiveHpMax,
  resolveEffectiveMpMax,
  type Character,
  type ClientCommand,
} from 'shared'
import type { InfoResultEvent } from 'shared/protocol'
import { composeCharacterFlags } from '../../character/flags.js'
import { buildStatContext } from '../../combat/buildStatContext.js'
import { HEALTH_MESSAGES, healthExpGauge, statusMarkers } from '../../info/statusSheet.js'
import { F_ISSET, PBLIND } from '../../world/hexFlags.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { InfoHandlerDeps } from '../infoDeps.js'
import type { HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'

/**
 * 정보 명령 건강(health, command4.c:30-108) — status-health-info-commands 스펙 §3.3.
 *
 * `infoCommand.ts`가 라이브·방 해석을 마친 뒤 action 분기에서 위임한다(계획 P2, `runWho` 선례).
 * deps에서 값을 모으는 부분(`runHealth`)과 모은 값으로 결과를 만드는 순수 조립 함수(`buildHealthResult`)를
 * 나눈다(계획 P3) — 서버 property 테스트가 조립 함수를 직접 부른다.
 *
 * 값 출처는 기존 모듈 하나씩이다(D8): hp·mp 최대치 `resolveEffective*Max`(잠력격발 +100), 방어력
 * `100 - computeAc(buildStatContext)`, 상태 표지·경험치 게이지 `info/statusSheet.ts`. 최면은 합성 flags가
 * 아니라 전투상태(`combatRegistry`)의 `charmedUntil`로 판정한다(D7). 마킹·rng·송신이 없다(상태 불변).
 *
 * 라우터 모듈과 `infoCommand.ts`를 import하지 않는다(순환 방지) — 명령 타입은 shared에서 직접 뽑는다.
 */

type HealthCommand = Extract<ClientCommand, { type: 'info:query'; action: 'health' }>
type HealthResult = Extract<InfoResultEvent, { action: 'health' }>

/** 자기 상태 화면(건강·정보)이 공유하는 값 묶음 — 정보는 무게·개수를 더해 쓴다. */
export interface StatusSheetSources {
  readonly character: Character
  /** `composeCharacterFlags(character, now)` 합성 flags. */
  readonly flags: string
  /** 전투상태 `charmedUntil`로 판정한 최면 여부(`statusMarkers`, P4). */
  readonly charmed: boolean
  readonly hpMax: number
  readonly mpMax: number
  /** `100 - computeAc` — 원본 `100 - armor`. */
  readonly defense: number
}

/** 라이브 캐릭터와 합성 flags에서 두 화면의 공통 값을 모은다. */
function gatherSheetSources(
  deps: InfoHandlerDeps,
  live: LiveCharacter,
  now: number,
  flags: string,
): StatusSheetSources {
  const { character } = live
  const charmedUntil = deps.combatRegistry.get(character._id)?.charmedUntil
  return {
    character,
    flags,
    charmed: statusMarkers(flags, charmedUntil, now).charmed,
    hpMax: resolveEffectiveHpMax(character, now),
    mpMax: resolveEffectiveMpMax(character, now),
    defense: 100 - computeAc(buildStatContext(live, flags)),
  }
}

/** 모은 값으로 건강 결과를 만든다(순수). 묘사는 영속 필드가 생길 때까지 빈 문자열이다(D5·D6). */
export function buildHealthResult(sources: StatusSheetSources): HealthResult {
  const { character, flags } = sources
  const gauge = healthExpGauge(character.class, character.level, character.experience)
  return {
    type: 'info:result',
    action: 'health',
    name: character.name,
    level: character.level,
    class: character.class,
    // flags 표지 넷은 statusMarkers로, 최면은 모을 때 판정한 값으로 덮는다.
    markers: { ...statusMarkers(flags, undefined, 0), charmed: sources.charmed },
    hpCurrent: character.hpCurrent,
    hpMax: sources.hpMax,
    mpCurrent: character.mpCurrent,
    mpMax: sources.mpMax,
    defense: sources.defense,
    expLabel: gauge.label,
    expValue: gauge.value,
    gold: character.gold,
    description: '',
  }
}

/** 건강 — 실명 → 값 모으기 → 결과 1건(원본 health, command4.c:30). */
export function runHealth(
  deps: InfoHandlerDeps,
  live: LiveCharacter,
  now: number,
  command: HealthCommand,
): HandlerResult {
  const flags = composeCharacterFlags(live.character, now)
  if (F_ISSET(flags, PBLIND)) return ruleRejected(HEALTH_MESSAGES.blind, command.id)
  return buildHealthResult(gatherSheetSources(deps, live, now, flags))
}
