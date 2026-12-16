import type { Character } from 'shared'
import type { CombatRng } from '../combat/dice.js'
import { hasFlag } from '../world/door.js'
import { RPMEXT } from '../world/roomFlags.js'
import { registerResistBuffs, registerTimedBuffs, type BuffEffectHandler } from './buffEffects.js'
import type { BuffCastRule } from './buffSpells.js'
import { castContextOf, spendCastMana, type CastContext } from './castContext.js'
import type { Caster } from './caster.js'
import { SpellDispatch } from './dispatch.js'
import { spellFail } from './spellFail.js'

/**
 * castBuff — 플레이어가 자기 또는 같은 방 플레이어에게 거는 버프 14종의 순수 실행 코어(스펙 §3.6, 계획 PD4).
 *
 * 유일한 부작용은 시전자 `mpCurrent` write-through다(castSupport 선례). 대상 Character는 바꾸지 않고,
 * 효과 핸들러(buffEffects)가 `grantBuff`로 만든 새 Character를 돌려준다. 반영은 호출부가 맡는다.
 * 원장(ledger)·사망 seam을 쓰지 않는다 — 컨텍스트는 시각·전달 경로·방·굴림과 전투 여부뿐이다.
 *
 * ## 순서 (스펙 §3.6, D5)
 * 1. `rule.failRoll`이면 spell_fail을 굴린다. 실패면 마나를 차감하고 `failed`(magic3.c:433-437 등).
 * 2. `rule.inCombatReject`가 있고(은둔법) 전투 중이면 `rejected` — 마나 불변(magic3.c:439-447).
 * 3. 마나를 차감한다(magic3.c:459 등, 분기 안 차감).
 * 4. 효과 핸들러가 `until = now + dur`을 기록한 새 Character를 만든다. `applied`.
 *
 * 1·3단계 마나 차감은 `spendCastMana`(castContext.ts)가 CAST 경로에서만 한다. 효과 핸들러에 넘기는 `gated`는 `castContextOf`로
 * delivery에서 파생한다.
 *
 * - D7: `failed`는 마나만 잃고, `rejected`는 마나도 그대로다. 대기시간은 호출부가 `applied`일 때만 건다
 *   (magic1.c:104-112). 선악감지는 spell_fail이 없어 `failed`가 나오지 않는다.
 * - D6: 특수 dur 3종(발광·은둔법·부양술)은 원본 식이 아니라 A6 §11 복원값을 쓴다(`computeSpecialBuffDur`).
 *   골든 fixture `buff_cast.json`은 원본 값을 note에 남긴다.
 * - `extended`는 CAST이고 시전 방이 RPMEXT인지다. 클라이언트가 RPMEXT 줄을 고를 때 읽는다. 발광도 true일 수 있다.
 *   아이템 경로는 원본 강화 문구가 `how == CAST` 안이라 언제나 false다(magic3.c:66-70, magic2.c:308-310).
 *
 * ## 아이템 경로 (Story 5)
 * spell_fail(13종 무조건 굴림, 선악감지만 없음)과 은둔법 전투 중 거부는 how와 무관하다(magic3.c:433-447). 은둔법
 * 거부는 spell_fail 굴림 뒤라 아이템 사전 게이트(무작위 없는 판정)가 아니고 이 코어가 처리한다(R10).
 *
 * ## 원본과 다른 점 — 대상 해석이 앞선다 (스펙 §3.14 첫 항목, #228 D10 승계)
 * 원본 13종은 대상 탐색 전에 spell_fail을 굴려, spell_fail 실패가 대상 없음보다 먼저 나와 마나를 잃는
 * 경우가 있다. 포트는 부작용 없는 대상 해석을 먼저 끝낸 뒤 이 함수를 부르므로, 대상 거부는 마나·굴림을
 * 쓰지 않는다. 대상이 정해진 뒤의 굴림·차감 순서는 오라클과 같다.
 */

/**
 * castBuff 컨텍스트 — 효과 핸들러가 읽는 시각·방, 마나 차감과 핸들러 gated를 가르는 전달 경로, spell_fail
 * 굴림, 은둔법 전투 검사 사전 계산값. gated는 받지 않고 delivery에서 파생한다(불일치 조합 차단).
 */
export type BuffCastContext = Pick<CastContext, 'now' | 'delivery' | 'room'> & {
  readonly rng: CombatRng
  /** 방 몬스터가 시전자를 적으로 두는지 — `rule.inCombatReject`가 있는 주문(은둔법)만 읽는다. */
  readonly inCombat: boolean
}

/** castBuff 결과 — spell_fail 실패, 은둔법 전투 중 거부, 또는 대상에 반영할 새 Character. */
export type BuffCastResult =
  | { readonly kind: 'failed' }
  | { readonly kind: 'rejected'; readonly message: string }
  | {
      readonly kind: 'applied'
      readonly target: Character
      readonly dur: number
      readonly extended: boolean
    }

/** 버프 효과 디스패치 — 모듈 로드 시 1회 등록한다(저항 4 + 타이머 10, 다른 인스턴스와 공유 금지). */
const buffDispatch = new SpellDispatch<BuffEffectHandler>()
registerResistBuffs(buffDispatch)
registerTimedBuffs(buffDispatch)

/** 효과 핸들러를 꺼낸다. 표와 디스패치가 어긋나면 프로그래밍 오류로 던진다(마나·굴림을 건드리기 전). */
function handlerFor(rule: BuffCastRule): BuffEffectHandler {
  const handler = buffDispatch.resolve(rule.spellNo)
  if (handler === undefined) {
    throw new Error(`버프 주문 ${rule.spellNo}의 효과 핸들러가 등록되지 않았다`)
  }
  return handler
}

/** 핸들러가 기록한 until에서 dur을 되읽는다 — 핸들러가 `until = now + dur`로 쓴다. */
function durOf(next: Character, spellNo: number, now: number): number {
  const entry = next.buffs?.[String(spellNo)]
  if (entry === undefined) {
    throw new Error(`버프 주문 ${spellNo}의 효과 핸들러가 buffs를 기록하지 않았다`)
  }
  return entry.until - now
}

/**
 * 버프를 실행한다. 게이트 ⑧·대상 해석은 호출부가 먼저 끝냈다고 가정한다.
 *
 * @param caster 시전자 — mpCurrent는 라이브 소스에 write-through 된다(toCaster).
 * @param rule BUFF_CAST_RULES 행(마나·failRoll·inCombatReject).
 * @param target 해석된 대상 Character(자기 또는 같은 방 플레이어). 이 함수는 대상을 바꾸지 않는다.
 * @param ctx 시각·전달 경로·방·굴림·전투 여부.
 */
export function castBuff(
  caster: Caster,
  rule: BuffCastRule,
  target: Character,
  ctx: BuffCastContext,
): BuffCastResult {
  const handler = handlerFor(rule)

  if (rule.failRoll && spellFail(caster.class, caster.level, caster.intBonus, ctx.rng)) {
    spendCastMana(caster, rule.manaCost, ctx.delivery)
    return { kind: 'failed' }
  }

  if (rule.inCombatReject !== undefined && ctx.inCombat) {
    return { kind: 'rejected', message: rule.inCombatReject }
  }

  spendCastMana(caster, rule.manaCost, ctx.delivery)
  const { now, room } = ctx
  const next = handler({ caster, target, ctx: castContextOf({ now, room }, ctx.delivery) })
  return {
    kind: 'applied',
    target: next,
    dur: durOf(next, rule.spellNo, now),
    // RPMEXT 강화 문구는 `if(how == CAST)` 안에서만 나온다(magic3.c:66-70 등, 발광 magic2.c:308-310). 지속시간
    // 가산도 CAST 갈래 안이라 비CAST는 효과 핸들러가 고정 1200을 쓴다(spellDuration.ts). 발광은 예외로 지속시간이
    // 경로 무관 식이다(magic2.c:316-317, `computeSpecialBuffDur`).
    extended: ctx.delivery === 'cast' && hasFlag(room.flags, RPMEXT),
  }
}
