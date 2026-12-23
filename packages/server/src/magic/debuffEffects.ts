import { SPELL_NO } from 'shared'
import { dice, mdice, type DiceSpec } from '../combat/dice.js'
import type { Combatant } from '../combat/combatant.js'
import {
  F_ISSET,
  MPERMT,
  MNOCHA,
  MRMAGI,
  MRBEFD,
  MFEARS,
  MSILNC,
  MBLIND,
  MCHARM,
  MBEFUD,
  PRMAGI,
} from '../world/hexFlags.js'
import type { Caster } from './caster.js'
import type { CastContext } from './castContext.js'
import type { SpellDispatch } from './dispatch.js'
import { computeDebuffDur } from './spellDuration.js'

/**
 * debuffEffects — G6 디버프 effect 6주문(fear/silence/charm/befuddle/blind/drain_exp,
 * magic3.c befuddle·magic7.c drain_exp·magic8.c blind/fear/silence/charm).
 *
 * ## 대상 = 적 creature (Combatant), offensiveSpell 패러다임 (HANDOFF A)
 * 디버프는 charm/befuddle/silence/blind/fear가 **적 CreatureInstance** 상태(MCHARM/MFEARS/… 플래그,
 * charmedUntil/befuddledUntil 타이머)에 안착한다 — 매혹된 몬스터엔 Character 표현이 없다. 따라서 이
 * 모듈은 buffEffects.ts의 Character-return BuffEffectRequest가 아니라 offensiveSpell의
 * OffensiveSpellRequest(target=Combatant) 셰이프를 미러링한다.
 *
 * ## pure-report DebuffOutcome (defer-write seam, realmGrowth 선례)
 * 핸들러는 순수 함수다 — target creature를 변형하지 않고 DebuffOutcome을 반환한다. 실 write
 * (instance.charmedUntil/befuddledUntil = now+dur, flags F_SET, experience -= loss)는 `castDebuff.ts`의
 * `applyDebuffToCreature`가 쓴다(offensiveSpell.realmGrowth가 성장량만 보고하고 realm write를 보류하는 것과
 * 동형). 근거: fear/silence/blind는 CreatureInstance에 대응 타이머 필드가 없고(charmedUntil/befuddledUntil만
 * 존재), 실행 코어(`castDebuff`)가 spell_fail 실패 때 결과를 버려도 상태가 남지 않아야 한다.
 * dur은 **상대 초**로 보고한다(ctx.now 비의존 — `applyDebuffToCreature`가 now+dur을 계산).
 *
 * ## dur 모델
 *   - fear/silence/charm: computeDebuffDur(G4, Story 5) 소비. 대상 MRMAGI면 함수 내부에서 dur/2
 *     (A6 §7 PRMAGI→dur/2, magic8.c). CAST silence는 3600 고정(굴림·int 항 없음). 두루마리·막대 식은
 *     `computeDebuffDur`가 `ctx.delivery`로 가른다(T6.1, magic8.c:328-335·466-473·688-694).
 *   - befuddle: computeDebuffDur가 SBEFUD에 throw하므로 **별도 계산**(HANDOFF B, magic3.c:766-778).
 *     CAST dur = bonus[int] + dice(2,6,0), 비CAST dur = dice(2,5,0); 대상 MRMAGI||MRBEFD면 dur=3(단축),
 *     아니면 MAX(5,dur).
 *     이 shortening 모델이 befuddle의 "저항 반영"이다(dur/2가 아님).
 *   - blind: dur 미부여(OpenQ #3-b — magic8.c의 dur 변수 선언·미사용 = 개안술 전까지 영구 실명).
 *     포팅 원칙(동작 충실 재현)에 따라 원본 충실(영구=타이머 없음)을 택한다. 결정을 이 주석·테스트로 고정.
 *   - drain_exp: 즉발(타이머·플래그 없음). CAST expLoss = MIN(dice(L4,L4,1)*30, 대상 exp),
 *     L4=trunc((lvl+3)/4). 막대는 MIN(mdice(아이템 주사위), 대상 exp)(magic7.c:481-482·507).
 *
 * ## 반탄·면역 (Completion Criterion 3·4)
 *   - charm: caster.level < target.level(엄격 <) 또는 MNOCHA면 완전 반탄(applied=false, 효과 미부여,
 *     magic8.c:751). 동레벨은 성공.
 *   - fear: 대상 MPERMT면 완전 면역(applied=false, magic8.c:388).
 *
 * ## 범위 밖 (deferred — offensiveSpell의 "effect는 재게이트 안 함" 분리 승계)
 *   - MUNKIL 차단(5개 오라클 함수 공통) → `DEBUFF_CAST_RULES`·`debuffCastGates.ts`가 담당.
 *   - caster-class 게이트(silence/blind class<SUB_DM·drain_exp class<DM) → `DEBUFF_CAST_RULES`·
 *     `debuffCastGates.ts`가 담당.
 *   - drain_exp lower_prof(숙련 하향) → 사람 대상은 `debuffPlayerEffects.ts`의 `applyDebuffToPlayer`가 적용한다.
 *     몬스터 대상은 옮기지 않았다(`castDebuff.ts`의 `applyDebuffToCreature`).
 *   - befuddle 몬스터 2차 봉쇄(LT_SPELL=MIN(9,dur)) → 몬스터 crt_spell이 읽지 않아 쓰지 않는다.
 *
 * ## 사람 대상 (pvp-spell-debuff-opening 스펙 §3.3 표)
 * 원본 여섯 함수의 `type == PLAYER` 분기를 이식한다. 결과는 몬스터와 같은 pure-report지만 `flag`를 싣지 않는다
 * (사람 상태 반영은 `debuffPlayerEffects.ts`의 `applyDebuffToPlayer`가 주문 종류로 고른다).
 *   - 저항: 피해자 PRMAGI(`target.flags`, 합성 P-flag)가 몬스터 MRMAGI 자리를 대신한다. 혼동은 PRMAGI면 dur = 3
 *     (MRBEFD는 몬스터 전용, magic3.c:772-774), 공포·봉합구·이혼대법은 dur/2(magic8.c:395-397·:529·:745-746).
 *   - 공포 MPERMT 면역은 몬스터 전용이다(magic8.c:390 `type != PLAYER`).
 *   - 이혼대법 반탄은 `시전자 level < 피해자 level`만 본다(magic8.c:748). 원본은 사람에게도 `F_ISSET(crt, MNOCHA)`를
 *     읽는데, 사람에게는 비트 62가 SUICD(자살신청, mtype.h:407)로 겹친다. 포트는 SUICD를 소프트 삭제로 대체해 그
 *     비트가 없으므로 이 판정을 의도적으로 뺀다(스펙 §3.3 표).
 *   - 백치술 손실량은 `min(loss, 피해자 experience)`(magic7.c:507)다. 사람 경험치는 전투상태에 없어 요청의
 *     `targetExperience`로 받는다 — 없으면 호출부 배선 오류라 던진다.
 */

/**
 * DebuffOutcome — pure-report. 선택 필드 존재로 자기표현한다:
 *   - applied=false: 반탄/면역(효과 미부여).
 *   - flag: 부여할 몬스터 효과 플래그 비트(fear/silence/charm/befuddle/blind). drain_exp·사람 대상은 없음.
 *   - dur: 타이머 상대 초(fear/silence/charm/befuddle). blind/drain_exp는 없음(타이머 미부여).
 *   - expLoss: drain_exp 경험치 감소량(그 외 없음).
 */
export interface DebuffOutcome {
  readonly applied: boolean
  readonly flag?: number
  readonly dur?: number
  readonly expLoss?: number
}

/**
 * 디버프 effect 컨텍스트 — 굴림 seam·전달 경로, 그리고 막대 백치술의 아이템 주사위(`mdice(obj)`, magic7.c:481-482).
 * `itemDice`는 아이템 사용 명령이 담긴 아이템의 ndice·sdice·pdice를 싣는다. CAST는 쓰지 않는다.
 */
export type DebuffEffectContext = Pick<CastContext, 'rng' | 'delivery'> & {
  readonly itemDice?: DiceSpec
}

/** 디버프 effect 요청 — offensiveSpell 미러(caster=dur/loss 입력·target=Combatant creature·ctx=굴림 seam). */
export interface DebuffEffectRequest {
  readonly caster: Caster
  readonly target: Combatant
  readonly ctx: DebuffEffectContext
  /** 사람 대상 백치술의 피해자 경험치(magic7.c:507 MIN 상한). 전투상태에 경험치가 없어 호출부가 문서에서 싣는다. */
  readonly targetExperience?: number
}

/** 디버프 effect 핸들러 형태 — spellNo를 캡처하고 요청만 받아 DebuffOutcome을 반환한다. */
export type DebuffEffectHandler = (req: DebuffEffectRequest) => DebuffOutcome

/** 미부여 결과 — 반탄/면역 공용. */
const NOT_APPLIED: DebuffOutcome = { applied: false }

/**
 * 대상이 마법저항을 보유하는지 — 사람은 PRMAGI, 몬스터는 MRMAGI(computeDebuffDur의 dur/2 게이트 입력,
 * magic8.c:395-397·:529·:745-746).
 */
function targetHasPrmagi(target: Combatant): boolean {
  if (target.kind === 'player') return F_ISSET(target.flags, PRMAGI)
  return F_ISSET(target.instance.flags, MRMAGI)
}

/**
 * stdDebuffDur — fear/silence/charm 공통 dur 산출(A6 §7 표준 디버프 공식, MRMAGI면 함수 내부 dur/2).
 * 세 핸들러의 computeDebuffDur 호출 boilerplate를 묶는다. befuddle(shortening)·blind(타이머 없음)·
 * drain_exp(즉발)는 별도 dur 경로라 이 헬퍼를 쓰지 않는다.
 *
 * 호출자는 roll-then-guard 순서를 지켜 이 헬퍼를 MPERMT/level/MNOCHA 가드보다 **앞에서** 호출한다 —
 * 오라클이 dur mrand를 반탄/면역 판정 前 최상단에서 소비하기 때문이다.
 */
function stdDebuffDur(req: DebuffEffectRequest, spellNo: number): number {
  return computeDebuffDur(
    spellNo,
    {
      intBonus: req.caster.intBonus,
      targetHasPrmagi: targetHasPrmagi(req.target),
      delivery: req.ctx.delivery,
    },
    req.ctx.rng,
  )
}

/**
 * fear — SFEARS dur(MRMAGI면 함수 내부 dur/2) + MFEARS 플래그. 대상 MPERMT면 완전 면역(applied=false).
 *
 * ## 굴림 순서 (roll-then-guard, magic8.c + offensiveSpell 선례)
 * 오라클은 `dur = 600 + mrand(1,30)*10 + …`을 함수 최상단에서 **무조건** 굴린다(대상 판정·MPERMT 면역
 * 前). 즉 MPERMT 면역이어도 mrand 굴림은 소비된다. 이 포트도 dur을 먼저 굴린 뒤 MPERMT 가드를 적용해
 * 굴림 소비 수를 오라클과 일치시킨다 — offensiveSpell의 dice→(hp<1 no-op) roll-then-guard와 동형.
 */
function fearEffect(req: DebuffEffectRequest): DebuffOutcome {
  const { target } = req
  const dur = stdDebuffDur(req, SPELL_NO.SFEARS)
  // 사람은 MPERMT 면역이 없다(magic8.c:390 `type != PLAYER`).
  if (target.kind === 'player') return { applied: true, dur }
  if (F_ISSET(target.instance.flags, MPERMT)) return NOT_APPLIED
  return { applied: true, flag: MFEARS, dur }
}

/** silence — SSILNC dur(3600 고정·MRMAGI면 dur/2) + MSILNC 플래그. */
function silenceEffect(req: DebuffEffectRequest): DebuffOutcome {
  const dur = stdDebuffDur(req, SPELL_NO.SSILNC)
  if (req.target.kind === 'player') return { applied: true, dur }
  return { applied: true, flag: MSILNC, dur }
}

/**
 * charm — caster.level<target.level(엄격 <) 또는 MNOCHA면 완전 반탄, 아니면 SCHARM dur + MCHARM 플래그.
 *
 * ## 굴림 순서 (roll-then-guard, magic8.c + offensiveSpell 선례)
 * 오라클은 `dur = 300 + mrand(1,30)*10 + …`을 반탄 판정 前 최상단에서 굴린다 — 반탄되어도 mrand 굴림은
 * 소비된다. fear와 동일하게 dur을 먼저 굴린 뒤 반탄 가드를 적용해 굴림 소비 수를 오라클과 일치시킨다.
 */
function charmEffect(req: DebuffEffectRequest): DebuffOutcome {
  const { caster, target } = req
  const dur = stdDebuffDur(req, SPELL_NO.SCHARM)
  // 사람은 레벨만 본다(magic8.c:748, 스펙 §3.3 표).
  if (target.kind === 'player') {
    return caster.level < target.state.level ? NOT_APPLIED : { applied: true, dur }
  }
  if (caster.level < target.instance.level || F_ISSET(target.instance.flags, MNOCHA)) {
    return NOT_APPLIED
  }
  return { applied: true, flag: MCHARM, dur }
}

/**
 * befuddle — HANDOFF B shortening 모델(computeDebuffDur 미사용, magic3.c:766-778).
 * CAST dur = bonus[int] + dice(2,6,0), 비CAST dur = dice(2,5,0)(magic3.c:766-770, 지능 항 없음); dice는 저항
 * 여부와 무관하게 굴린다. 대상 MRMAGI||MRBEFD면 dur=3(단축), 아니면 dur=MAX(5,dur) — 둘 다 경로 무관이다.
 * MBEFUD 플래그 부여.
 */
function befuddleEffect(req: DebuffEffectRequest): DebuffOutcome {
  const { caster, target, ctx } = req
  const rolled =
    ctx.delivery === 'cast' ? caster.intBonus + dice(2, 6, 0, ctx.rng) : dice(2, 5, 0, ctx.rng)
  // 사람은 PRMAGI만, 몬스터는 MRMAGI·MRBEFD가 단축 조건이다(magic3.c:772-774).
  const resists =
    target.kind === 'player'
      ? targetHasPrmagi(target)
      : F_ISSET(target.instance.flags, MRMAGI) || F_ISSET(target.instance.flags, MRBEFD)
  const dur = resists ? 3 : Math.max(5, rolled)
  if (target.kind === 'player') return { applied: true, dur }
  return { applied: true, flag: MBEFUD, dur }
}

/**
 * blind — MBLIND 플래그만 부여하고 타이머를 걸지 않는다(OpenQ #3-b, magic8.c dur 미사용).
 * 원본 충실: 개안술(rm_blind, Story 10)로 명시 해제하기 전까지 영구 실명. dur 필드 미부여.
 */
function blindEffect(req: DebuffEffectRequest): DebuffOutcome {
  if (req.target.kind === 'player') return { applied: true }
  return { applied: true, flag: MBLIND }
}

/**
 * drain_exp 원손실량 — 경로별 식(magic7.c:480-484).
 *   - CAST: dice(L4,L4,1)*30, L4=trunc((lvl+3)/4)
 *   - 막대(·물약): `mdice(obj)` = dice(ndice,sdice,pdice) — 아이템 주사위, 30배 없음. 물약은 타인 대상 분기에서
 *     "자신에게만" 거부라(:486-489) 몬스터 대상에 닿지 않는다.
 *   - 두루마리: 원본은 함수 앞에서 거부한다(:447-450, D11). 포트는 아이템 사전 게이트가 거부하므로 여기 닿으면
 *     프로그래밍 오류다.
 * 원본 zap은 ODDICE 플래그가 있을 때만 obj_ptr를 넘긴다(magic1.c:796-799) — 없으면 mdice가 쓰레기 포인터를 읽는다.
 * 포트는 명령 핸들러가 아이템 주사위를 넘기는 계약으로 두고, 빠지면 던진다.
 */
function drainExpLoss(req: DebuffEffectRequest): number {
  const { caster, ctx } = req
  switch (ctx.delivery) {
    case 'cast': {
      const l4 = Math.trunc((caster.level + 3) / 4)
      return dice(l4, l4, 1, ctx.rng) * 30
    }
    case 'scroll':
      throw new Error('백치술 두루마리는 아이템 사전 게이트가 거부한다(magic7.c:447-450)')
    case 'potion':
    case 'wand':
      if (ctx.itemDice === undefined) {
        throw new Error(`백치술 ${ctx.delivery} 경로에는 itemDice(아이템 주사위)가 필요하다`)
      }
      return mdice(ctx.itemDice, ctx.rng)
  }
}

/**
 * drain_exp — 즉발(타이머·플래그 없음). expLoss = MIN(원손실량, 대상 exp)(magic7.c:507). 원손실량은 경로별
 * (`drainExpLoss`). 대상 experience는 선택 필드라 ?? 0(offensiveSpell 선례). 실 experience write는
 * `applyDebuffToCreature`가 쓴다.
 */
function drainExpEffect(req: DebuffEffectRequest): DebuffOutcome {
  const experience = drainTargetExperience(req)
  const expLoss = Math.min(drainExpLoss(req), experience)
  return { applied: true, expLoss }
}

/** 백치술 상한 경험치 — 사람은 요청의 `targetExperience`(없으면 배선 오류로 던진다), 몬스터는 인스턴스 값. */
function drainTargetExperience(req: DebuffEffectRequest): number {
  const { target } = req
  if (target.kind === 'creature') return target.instance.experience ?? 0
  if (req.targetExperience === undefined) {
    throw new Error('사람 대상 백치술에는 targetExperience(피해자 경험치)가 필요하다')
  }
  return req.targetExperience
}

/**
 * DEBUFF_HANDLERS — debuff family 정확히 6주문 {SBEFUD, SDREXP, SFEARS, SBLIND, SSILNC, SCHARM}
 * (결정 요약 #2 — curse/SCURSE는 catalog 미등록이라 제외). Map 삽입순서=등록순서.
 */
const DEBUFF_HANDLERS: ReadonlyMap<number, DebuffEffectHandler> = new Map([
  [SPELL_NO.SFEARS, fearEffect],
  [SPELL_NO.SSILNC, silenceEffect],
  [SPELL_NO.SCHARM, charmEffect],
  [SPELL_NO.SBEFUD, befuddleEffect],
  [SPELL_NO.SBLIND, blindEffect],
  [SPELL_NO.SDREXP, drainExpEffect],
])

/** debuff family 주문번호(등록 단일 출처) — DEBUFF_HANDLERS 키에서 파생해 drift를 차단한다. */
export const DEBUFF_SPELLS: readonly number[] = [...DEBUFF_HANDLERS.keys()]

/**
 * registerDebuffs — debuff family 6주문을 자체 SpellDispatch 인스턴스에 등록한다(Story 6 패턴,
 * offensive/buff dispatch 재사용 금지 — 핸들러 타입 이질성). DEBUFF_HANDLERS(6종 단일 출처)만 순회한다.
 */
export function registerDebuffs(dispatch: SpellDispatch<DebuffEffectHandler>): void {
  for (const [spellNo, handler] of DEBUFF_HANDLERS) {
    dispatch.register(spellNo, handler)
  }
}
