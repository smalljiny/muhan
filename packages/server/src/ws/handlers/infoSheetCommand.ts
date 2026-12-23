import {
  computeAc,
  neededExpForDisplay,
  resolveEffectiveHpMax,
  resolveEffectiveMpMax,
  type Character,
  type ClientCommand,
  type StatKey,
} from 'shared'
import type { InfoResultEvent } from 'shared/protocol'
import { composeCharacterFlags } from '../../character/flags.js'
import { buildStatContext, proficiencyPercentOf } from '../../combat/buildStatContext.js'
import { effectiveStatFromFlags } from '../../combat/selfBuffModifiers.js'
import type { WeaponIndex } from '../../combat/weaponProficiency.js'
import {
  HEALTH_MESSAGES,
  activeEffectsFromFlags,
  alignmentBand,
  healthExpGauge,
  knownSpellNames,
  statusMarkers,
  type StatusMarkers,
} from '../../info/statusSheet.js'
import { carryState, purchaseInvCount } from '../../items/carryState.js'
import { mprofic } from '../../magic/mprofic.js'
import { questProgress } from '../../quest/quests.js'
import { F_ISSET, PBLIND, PCHAOS } from '../../world/hexFlags.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { InfoHandlerDeps } from '../infoDeps.js'
import type { HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'
import { emittedDescription, titleField } from '../../character/titleDescription.js'

/**
 * 정보 명령 건강(health, command4.c:30-108)·정보(info, command4.c:234-384) — status-health-info-commands 스펙 §3.3.
 *
 * `infoCommand.ts`가 라이브·방 해석을 마친 뒤 action 분기에서 위임한다(계획 P2, `runWho` 선례).
 * deps에서 값을 모으는 부분(`runHealth`·`runInfoSheet`)과 모은 값으로 결과를 만드는 순수 조립 함수
 * (`buildHealthResult`·`buildInfoSheetResult`)를 나눈다(계획 P3) — 서버 property 테스트가 조립 함수를 직접 부른다.
 * 값 묶음은 두 화면 공통(`StatusSheetSources`)과 정보 확장(`InfoSheetSources`, 무게·개수)으로 나눈다.
 *
 * 값 출처는 기존 모듈 하나씩이다(D8): hp·mp 최대치 `resolveEffective*Max`(잠력격발 +100), 방어력
 * `100 - computeAc(buildStatContext)`, 상태 표지·경험치 게이지 `info/statusSheet.ts`. 최면은 합성 flags가
 * 아니라 전투상태(`combatRegistry`)의 `charmedUntil`로 판정한다(D7). 정보는 무게 `carryState`, 개수 착용 수 +
 * `purchaseInvCount`, 능력치 `effectiveStatFromFlags`, 무기 숙련 `proficiencyPercentOf`, 주술 숙련 `mprofic`을
 * 더한다. 마킹·rng·송신이 없다(상태 불변).
 *
 * 라우터 모듈과 `infoCommand.ts`를 import하지 않는다(순환 방지) — 명령 타입은 shared에서 직접 뽑는다.
 */

type HealthCommand = Extract<ClientCommand, { type: 'info:query'; action: 'health' }>
type HealthResult = Extract<InfoResultEvent, { action: 'health' }>
type InfoSheetCommand = Extract<ClientCommand, { type: 'info:query'; action: 'info' }>
type InfoSheetResult = Extract<InfoResultEvent, { action: 'info' }>

/** 자기 상태 화면(건강·정보)이 공유하는 값 묶음 — 정보는 무게·개수를 더해 쓴다. */
export interface StatusSheetSources {
  readonly character: Character
  /** `composeCharacterFlags(character, now)` 합성 flags. */
  readonly flags: string
  /** 상태 표지 — flags 비트 넷과 전투상태 `charmedUntil`로 판정한 최면(`statusMarkers`, P4). */
  readonly markers: StatusMarkers
  readonly hpMax: number
  readonly mpMax: number
  /** `100 - computeAc` — 원본 `100 - armor`. */
  readonly defense: number
}

/** 정보 화면 값 묶음 — 공통 값에 소지 무게·개수를 더한다. */
export interface InfoSheetSources extends StatusSheetSources {
  /** `carryState(live, flags).weightCarried` — 원본 `weight_ply`(미착용 OWTLES 제외, 착용품 전부). */
  readonly weight: number
  /** 착용 수 + `purchaseInvCount` — 원본 착용 슬롯 수 + `count_inv(ply, -1)`(command4.c:258-260). */
  readonly itemCount: number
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
    markers: statusMarkers(flags, charmedUntil, now),
    hpMax: resolveEffectiveHpMax(character, now),
    mpMax: resolveEffectiveMpMax(character, now),
    defense: 100 - computeAc(buildStatContext(live, flags)),
  }
}

/** 모은 값으로 건강 결과를 만든다(순수). 묘사는 저장값을 송출 정규화해 싣는다(title-description-commands). */
export function buildHealthResult(sources: StatusSheetSources): HealthResult {
  const { character } = sources
  const gauge = healthExpGauge(character.class, character.level, character.experience)
  return {
    type: 'info:result',
    action: 'health',
    name: character.name,
    level: character.level,
    class: character.class,
    markers: sources.markers,
    hpCurrent: character.hpCurrent,
    hpMax: sources.hpMax,
    mpCurrent: character.mpCurrent,
    mpMax: sources.mpMax,
    defense: sources.defense,
    expLabel: gauge.label,
    expValue: gauge.value,
    gold: character.gold,
    description: emittedDescription(character),
    ...titleField(character),
  }
}

/** 모은 값으로 정보 결과를 만든다(순수). 남은 경험치는 초인도 목표치 식이다(command4.c:282-285). */
export function buildInfoSheetResult(sources: InfoSheetSources): InfoSheetResult {
  const { character, flags } = sources
  const [str, dex, con, int, pie] = character.stats
  const stat = (base: number, key: StatKey): number => effectiveStatFromFlags(base, key, flags)
  const weapon = (index: WeaponIndex): number => proficiencyPercentOf(character, index)
  const realm = (index: number): number => mprofic(character.class, character.realm, index)
  return {
    type: 'info:result',
    action: 'info',
    name: character.name,
    level: character.level,
    class: character.class,
    race: character.race,
    chaos: F_ISSET(flags, PCHAOS),
    alignmentBand: alignmentBand(character.alignment),
    // 힘·민첩·맷집·지식·신앙심 — 자기 강화 기술 가산을 더한 유효값(command4.c:278-281).
    stats: [
      stat(str, 'strength'),
      stat(dex, 'dexterity'),
      stat(con, 'constitution'),
      stat(int, 'intelligence'),
      stat(pie, 'piety'),
    ],
    hpCurrent: character.hpCurrent,
    hpMax: sources.hpMax,
    mpCurrent: character.mpCurrent,
    mpMax: sources.mpMax,
    experience: character.experience,
    expRemaining: Math.max(0, neededExpForDisplay(character.level) - character.experience),
    gold: character.gold,
    defense: sources.defense,
    weight: sources.weight,
    itemCount: sources.itemCount,
    // 도·검·봉·창·궁 — 전투와 같은 환산값(%)이다(command4.c:293-296).
    weaponProficiency: [weapon(0), weapon(1), weapon(2), weapon(3), weapon(4)],
    realmProficiency: [realm(1), realm(2), realm(3), realm(4)],
    spells: knownSpellNames(character.spells),
    effects: activeEffectsFromFlags(flags),
    questProgress: questProgress(character),
    // 라이브 값 그대로다 — 읽기 전에 정산하지 않아 누적 주기만큼 늦을 수 있다(원본도 같다).
    playedSeconds: character.playedSeconds ?? 0,
    ...titleField(character),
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

/** 정보 — 실명 검사 없이 값 모으기 → 결과 1건(원본 info·info_2, command4.c:234). */
export function runInfoSheet(
  deps: InfoHandlerDeps,
  live: LiveCharacter,
  now: number,
  // 명령 본문은 쓰지 않는다 — runHealth와 같은 시그니처(P2)를 지킨다.
  _command: InfoSheetCommand,
): HandlerResult {
  const flags = composeCharacterFlags(live.character, now)
  const worn = live.inventory.filter((item) => item.equipped).length
  return buildInfoSheetResult({
    ...gatherSheetSources(deps, live, now, flags),
    weight: carryState(live, flags).weightCarried,
    itemCount: worn + purchaseInvCount(live.inventory),
  })
}
