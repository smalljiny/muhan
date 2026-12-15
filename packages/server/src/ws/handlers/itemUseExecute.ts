import type { ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import type { DiceSpec } from '../../combat/dice.js'
import type { ItemDelivery } from '../../magic/castContext.js'
import type { ItemUseDeps } from '../itemUseDeps.js'
import type { MagicCastEvent } from './castEvents.js'
import { executeBuffSpell } from './executeBuffSpell.js'
import { executeDebuffSpell } from './executeDebuffSpell.js'
import { executeOffensiveSpell } from './executeOffensiveSpell.js'
import { executeSupportSpell } from './executeSupportSpell.js'
import type { ItemSpellScene, PreparedItemSpell } from './itemUseCommon.js'

/**
 * 아이템 사용 명령의 계열별 실행기 호출(16단계) — `prepareItemSpell`이 해석한 계획을 delivery와 함께 4계열 실행기
 * (`executeOffensiveSpell`·`executeSupportSpell`·`executeBuffSpell`·`executeDebuffSpell`)에 넘기고, 본인 결과
 * `magic:cast`에 와이어 경로 필드를 싣는다(#205 OQ1).
 *
 * ## 와이어 경로 필드(Story 7 리뷰 이월 (c))
 * 본인 `magic:cast`에 `delivery`를 싣는다(mage-only는 필드가 없다 — 아이템 경로에서 닿지 않는다). `notice`는 실행기
 * 통지 키가 `cast`면 생략하고, 그 밖에는 그대로 싣는다. notice 필드는 restored(지원)·buffed(버프)·debuffed(디버프)
 * 결과에만 있다. 공격은 원본 문구가 how만으로 갈려 notice가 없다.
 *
 * ## 실행 시점 상태
 * 명령 핸들러가 은신을 푼 뒤(13단계) 부른다. 은신 해제가 라이브 엔트리를 바꿨을 수 있으므로 넘겨받은 엔트리로
 * flags를 다시 합성하고 같은 carry로 전투상태를 다시 조립한다. 투명 해제는 공격·디버프 실행기가 실행 직전에 한다
 * (`release-before-execute`, 원본은 how와 무관하게 푼다).
 */

/**
 * 실행 입력 — 8단계 판정 장면에서 대상 지목·flags를 빼고(실행 시점에 다시 합성한다) 상관 키·아이템 주사위를 더한다.
 * `live`는 은신 해제 뒤 라이브 엔트리다.
 */
export type ItemSpellExecution = Omit<ItemSpellScene, 'selector' | 'flags'> & {
  readonly correlationId: string | undefined
  /** 담긴 아이템의 주사위(ndice·sdice·pdice) — 막대 백치술 손실량(magic7.c:481-482). */
  readonly itemDice: DiceSpec
}

export interface ItemSpellResult {
  /** 효과 성공(원본 반환 n). false면 명령 핸들러는 소비하지 않는다. */
  readonly succeeded: boolean
  readonly events: readonly ServerEvent[]
}

/** 계획(`none` 제외)을 계열 실행기로 실행한다. */
export function executeItemSpell(
  deps: ItemUseDeps,
  prepared: Exclude<PreparedItemSpell, { kind: 'none' }>,
  exec: ItemSpellExecution,
): ItemSpellResult {
  const { casterId, live, room, now, correlationId, registered, delivery } = exec
  const flags = composeCharacterFlags(live.character, now)
  const carry = registered === undefined ? undefined : toCarry(registered)
  const state = assemblePlayerCombatState(live, flags, carry)
  const common = { casterId, room, now, correlationId }
  const unveilInput = { casterId, live, flags, state, registered, now }

  switch (prepared.kind) {
    case 'offensive': {
      const { spellNo, osp, spellName, target } = prepared
      const result = executeOffensiveSpell(deps, {
        ...common,
        spell: { spellNo, osp, spellName },
        target,
        delivery,
        unveil: { kind: 'release-before-execute', input: unveilInput },
      })
      return { succeeded: result.succeeded, events: stampCast(result.events, delivery) }
    }
    case 'support': {
      const { spell, spellName, target } = prepared
      const result = executeSupportSpell(deps, {
        ...common,
        live,
        spell: { spell, spellName },
        state,
        target,
        delivery,
      })
      const notice = omitCast(result.notice)
      return {
        succeeded: result.succeeded,
        events: stampCast(result.events, delivery, (e) =>
          e.outcome === 'restored' && notice !== undefined ? { ...e, notice } : e,
        ),
      }
    }
    case 'buff': {
      const { rule, spellName, target } = prepared
      const result = executeBuffSpell(deps, {
        ...common,
        live,
        spell: { rule, spellName },
        state,
        target,
        targetCharacter: prepared.targetCharacter ?? live.character,
        delivery,
      })
      const notice = omitCast(result.notice)
      return {
        succeeded: result.succeeded,
        events: stampCast(result.events, delivery, (e) =>
          e.outcome === 'buffed' && notice !== undefined ? { ...e, notice } : e,
        ),
      }
    }
    case 'debuff': {
      const { rule, spellName, creature } = prepared
      const result = executeDebuffSpell(deps, {
        ...common,
        spell: { rule, spellName },
        creature,
        delivery,
        unveil: { kind: 'release-before-execute', input: unveilInput },
        itemDice: exec.itemDice,
      })
      const notice = omitCast(result.notice)
      return {
        succeeded: result.succeeded,
        events: stampCast(result.events, delivery, (e) =>
          e.outcome === 'debuffed' && notice !== undefined ? { ...e, notice } : e,
        ),
      }
    }
  }
}

/** 통지 키에서 `cast`를 뺀다 — cast 문구는 와이어에서 notice 생략으로 나타낸다. */
function omitCast<N extends string>(notice: N): Exclude<N, 'cast'> | undefined {
  // 제네릭 N은 비교로 좁혀지지 않는다 — 'cast'를 걸러낸 값이라 단언이 참이다.
  return notice === 'cast' ? undefined : (notice as Exclude<N, 'cast'>)
}

/**
 * 응답의 `magic:cast`마다 `delivery`를 싣고(mage-only는 필드가 없다) 계열 결과에 notice를 더한다(`addNotice` — 계열
 * 분기가 자기 결과 형태(restored·buffed·debuffed)에만 싣는다). 다른 이벤트는 그대로다.
 */
function stampCast(
  events: readonly ServerEvent[],
  delivery: ItemDelivery,
  addNotice: (event: MagicCastEvent) => MagicCastEvent = (event) => event,
): readonly ServerEvent[] {
  return events.map((event) => {
    if (event.type !== 'magic:cast' || event.outcome === 'mage-only') return event
    return addNotice({ ...event, delivery })
  })
}
