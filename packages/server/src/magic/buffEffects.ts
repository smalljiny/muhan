import { SELF_BUFF_SKILLS, SPELL_NO, isSelfBuffActive, isUpDmgActive, type Character } from 'shared'
import { hasFlag } from '../world/door.js'
import {
  F_SET,
  PRFIRE,
  PRMAGI,
  PRCOLD,
  PSSHLD,
  PBLESS,
  PPROTE,
  PINVIS,
  PLEVIT,
  PBRWAT,
  PDINVI,
  PDMAGI,
  PKNOWA,
  PFLYSP,
  PLIGHT,
  PUPDMG,
} from '../world/hexFlags.js'
import { RPMEXT } from '../world/roomFlags.js'
import { SELF_BUFF_FLAG } from '../combat/selfBuffModifiers.js'
import { isBuffActive, computeBuffDur, computeSpecialBuffDur, grantBuff, type BuffDurInput } from './spellDuration.js'
import type { Caster } from './caster.js'
import type { CastContext } from './castContext.js'
import type { SpellDispatch } from './dispatch.js'

/**
 * buffEffects — 버프 14종의 effect: 저항 4주문(magic5-7.c resist_fire/magic/cold·earth_shield)과 타이머
 * 10주문(buff·detect·fly·light).
 *
 * ## 범위 (저항 4주문 {SRFIRE, SRMAGI, SRCOLD, SSSHLD} + 타이머 10주문)
 * 각 effect는 대상(수혜 Character)의 buffs 필드에 `{until}`을 기록하고(G4 grantBuff 소비), 활성 버프를
 * P-flag hex로 변환한다(projectResistFlags·projectBuffFlags). SBRWAT(수생술)는 catalog family=buff라 저항
 * 4주문이 아니라 타이머 10주문에 속한다(결정 요약 #1 — 저항은 정확히 4주문).
 *
 * 라이브 호출처는 버프 실행 코어 `castBuff.ts`다. 모듈 로드 시 `registerResistBuffs`·`registerTimedBuffs`로
 * 전용 dispatch(14주문)를 채우고 핸들러를 꺼내 부른다.
 *
 * ## 저항 플래그 이중 표현 (statusEffects 변환 계약 승계)
 * 오라클은 저항을 두 곳에 쓴다: F_SET(crt, PRFIRE)(플래그) + lasttime[LT_RFIRE].interval(타이머). 이 포트의
 * Character에는 combat flags 필드가 없으므로(flags는 라이브 PlayerCombatState 담당), 타이머는 buffs `{until}`로
 * 영속하고 플래그는 projectResistFlags가 활성 버프에서 fresh hex로 변환한다 — combat/statusEffects.ts의
 * grant* + projectStatusFlags 계약을 그대로 승계한다. #84 저항 감산은 creature-only(MRMAGI intrinsic 비트)라
 * 플레이어 수혜자의 저항-read는 미연결(보류) — 이 모듈은 변환 인터페이스만 노출한다.
 *
 * ## dur = computeBuffDur (G4 표준 공식 소비, 마나·게이트는 호출부 담당)
 * until = ctx.now + computeBuffDur(spellNo, {intBonus, level, casterClass, gated, rpmext}). 마나·knowledge
 * 게이트는 게이트 ⑧이, spell_fail과 마나 차감은 castBuff가 담당하므로 effect는 마나를 소비하지 않는다 —
 * offensiveSpell이 데미지 전용이듯 이 모듈은 effect 전용이다.
 *
 * ## 영속 필드 — `buffs`·`upDmg`
 * 저항·타이머 버프는 `buffs`(`{until}`)에서, 잠력격발 PUPDMG(59)는 `upDmg`(`isUpDmgActive`)에서 파생한다
 * (projectBuffFlags, #249). `upDmg`는 주문이 아니라 명령 효과라 TIMED_BUFF_META에 넣지 않는다.
 *
 * ## 순수 함수·immutability
 * resistBuff는 입력 Character·buffs를 변형하지 않고 새 Character를 반환한다(grantBuff 위임). projectResistFlags는
 * ZERO_FLAGS에서 F_SET한 fresh hex를 반환한다(입력 불변).
 */

/** 8바이트(16자) 0 기반 flag hex. PSSHLD=38이 byte 4에 안착하도록 full-width에서 시작한다. */
const ZERO_FLAGS = '0000000000000000'

/**
 * resistBuff family 4주문 → 대응 저항 P-flag 비트(mtype.h에서 옮겨 적음):
 *   SRFIRE(22)→PRFIRE(30, magic5.c:607) · SRMAGI(24)→PRMAGI(32, magic6.c:49) ·
 *   SRCOLD(43)→PRCOLD(36, magic7.c:49) · SSSHLD(45)→PSSHLD(38, magic7.c:252).
 */
const RESIST_FLAG_BY_SPELL: ReadonlyMap<number, number> = new Map([
  [SPELL_NO.SRFIRE, PRFIRE],
  [SPELL_NO.SRMAGI, PRMAGI],
  [SPELL_NO.SRCOLD, PRCOLD],
  [SPELL_NO.SSSHLD, PSSHLD],
])

/**
 * resistBuff family 주문번호(등록 단일 출처). RESIST_FLAG_BY_SPELL 키에서 파생해 두 구조의 drift를
 * 차단한다(Map 삽입순서=등록순서). SBRWAT는 family=buff라 미포함(타이머 10주문 TIMED_BUFF_META).
 */
export const RESIST_SPELLS: readonly number[] = [...RESIST_FLAG_BY_SPELL.keys()]

/**
 * BuffEffectRequest — self/ally 대상 버프 effect 요청. 타이머 10주문(fly·light·detect 등 Character에
 * buffs를 기록하는 계열)도 이 셰이프를 쓴다. 디버프는 적 creature(CreatureInstance의
 * charmedUntil·MCHARM 등) 대상이라 Character 표현이 없어 offensive Combatant in-place 패러다임을 따르며
 * 이 셰이프를 쓰지 않는다.
 *   caster: dur 산출 입력(intBonus·level·class) 소스.
 *   target: 버프 수혜 Character(buffs 저장 대상).
 *   ctx: 시전 컨텍스트 중 핸들러가 읽는 now 틱·gated·room RPMEXT만(castBuff가 원장·사망 seam 없이 부른다).
 */
export interface BuffEffectRequest {
  readonly caster: Caster
  readonly target: Character
  readonly ctx: Pick<CastContext, 'now' | 'gated' | 'room'>
}

/** 버프 effect 핸들러 형태 — spellNo를 캡처하고 요청만 받아 새 Character를 반환한다. */
export type BuffEffectHandler = (req: BuffEffectRequest) => Character

/**
 * buffDurInput — BuffEffectRequest에서 dur 산출 입력(BuffDurInput)을 뽑는다. standardBuff·specialBuff
 * 공용. rpmext는 시전 방 RPMEXT 플래그로 판정한다(magic2-8.c `F_ISSET(parent_rom, RPMEXT)`).
 */
function buffDurInput(req: BuffEffectRequest): BuffDurInput {
  const { caster, ctx } = req
  return {
    intBonus: caster.intBonus,
    level: caster.level,
    casterClass: caster.class,
    gated: ctx.gated,
    rpmext: hasFlag(ctx.room.flags, RPMEXT),
  }
}

/**
 * standardBuff — A6 §6 **표준 공식** 버프 effect(computeBuffDur 소비). until = ctx.now + dur을 buffs에 기록한
 * 새 Character를 반환한다. resistBuff(4주문)·타이머 표준 버프/감지/fly 7주문이 공유한다 — 전부
 * `MAX(300, 1200+B*600) + 클래스/RPMEXT` 공식이라 dur 산출이 동일하다(BUFF_DUR_META 등록 주문 한정).
 */
export function standardBuff(req: BuffEffectRequest, spellNo: number): Character {
  const dur = computeBuffDur(spellNo, buffDurInput(req))
  return grantBuff(req.target, spellNo, req.ctx.now + dur)
}

/**
 * specialBuff — A6 §6 **표준 공식 예외** 버프 effect(computeSpecialBuffDur 소비, SINVIS/SLEVIT/SLIGHT).
 * until = ctx.now + dur을 buffs에 기록한 새 Character를 반환한다. invis/levit는 MAX(300) 하한 복원
 * (OpenQ #3-b), light는 스케일 공식 복원(OpenQ #3-a) — 결정은 computeSpecialBuffDur에 고정돼 있다.
 */
export function specialBuff(req: BuffEffectRequest, spellNo: number): Character {
  const dur = computeSpecialBuffDur(spellNo, buffDurInput(req))
  return grantBuff(req.target, spellNo, req.ctx.now + dur)
}

/**
 * resistBuff — 저항 버프 effect(기존 API 유지). standardBuff에 위임한다 — 저항 4주문도 A6 §6 표준
 * dur 공식을 쓰므로 별도 산술이 없다. 이 export는 buffEffects.test/G5 소비처 계약을 보존한다.
 */
export function resistBuff(req: BuffEffectRequest, spellNo: number): Character {
  return standardBuff(req, spellNo)
}

/**
 * projectResistFlags — 활성(만료 안 된) 저항 버프 → combat flag hex 뷰 변환(projectStatusFlags 승계).
 * 각 resistBuff 주문이 활성이면 대응 P-flag(PRFIRE/PRMAGI/PRCOLD/PSSHLD)를 세팅한다. 만료 버프는 제외한다.
 * 반환 hex는 F_ISSET로 읽을 수 있다(#84 저항 감산 소비 관용 무파괴).
 */
export function projectResistFlags(character: Character, now: number): string {
  let hex = ZERO_FLAGS
  for (const [spellNo, bit] of RESIST_FLAG_BY_SPELL) {
    if (isBuffActive(character, spellNo, now)) hex = F_SET(hex, bit)
  }
  return hex
}

/**
 * registerResistBuffs — resistBuff family 4주문을 자체 SpellDispatch 인스턴스에 등록한다(주문 계열별
 * dispatch 분리 패턴, offensiveDispatch 재사용 금지). castBuff가 모듈 로드 시 호출한다. RESIST_SPELLS(4종
 * 단일 출처)만 순회하므로 SBRWAT는 안착하지 않는다.
 */
export function registerResistBuffs(dispatch: SpellDispatch<BuffEffectHandler>): void {
  for (const spellNo of RESIST_SPELLS) {
    dispatch.register(spellNo, (req) => resistBuff(req, spellNo))
  }
}

// ══ 타이머 보유 비-offensive 10주문(buff+detect+fly+light) ═════════

/**
 * TimedBuffMeta — 타이머 10주문의 변환 P-flag 비트 + dur 종류. 이 Map 하나가 (1) projectBuffFlags 비트
 * (2) registerTimedBuffs 핸들러 선택 (3) TIMED_BUFF_SPELLS 파생 리스트의 **단일 출처**다 — resistBuff의
 * RESIST_FLAG_BY_SPELL 패턴을 승계해 세 파생 구조의 drift를 차단한다(저항 4주문에서 겪은 drift 교훈).
 *
 *   special=false: A6 §6 표준 공식(computeBuffDur, BUFF_DUR_META 등록) → standardBuff.
 *   special=true : 표준 공식 예외(computeSpecialBuffDur, OpenQ #3-a/#3-b) → specialBuff.
 */
interface TimedBuffMeta {
  /** 활성 버프가 변환하는 P-flag 비트(mtype.h에서 옮겨 적음, hexFlags.ts). */
  readonly flag: number
  /** true면 computeSpecialBuffDur(invis/levit/light), false면 computeBuffDur(표준 7주문). */
  readonly special: boolean
}

/**
 * TIMED_BUFF_META — 타이머 보유 10주문(결정 요약 #1: SBRWAT family=buff·SLIGHT family=utility 안착).
 * Map 삽입순서=등록순서. 표준 7 {SBLESS, SPROTE, SBRWAT, SDINVI, SDMAGI, SKNOWA, SFLYSP} +
 * 예외 3 {SINVIS, SLEVIT, SLIGHT}.
 */
const TIMED_BUFF_META: ReadonlyMap<number, TimedBuffMeta> = new Map([
  [SPELL_NO.SBLESS, { flag: PBLESS, special: false }],
  [SPELL_NO.SPROTE, { flag: PPROTE, special: false }],
  [SPELL_NO.SBRWAT, { flag: PBRWAT, special: false }],
  [SPELL_NO.SDINVI, { flag: PDINVI, special: false }],
  [SPELL_NO.SDMAGI, { flag: PDMAGI, special: false }],
  [SPELL_NO.SKNOWA, { flag: PKNOWA, special: false }],
  [SPELL_NO.SFLYSP, { flag: PFLYSP, special: false }],
  [SPELL_NO.SINVIS, { flag: PINVIS, special: true }],
  [SPELL_NO.SLEVIT, { flag: PLEVIT, special: true }],
  [SPELL_NO.SLIGHT, { flag: PLIGHT, special: true }],
])

/**
 * TIMED_BUFF_SPELLS — 타이머 10주문 번호(등록·커버리지 단일 출처). TIMED_BUFF_META 키에서 파생해
 * drift를 차단한다. 정확히 10주문이며 SBRWAT·SLIGHT를 포함한다.
 */
export const TIMED_BUFF_SPELLS: readonly number[] = [...TIMED_BUFF_META.keys()]

/**
 * projectBuffFlags — 활성(만료 안 된) 타이머 버프 → P-flag hex 변환(projectResistFlags 승계).
 * 각 주문이 활성이면 대응 P-flag(PBLESS/PPROTE/PINVIS/…)를 세팅한다. 만료 버프는 제외한다. 반환 hex는
 * F_ISSET로 읽을 수 있다(감지·비행·발광 등 라이브 상태 read 소비 관용 무파괴).
 * 활성 잠력격발(`upDmg`, `now <= until`)이면 PUPDMG(59)도 세팅한다(command9.c:235, #249).
 * 활성 자기 강화 기술(`selfBuffs`)마다 PHASTE·PPRAYD·PPOWER·PSLAYE·PMEDIT를 세팅한다(class-self-buff-skills D13).
 */
export function projectBuffFlags(character: Character, now: number): string {
  let hex = ZERO_FLAGS
  for (const [spellNo, meta] of TIMED_BUFF_META) {
    if (isBuffActive(character, spellNo, now)) hex = F_SET(hex, meta.flag)
  }
  if (isUpDmgActive(character, now)) hex = F_SET(hex, PUPDMG)
  for (const skill of SELF_BUFF_SKILLS) {
    if (isSelfBuffActive(character, skill, now)) hex = F_SET(hex, SELF_BUFF_FLAG[skill])
  }
  return hex
}

/**
 * registerTimedBuffs — 타이머 10주문을 buff-family SpellDispatch 인스턴스에 등록한다(주문 계열별 dispatch
 * 분리 패턴, offensive/debuff dispatch 재사용 금지). castBuff가 모듈 로드 시 호출한다. meta.special로
 * standardBuff·specialBuff 핸들러를 선택한다.
 * resistBuff family(4주문)와 핸들러 타입(BuffEffectHandler)이 같아 동일 dispatch 인스턴스에 공존 등록
 * 가능하다(registerResistBuffs와 함께 호출 → buff-family 단일 dispatch 14주문).
 */
export function registerTimedBuffs(dispatch: SpellDispatch<BuffEffectHandler>): void {
  for (const [spellNo, meta] of TIMED_BUFF_META) {
    const handler: BuffEffectHandler = meta.special
      ? (req) => specialBuff(req, spellNo)
      : (req) => standardBuff(req, spellNo)
    dispatch.register(spellNo, handler)
  }
}
