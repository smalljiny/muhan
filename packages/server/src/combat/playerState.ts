import { computeAc, computeThaco, type EffectiveStatContext, type Character } from 'shared'
import type { DiceSpec } from './dice.js'
import { effectiveStatFromFlags, selfBuffThacoDelta } from './selfBuffModifiers.js'
import type { WeaponIndex } from './weaponProficiency.js'

/**
 * 라이브 플레이어 전투상태 — 세션 액터의 매-라운드 전투 입력·가변 상태를 담는다(플랜 D2/T4.1).
 *
 * 플레이어는 방에서 인스턴스 생성되는 객체(CreatureInstance)가 아니라 세션 액터이므로 방 부착이 아닌
 * characterId-keyed 레지스트리(combatRegistry)로 관리한다. armor/thaco는 stats-core의
 * computeAc/computeThaco로 파생하며(재구현 금지), 무기 데미지 서술자는 중첩 `weapon`으로
 * 담아 `mdice(state.weapon, rng)`(DiceSpec 구조 호환)로 바로 소비한다.
 *
 * 가변 carve-out: coding-style immutability 원칙과 달리 이 객체는 **가변**이다. 전투 resolver가
 * hpCurrent/mpCurrent/nextAttackAt/nextCastAt/charmedUntil을 in-place로 차감·갱신하고
 * (charmList·charmedPlayers는 새 배열로 재대입), 몬스터 처치 성향 적립은 사망 seam이
 * alignment를, 무기 숙련 성장은 `ws/weaponGrowth.ts`가 환산값을, 도망의 숙련 손실은 `combat/proficiencySync.ts`가
 * 환산값과 realm(새 배열)을 in-place로 대입한다. 공격 도중 무기를 떨어뜨리면 weapon과 thaco에 새 값을 대입한다.
 * 레지스트리는 그 참조를 보유한다.
 * 조립 헬퍼(toPlayerCombatState)는 새 객체를 반환하지만(조립 자체는 불변), 반환 객체는 freeze하지
 * 않는다.
 */
export type PlayerCombatState = {
  readonly characterId: string
  /** 현재 HP — 전투가 in-place 차감(가변). */
  hpCurrent: number
  /** 현재 MP — 마법 소비가 in-place 차감(가변). */
  mpCurrent: number
  readonly level: number
  /** 클래스 인덱스(1-12) — 피해 분기(BARBARIAN/MAGE/CLERIC/INVINCIBLE)·PALADIN 성향 보정에 소비. */
  readonly class: number
  /** 유효 힘(effectiveContext.effectiveStrength) — 피해 `bonus[str]` 항에 bonusOf로 소비. */
  readonly effectiveStrength: number
  /**
   * 유효 지능 — magic 에픽(#84) Caster.intBonus의 소싱 입력(bonusOf로 사전 계산). effectiveStrength가
   * effectiveContext에서 오는 것과 달리 EffectiveStatContext에 intelligence 슬롯이 없어(shared zod
   * 스키마·context 타입 불변 제약) character.stats[3]에 flags의 참선(PMEDIT) 가산을 더해 소싱한다
   * (class-self-buff-skills D3). int-수정 장비는 아직 없다.
   */
  readonly effectiveIntelligence: number
  /** 파생 방어도(computeAc 결과). */
  readonly armor: number
  /**
   * 파생 THAC0(computeThaco 결과 + 살기충전 PSLAYE −3, 클램프 뒤 가산 — D5).
   * 가변 — 명중 판정(hitThreshold)이 타격마다 읽는다.
   */
  thaco: number
  /** 유효 민첩(effectiveContext.effectiveDexterity). */
  readonly dexterity: number
  /**
   * 주문 지식 비트마스크(Character.spells, uint8[16]=128비트). Caster.knows가 isKnown으로 읽는다.
   * 원작에서 플레이어도 creature 구조체(spells[16])를 가지므로 세션 액터에 그대로 이식한다.
   */
  readonly spells: readonly number[]
  /**
   * realm[4] 누적경험치(Character.realm) — Caster.realm으로 노출돼 mprofic 숙련 환산에 소비된다.
   * #85가 실 store를 잇기 전 #84 seam은 [0,0,0,0]이었다 — 이제 캐릭터 영속값을 실이식한다.
   * 도망의 숙련 손실은 재조립 없이 새 배열을 대입하므로 속성만 가변이고 배열 요소는 readonly다(`charmList` 선례).
   */
  realm: readonly number[]
  /**
   * 플레이어 상태 플래그 — creature flags와 동일한 hex string 바이트 배열(원작에서 플레이어도
   * creature 구조체). PBLIND=42·PFEARS=43은 비트 인덱스 >31이라 number bitfield로 표현 불가하므로
   * hex string이 기준이다. F_ISSET(flags, bit)로 판정한다.
   *
   * **조립 시점 스냅샷**이다 — 호출부가 `composeCharacterFlags(character, now)`로 합성한 hex를 그대로
   * 싣는다. readonly를 유지해 라운드 중 in-place mutation 경로를 두지 않는다(만료로 비트가 내려가야
   * 하면 재조립이 기준 경로다). 상태 플래그가 없는 플레이어는 빈 hex 또는 all-zero hex다.
   */
  readonly flags: string
  /**
   * 신앙심(piety) — 선공(#195) 표적 가중치의 입력. 오라클 능력치 튜플 순서
   * strength0·dexterity1·constitution2·intelligence3·piety4의 character.stats[4]에 flags의
   * 신원법(PPRAYD) 가산을 더해 소싱한다(effectiveIntelligence 선례, class-self-buff-skills D3).
   */
  readonly piety: number
  /** 성향 — PALADIN 보정·성향형 선공이 읽는다. 처치 적립이 사망 seam에서 in-place 대입(가변). */
  alignment: number
  /** 무기 데미지 서술자 — 미착용이면 null(맨손 분기). mdice(weapon)은 착용 시에만 소비. 가변. */
  weapon: WeaponDamage | null
  /**
   * 봉 숙련 환산값(%) — 맨손의 치명타 판정이 읽는다. 조립기가 늘 채우고, 없으면 0이다.
   * 타격 성장과 도망의 손실이 같은 객체에 대입한다(가변, `alignment` 선례).
   */
  bareHandProficiency?: number
  /**
   * LT_ATTCK 반격 쿨다운 게이트 — 다음 공격 도래 시각.
   * 몬스터 CreatureInstance.nextActionAt과 **구분되는 별도 필드**다(플레이어 세션 액터 타이머).
   * 세션이 끝난 뒤 다시 로그인하면 남은 만료 시각을 `combatTimerMemory`가 잇는다(#426).
   */
  nextAttackAt: number
  /**
   * LT_SPELL 재시전 대기시간 게이트 — 다음 시전이 허용되는 시각(초).
   *
   * 시전 성공(`hit`·`self`) 직후 `now + spellCooldownSeconds(class)`로 in-place 갱신한다(magic1.c:103-112).
   * `nextAttackAt`과 같이 **영속하지 않는다** — 캐릭터 문서에 대응 필드가 없고, 재조립 시 `toCarry`가
   * 등록 상태에서, 재로그인 시 `combatTimerMemory`가 이어받는다(#426). 이을 것이 없으면 0(즉시 시전 가능)이다.
   */
  nextCastAt: number
  /**
   * LT_KICK 차기 대기 — 다음 차기가 허용되는 시각(초). 부재 = 0(즉시 가능)이라 이을 것이 없으면 키를 두지 않는다.
   * `nextAttackAt`과 독립인 슬롯이다(command8.c:1232-1241·1304). `nextCastAt`과 같은 가변 carve-out이며
   * **영속하지 않고** 재조립 시 `toCarry`가, 재로그인 시 `combatTimerMemory`가 이어받는다(melee-attack-skills D17, #426).
   */
  nextKickAt?: number
  /**
   * LT_TURNS 대기(mtype.h:176) — 혈도봉쇄·독살포·방혼술·흡성대법 네 기술이 공유하는 슬롯이다(간격 20/15/30/30초).
   * 부재 = 0(즉시 가능)이라 이을 것이 없으면 키를 두지 않는다. `nextKickAt`과 같이 **영속하지 않고** 재조립 시
   * `toCarry`가, 재로그인 시 `combatTimerMemory`가 이어받는다(turn-cooldown-skills D8, #426).
   */
  nextTurnAt?: number
  /**
   * 매혹 목록 — 이 플레이어가 이혼대법으로 매혹한 몬스터 이름들(원본 `extr->charm`, magic8.c charm()의
   * `add_charm_crt`). 몬스터 라운드가 "그 몬스터를 매혹한 사람"인지 판정하는 데 쓴다.
   *
   * 가변 carve-out: `nextCastAt`과 같이 **필드 재대입은 가변**이고 배열 자체는 readonly다 — 갱신은
   * `combat/charmList.ts`의 순수 연산이 돌려준 새 배열을 대입한다. 원본 목록은 접속 단위라 **영속하지
   * 않는다** — 캐릭터 문서에 대응 필드가 없고, 재조립 시 `toCarry`가 등록 상태에서 이어받는다. 최초 조립은
   * `[]`다.
   */
  charmList: readonly string[]
  /**
   * 플레이어 매혹 목록 — 이 플레이어가 이혼대법으로 매혹한 **사람**의 characterId들(원본 `Ply[fd].extr`의
   * 매혹 목록, `add_charm_crt(대상, 시전자)` — 매혹한 사람이 매혹당한 사람을 담는다, creature.c:715-800).
   * 몬스터 이름 목록 `charmList`와 섞지 않는다(스펙 D12 — 동명 몬스터·사람 충돌, 몬스터 라운드 소비처 분리).
   *
   * 가변 carve-out: 필드 재대입만 가변이고 배열은 readonly다 — `combat/charmList.ts`의 `addPlayerCharm`·
   * `removePlayerCharm`이 돌려준 새 배열을 대입한다. **영속하지 않는다** — 재조립·사망 부활은 `toCarry`로
   * 이어받고, 재접속(carry 없는 최초 조립)은 `[]`다.
   */
  charmedPlayers: readonly string[]
  /**
   * 플레이어 매혹 만료 시각(절대 틱) — 원본 PCHARM + `LT_CHRMD`. 0이면 매혹 아님, `charmedUntil < now`면
   * 만료다(`statusEffects` 관례). 가변 carve-out(필드 재대입)이며 **영속하지 않는다**(스펙 D12) — 재조립·
   * 사망 부활은 `toCarry`로, 재로그인은 `combatTimerMemory`로 이어받는다(#426). 이을 것이 없으면 0이다.
   */
  charmedUntil: number
}

/**
 * 무기 데미지 서술자 — mdice가 읽는 DiceSpec(ndice/sdice/pdice)을 확장해 명중 보정·숙련도를 더한다.
 * `DiceSpec`을 명시적으로 확장해 mdice 소비 계약을 컴파일 시점에 고정한다(DiceSpec 필드 변경이
 * WeaponDamage에 자동 전파). 장비/무기 해석은 상위 입력(범위 밖) — 조립 헬퍼는 이 값을 그대로 이식한다.
 */
export type WeaponDamage = DiceSpec & {
  readonly adjustment: number
  /** 숙련 환산값(%) — 누적값은 캐릭터 문서에만 있다. 타격 성장과 도망의 손실이 같은 객체에 대입한다(가변). */
  proficiency: number
  /** `proficiency`를 읽은 숙련 칸. 조립기가 늘 채운다. */
  readonly proficiencyIndex?: WeaponIndex
  /**
   * 무기 object flags(hex string) — 크리/불발 판정용(OALCRT=42 자동 크리, OCURSE=22 낙하 제외).
   * 옵셔널(additive non-breaking) — 미지정이면 빈 hex로 취급해 어느 플래그도 세팅되지 않은 것과 동일.
   */
  readonly flags?: string
}

/**
 * Character + 유효 스탯 컨텍스트 + 무기 데미지 서술자를 라이브 PlayerCombatState로 조립한다.
 *
 * armor/thaco는 반드시 computeAc/computeThaco로 파생한다(재구현 금지 — stats-core 소비).
 * base 필드는 character에서, dexterity/effectiveStrength는 effectiveContext에서, 무기는 weaponDamage에서
 * 취한다(미착용이면 null 전달). 지식·신앙심과 THAC0 가산은 flags의 자기 강화 기술 비트에서 고른다.
 * alignment는 character.alignment를 그대로 싣고(required, 범위 -1000..1000
 * (스키마)), flags는 주입값을 그대로, nextAttackAt·nextCastAt은 초기값 0, charmList는 빈 배열.
 * 플레이어 매혹 charmedPlayers는 빈 배열, charmedUntil은 0.
 * 새 객체를 반환한다.
 *
 * @param flags P-flag hex 스냅샷. **호출부(연결 계층)가 `composeCharacterFlags(character, now)`를 계산해
 *   주입한다** — 이 헬퍼는 hex를 인자로만 받고 합성하지 않는다. 두 가지 이유다. ① `now` 의존성을 조립
 *   헬퍼 밖에 두면 헬퍼가 시간에 무관한 순수 매핑으로 남는다(debuffEffects가 절대 시각이 아니라 상대
 *   dur만 보고하는 선례와 동형이다). ② 의존 방향 규약 — `character/flags.ts` JSDoc이 기준이다.
 *   상태 플래그가 없으면 빈 hex(`''`)를 넘긴다.
 */
export function toPlayerCombatState(
  character: Character,
  effectiveContext: EffectiveStatContext,
  weaponDamage: WeaponDamage | null,
  flags: string,
): PlayerCombatState {
  return {
    characterId: character._id,
    hpCurrent: character.hpCurrent,
    mpCurrent: character.mpCurrent,
    level: character.level,
    class: character.class,
    effectiveStrength: effectiveContext.effectiveStrength,
    // 오라클 능력치 튜플 순서: strength0·dexterity1·constitution2·intelligence3·piety4.
    // 지식·신앙심은 컨텍스트 슬롯이 없어 flags의 자기 강화 기술 비트에서 가산을 직접 고른다(D3).
    effectiveIntelligence: effectiveStatFromFlags(character.stats[3], 'intelligence', flags),
    piety: effectiveStatFromFlags(character.stats[4], 'piety', flags),
    armor: computeAc(effectiveContext),
    // 살기충전 −3은 클램프 뒤에 더한다 — 원본은 compute_thaco가 끝난 thaco에서 뺀다(command9.c:357, D5).
    thaco: computeThaco(effectiveContext) + selfBuffThacoDelta(flags),
    dexterity: effectiveContext.effectiveDexterity,
    // v5 spell store 실이식 — Caster.knows/realm이 스텁([0,0,0,0]·knows=false) 대신 실값을 반영한다.
    spells: character.spells,
    realm: character.realm,
    flags,
    // alignment는 required, 범위 -1000..1000(스키마)이라 여기서 ?? 폴백·클램프를 두지 않는다.
    alignment: character.alignment,
    weapon: weaponDamage,
    nextAttackAt: 0,
    nextCastAt: 0,
    charmList: [],
    charmedPlayers: [],
    charmedUntil: 0,
  }
}
