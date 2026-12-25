import { findWieldedPair, type EquippedPair } from '../items/equipStats.js'
import { pairObjects } from '../items/objectPairing.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import { BARE_HAND_INDEX, buildStatContext, proficiencyPercentOf } from './buildStatContext.js'
import { toPlayerCombatState, type PlayerCombatState, type WeaponDamage } from './playerState.js'
import { weaponIndexOf } from './weaponProficiency.js'

/**
 * LiveCharacter → PlayerCombatState 조립기 — 세션 액터의 라이브 상태에서 전투 입력을 파생한다.
 *
 * `liveCharacterRegistry`는 `combat/`을 import하지 않는다(그 모듈 JSDoc의 분리 결정). 그 반대
 * 방향인 이 모듈이 두 계층을 잇는 어댑터이며, **순수 함수**다 — 시각(`now`)·레지스트리·저장소를
 * 만지지 않고 입력만으로 결정된다. `flags` hex도 합성하지 않고 주입받는다(`toPlayerCombatState`의
 * 같은 규약을 그대로 잇는다 — 합성 주체는 연결 계층의 `composeCharacterFlags(character, now)`다).
 *
 * 산술은 하나도 담당하지 않는다. armor/thaco는 `toPlayerCombatState`가 stats-core resolver로
 * 파생하고(이 모듈은 그 resolver를 직접 부르지 않는다), 장비 기여(equipArmor·weaponAdjustment)는
 * `projectEquipStats`가 만든다. 이 모듈은 그 seam들의 입력을 조립할 뿐이다.
 *
 * ## 설계 결정 D1 — 자기 강화 기술 비트에서 가산을 고른다(class-self-buff-skills D3)
 *
 * `EffectiveStatContext`의 `effective*` 필드는 "base + 수정자 합성이 끝난 값"이다. 능력치를 수정하는
 * 항은 자기 강화 기술 다섯 개뿐이다 — 장비 변환(`projectEquipStats`)은 armor·명중 보정·숙련만 내놓고
 * 힘/민첩을 건드리지 않는다. 기술 효과는 `composeCharacterFlags`가 세운 비트(PHASTE·PPRAYD·PPOWER·
 * PSLAYE·PMEDIT)로 들어오고, `buildStatContext`·`toPlayerCombatState`가 `combat/selfBuffModifiers`로
 * 가산을 골라 합성한다(이 모듈은 시각을 읽지 않으므로 활성 판정 대신 비트를 읽는다). 비트가 없으면
 * base가 곧 effective다. 다른 능력치 수정 효과(마법·저주 장비)가 생기면 같은 합성 자리에 더한다.
 *
 * ## 알려진 divergence D2 — 종류가 4를 넘는 무기는 궁 숙련을 쓴다
 *
 * 누적값은 캐릭터 문서에만 있고 전투상태는 직업별 환산값(%)만 갖는다. 원본은 종류 6·7·8인 무기의
 * 피해에서 배열 밖을 읽고 명중에는 봉을 쓴다. 옮길 수 없는 동작이라 읽기와 쓰기를 모두 궁(4) 칸으로
 * 맞춘다(`weaponIndexOf`).
 */

/**
 * 재조립 시 넘겨줄 가변 상태 — 전투 중 in-place로 갱신되는 가변 필드다(차기 대기 `nextKickAt`은 있을 때만).
 *
 * 재조립(장비 교체·버프 만료로 armor/thaco가 바뀔 때)은 캐릭터 문서에서 값을 다시 읽으므로,
 * 진행 중인 전투의 현재 HP/MP와 공격 쿨다운·재시전 대기시간·매혹 목록이 조용히 되돌아간다. 그 가변 필드만
 * 넘겨 유지한다(D4). `nextCastAt`·`charmList`는 영속하지 않으므로 재조립을 건너 살아남는 유일한 경로가 이
 * carry다(#122 D6 — 시전 직후 영역 성장 반영이 재조립을 일으켜도 대기시간이 풀리지 않는다. 매혹 목록도
 * 같은 이유로 이혼대법 직후 되쓰기 재조립을 건너 유지된다). 플레이어 매혹 `charmedPlayers`·`charmedUntil`도
 * 영속하지 않아 재조립은 이 carry로 건넌다 — 사망 부활(`preparePlayerRevival`)도 이 carry로 재조립하므로 원본 `die()`
 * PLAYER 분기처럼 사망 뒤에도 남는다(creature.c:371-526은 PCHARM·매혹 목록을 지우지 않는다, 스펙 D12).
 * 세션 종결을 넘기는 것은 이 carry가 아니라 `combatTimerMemory`이고, 만료 시각만 잇는다(#426).
 */
export type CombatStateCarry = Pick<
  PlayerCombatState,
  | 'hpCurrent'
  | 'mpCurrent'
  | 'nextAttackAt'
  | 'nextCastAt'
  | 'charmList'
  | 'charmedPlayers'
  | 'charmedUntil'
  | 'nextKickAt'
  | 'nextTurnAt'
>

/**
 * 등록된 전투상태에서 넘겨줄 값을 뽑는다 — `CombatStateCarry` 필드 목록의 유일한 생산자다.
 *
 * 호출부가 `{ hpCurrent, mpCurrent, nextAttackAt, nextCastAt, charmList, ... }`를 손으로 적으면 넘겨줄 대상이
 * 늘 때 타입만 넓어지고 값은 조용히 빠진다(`assemblePlayerCombatState` 본문이 목록을 안 적는 것과 같은
 * 이유). 생산자를 여기 하나로 모아 타입과 값이 함께 움직이게 한다.
 *
 * 미등록(최초 조립) 분기는 호출부에 남긴다 — `undefined` 판정은 레지스트리 조회의 관심사다.
 */
export function toCarry(state: PlayerCombatState): CombatStateCarry {
  return {
    hpCurrent: state.hpCurrent,
    mpCurrent: state.mpCurrent,
    nextAttackAt: state.nextAttackAt,
    nextCastAt: state.nextCastAt,
    charmList: state.charmList,
    charmedPlayers: state.charmedPlayers,
    charmedUntil: state.charmedUntil,
    // 부재면 키를 만들지 않는다 — 기존 carry 결과·리터럴이 바뀌지 않는다(부재 = 0).
    ...(state.nextKickAt !== undefined && { nextKickAt: state.nextKickAt }),
    ...(state.nextTurnAt !== undefined && { nextTurnAt: state.nextTurnAt }),
  }
}

/**
 * WIELD 슬롯 착용 무기를 `WeaponDamage`로 해석한다. 미착용이면 `null`(맨손 분기).
 *
 * 착용 판정을 복제하지 않고 `findWieldedPair`에 위임한다 — `projectEquipStats`가 만드는
 * `weaponAdjustment`와 여기서 만드는 `weapon`이 **같은 아이템**을 설명해야 하고, 그 보장을
 * 주석이 아니라 공유 함수가 진다(근거는 `findWieldedPair` JSDoc).
 *
 * @param proficiency `buildStatContext`가 같은 무기로 낸 숙련 환산값(%).
 */
function resolveWieldedWeapon(
  paired: readonly EquippedPair[],
  proficiency: number,
): WeaponDamage | null {
  const wield = findWieldedPair(paired)
  if (wield === undefined) return null
  const { type, ndice, sdice, pdice, adjustment, flags } = wield.template
  const proficiencyIndex = weaponIndexOf(type)
  return { ndice, sdice, pdice, adjustment, proficiency, proficiencyIndex, flags }
}

/**
 * 라이브 캐릭터에서 전투상태를 조립한다. 입력을 변형하지 않고 새 객체를 반환한다.
 *
 * @param live 라이브 캐릭터 엔트리(캐릭터 문서 + 소유 아이템 인스턴스).
 * @param flags P-flag hex 스냅샷. 연결 계층이 `composeCharacterFlags(character, now)`로 합성해 주입한다.
 * @param carry 넘겨줄 가변 필드. 등록된 전투상태가 없으면 생략한다(캐릭터 문서 HP/MP + nextAttackAt·nextCastAt 0 +
 *   charmList·charmedPlayers 빈 배열 + charmedUntil 0).
 */
export function assemblePlayerCombatState(
  live: LiveCharacter,
  flags: string,
  carry?: CombatStateCarry,
): PlayerCombatState {
  const { character } = live
  const paired = pairObjects(live.inventory)
  // 장비 기여·능력치·PPROTE 조립은 소지 판정과 공유하는 buildStatContext가 단일 출처다.
  const effectiveContext = buildStatContext(live, flags)

  const state: PlayerCombatState = {
    ...toPlayerCombatState(
      character,
      effectiveContext,
      resolveWieldedWeapon(paired, effectiveContext.weaponProficiency),
      flags,
    ),
    bareHandProficiency: proficiencyPercentOf(character, BARE_HAND_INDEX),
  }
  // 필드 목록을 본문에 다시 적지 않는다 — CombatStateCarry가 넘겨줄 대상의 단일 출처이므로
  // 넘겨줄 필드가 늘어도 타입만 고치면 된다(본문에 나열하면 타입만 넓히고 값은 조용히 버려진다).
  return carry === undefined ? state : { ...state, ...carry }
}
