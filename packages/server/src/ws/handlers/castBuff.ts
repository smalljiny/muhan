import { spellByNo, type Character, type ClientCommand, type RoomNode, type ServerEvent } from 'shared'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import type { BuffCastRule } from '../../magic/buffSpells.js'
import { toCaster } from '../../magic/caster.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { checkBuffGates, resolveBuffTarget } from '../buffCastGates.js'
import { SPELL_CATALOG_MISSING_MESSAGE, type CastTargetSelector } from '../castGates.js'
import { createPlayerTargetDeps, type PlayerTargetDeps } from '../playerTargetGates.js'
import { makeErrorEvent } from '../serverEvent.js'
import { stampSpellCooldown } from '../stampSpellCooldown.js'
import type { ResolvedBuffTarget } from './castEvents.js'
import type { CastHandlerDeps } from './combatHandlerDeps.js'
import { executeBuffSpell, type ExecuteBuffSpellDeps } from './executeBuffSpell.js'

/** 버프 시전 경로 의존 — 실행기 seam에 대상 해석용 방 플레이어 리졸버를 더한다(원장·사망 seam·벽시계·투명 해제는 쓰지 않는다). */
export type CastBuffDeps = ExecuteBuffSpellDeps &
  Pick<CastHandlerDeps, 'resolveRoomPlayer' | 'resolveRoomPlayerById'>

/**
 * 버프 시전 경로 입력 — `cast.ts`가 게이트 ①~⑥(`kind: 'buff'`)을 통과시킨 뒤 넘긴다. 시각·플래그·방·등록 상태는
 * cast 핸들러가 명령당 1회 읽은 값을 그대로 쓴다(`DebuffCastInput` 선례).
 */
export interface BuffCastInput {
  readonly command: Extract<ClientCommand, { readonly type: 'progress:cast' }>
  readonly casterId: string
  readonly live: LiveCharacter
  /** 시전자 P-flag 합성 스냅샷(은신 해제 뒤 값). 플레이어 리졸버 투명 게이트의 관찰자 쪽 인자다. */
  readonly flags: string
  readonly room: RoomNode
  /** cast 핸들러가 1회 읽은 절대 틱(`deps.now()`). */
  readonly now: number
  /** 게이트 ⑤에 쓴 등록 전투상태(미등록이면 undefined). 조립 carry로 이어받는다. */
  readonly registered: PlayerCombatState | undefined
  readonly rule: BuffCastRule
  /** cast 핸들러가 와이어 대상 필드에서 1회 접은 지목(`castTargetSelectorOf`). */
  readonly selector: CastTargetSelector
}

/**
 * 버프 14종(발광·수호진·성현진·은둔법·은둔감지술·주문감지술·부양술·방열진·비상술·보마진·선악감지·방한진·
 * 수생술·지방호) 시전 경로 팩토리 — #229 스펙 §3.4 1~8단계.
 *
 * 1. 전투상태 순수 조립(등록 상태 carry) → `checkBuffGates`(⑧, 마나 → 습득. 클래스 게이트 없음 D3).
 * 2. `resolveBuffTarget`(자기·같은 방 플레이어, 시전자에게 투명한 사람은 없음 — 스펙 §3.5·§3.9).
 *    1·2단계 거부는 레지스트리·MP·버프·대기시간을 건드리지 않고 굴림도 없다 — `error{rule_rejected}`(id 반향).
 * 3~8. **게이트 뒤 실행부**: `executeBuffSpell`(delivery `'cast'`)이 등록 → `castBuff`(spell_fail → 은둔법 전투
 *    검사 → 마나 차감 → 효과) → (rejected) `error{rule_rejected}` → (applied) 반영 전 관찰자·대상 통지 → 대상 반영 →
 *    (은둔법) `concealed` → 시전자 되쓰기 → 응답 `[magic:cast(buffed|failed), character:stats]`을 맡는다. 단계별
 *    규칙은 `executeBuffSpell.ts` 헤더에 있다.
 * 9. **대기시간**: 실행기가 `succeeded`(applied)를 돌려주면 이 래퍼가 `stampSpellCooldown`으로 **다시 읽은** 등록
 *    상태에 `nextCastAt = now + spellCooldownSeconds(class)`를 쓴다.
 *
 * ## 결과별 대기시간 (D7, magic1.c:104-112)
 * `cast()`는 주문 함수가 1을 돌려줄 때만 LT_SPELL을 건다. spell_fail·전투 중 거부는 0을 돌려주므로 `applied`에만
 * `nextCastAt`을 쓴다. `failed`는 마나만 잃고 `rejected`·거부 갈래는 마나도 그대로다. 시전자 재조회 실패도
 * succeeded=false라 걸지 않는다.
 *
 * ## 공격·디버프 경로와 다른 점
 * - 영역 성장·적대 등록·`world:room`이 없다 — 버프는 `offensive_spell`의 `addrealm`도, 몬스터 적대도 거치지 않는다.
 * - 투명(PINVIS)을 풀지 않는다(D9) — 원본 버프 14종 함수에 `F_CLR(ply_ptr, PINVIS)`가 없다(§3.1.4).
 * - 대상에게 `character:stats`를 보내지 않는다 — 버프는 스탯 스냅샷 필드를 바꾸지 않는다(D8).
 */
export function createCastBuff(
  deps: CastBuffDeps,
): (input: BuffCastInput) => ServerEvent | readonly ServerEvent[] {
  const targetDeps = createPlayerTargetDeps(deps)
  return (input) => {
    const { command, casterId, room, now, rule } = input

    // 1·2. 조립 → 게이트 ⑧ → 주문명 → 대상 해석(부작용 없음).
    const resolved = resolveBuff(targetDeps, deps, input)
    if (!resolved.ok) return resolved.error
    const { state, spellName, target, targetCharacter } = resolved

    // 3~8. 게이트 뒤 실행부 — 등록·실행·통지·대상 반영·concealed·시전자 되쓰기·응답.
    const { succeeded, events } = executeBuffSpell(deps, {
      casterId,
      live: input.live,
      room,
      now,
      correlationId: command.id,
      spell: { rule, spellName },
      state,
      target,
      targetCharacter,
      delivery: 'cast',
    })

    // 대기시간(D7, magic1.c:104-112) — applied일 때만, 반영을 마친 뒤의 등록 상태에 쓴다(규칙은 stampSpellCooldown
    // JSDoc). failed·은둔법 rejected·재조회 실패는 걸지 않는다.
    if (succeeded) stampSpellCooldown(deps, casterId, state, now)
    return events
  }
}

/** 1·2단계 결과 — 거부(응답 이벤트) 또는 실행에 필요한 조립 상태·시전자 어댑터·주문명·대상. */
type ResolvedBuff =
  | { readonly ok: false; readonly error: ServerEvent }
  | {
      readonly ok: true
      readonly state: PlayerCombatState
      readonly spellName: string
      readonly target: ResolvedBuffTarget
      /** 효과 핸들러 입력 — 자기면 시전자 입력 문서, 타인이면 대상 라이브 문서. */
      readonly targetCharacter: Character
    }

/**
 * 1·2단계 — 전투상태 순수 조립 → `checkBuffGates`(⑧) → 주문명 조회 → `resolveBuffTarget`(부작용 없음).
 * 거부는 `error{rule_rejected}`(id 반향)다. 타인 대상 문서는 해석이 라이브 등록을 확인한 직후에 읽는다.
 */
function resolveBuff(
  targetDeps: PlayerTargetDeps,
  deps: CastBuffDeps,
  input: BuffCastInput,
): ResolvedBuff {
  const { command, casterId, room, rule } = input
  const state = assemblePlayerCombatState(
    input.live,
    input.flags,
    input.registered === undefined ? undefined : toCarry(input.registered),
  )
  const caster = toCaster(state)
  const gate = checkBuffGates(caster, rule)
  if (!gate.ok) return rejected('rule_rejected', gate.message, command.id)
  const spellName = spellByNo(rule.spellNo)?.koreanName
  if (spellName === undefined) {
    return rejected('internal', SPELL_CATALOG_MISSING_MESSAGE, command.id)
  }
  const target = resolveBuffTarget(targetDeps, room, casterId, input.flags, rule, input.selector)
  if (target.kind === 'rejected') return rejected('rule_rejected', target.message, command.id)
  const targetCharacter =
    target.kind === 'self'
      ? input.live.character
      : deps.liveRegistry.get(target.characterId)?.character
  if (targetCharacter === undefined) {
    return rejected('rule_rejected', rule.messages.notFound, command.id)
  }
  return { ok: true, state, spellName, target, targetCharacter }
}

function rejected(
  code: 'rule_rejected' | 'internal',
  message: string,
  correlationId: string | undefined,
): ResolvedBuff {
  return { ok: false, error: makeErrorEvent(code, message, correlationId) }
}
