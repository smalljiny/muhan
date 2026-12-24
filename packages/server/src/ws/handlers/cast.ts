import { type ClientCommand, type ServerEvent } from 'shared'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import { composeCharacterFlags } from '../../character/flags.js'
import {
  type CastGateResult,
  type CastTargetSelector,
  castTargetSelectorOf,
  checkSpellGates,
} from '../castGates.js'
import { BAD_PAYLOAD_MESSAGE, makeErrorEvent } from '../serverEvent.js'
import { createCastBuff } from './castBuff.js'
import { createCastDebuff } from './castDebuff.js'
import { createCastOffensive, type OffensiveCastInput } from './castOffensive.js'
import { createCastSupport } from './castSupport.js'
import type { CastHandlerDeps } from './combatHandlerDeps.js'

/** 사전 게이트 ①~⑥을 통과한 시전 — 주문 종류별 경로가 함께 쓰는 입력과 통과한 게이트 결과. */
interface PreparedCast {
  readonly spellGate: Extract<CastGateResult, { readonly ok: true }>
  readonly input: OffensiveCastInput
}

/** 시각·라이브·방 조회와 게이트 ①~⑥·은신 해제. 거부·조립 오류면 응답할 error 이벤트를 돌려준다. */
function prepareCast(
  deps: CastHandlerDeps,
  command: Extract<ClientCommand, { type: 'progress:cast' }>,
  actor: ActorContext,
  selector: CastTargetSelector,
): ServerEvent | PreparedCast {
  const casterId = actor.characterId
  const now = deps.now()
  const live = deps.liveRegistry.get(casterId)
  if (live === undefined) {
    return makeErrorEvent('internal', '캐릭터 라이브 상태를 찾을 수 없습니다', command.id)
  }
  const flags = composeCharacterFlags(live.character, now)
  const room = deps.resolveRoom(casterId)
  if (room === undefined) {
    return makeErrorEvent('internal', '현재 방을 찾을 수 없습니다', command.id)
  }

  // 사전 게이트 ①~⑥(부작용 없음) — 조립 없이 플래그·방·등록 상태의 대기시간만으로 거른다.
  //    조립은 인벤토리 비례 비용이라 거부될 시전에서 돌리지 않는다(근접 공격의 쿨다운 선필터와 같은 이유).
  const registered = deps.combatRegistry.get(casterId)
  const spellGate = checkSpellGates({
    flags,
    spellQuery: command.spell,
    room,
    now,
    nextCastAt: registered?.nextCastAt ?? 0,
  })

  // 은신 해제(#247, magic1.c:86) — ⑤ 대기 통과 직후다. ①~⑤ 거부는 풀지 않고, ⑥ 거부(`passedWait`)·통과는
  //    푼다(이후 ⑦·⑧·대상 거부도 이미 풀린 상태). undefined(미연결 등)면 명령을 끊지 않고 조회한 엔트리로
  //    폴백한다. 해제로 엔트리가 바뀌었으면 같은 `now`로 flags를 다시 합성해 조립·대상 해석에 PHIDDN이
  //    남지 않게 한다(바뀌지 않았으면 기존 스냅샷 그대로 — 합성 1회 유지).
  const current =
    spellGate.ok || spellGate.passedWait ? (deps.releaseStealth(casterId) ?? live) : live
  if (!spellGate.ok) return makeErrorEvent('rule_rejected', spellGate.message, command.id)
  const casterFlags = current === live ? flags : composeCharacterFlags(current.character, now)

  const input = {
    command,
    casterId,
    live: current,
    flags: casterFlags,
    room,
    now,
    registered,
    selector,
  }
  return { spellGate, input }
}

/**
 * `progress:cast{spell, target?, ordinal?, instanceId?, characterId?, id?}` 명령 핸들러 팩토리(스펙 §3.2·§3.3).
 *
 * 단계: 대상 지목 접기 → 사전 게이트 ①~⑥·은신 해제 → 주문 종류별 경로 위임.
 * 게이트 ⑥이 지원 주문(`kind: 'support'`)이면 여기서 `castSupport.ts`(`createCastSupport`)로 넘기고, 디버프
 * 주문(`kind: 'debuff'`)이면 `castDebuff.ts`(`createCastDebuff`)로 넘긴다(몬스터 대상 6종, #230). 버프 주문
 * (`kind: 'buff'`)이면 `castBuff.ts`(`createCastBuff`)로 넘긴다(자기·같은 방 플레이어 대상 14종, #229 — 투명을 풀지
 * 않는다, D9). 공격 주문(`kind: 'offensive'`)은 `castOffensive.ts`(`createCastOffensive`)로 넘기며, ⑦·⑧ 뒤의
 * 투명 해제·등록·실행·반영 순서는 그쪽 JSDoc이 설명한다.
 * 게임 규칙(마나 소비·spell_fail·피해·도술사 차단·적대 등록·사망)은 `magic/castOffensive`가, 게이트·대상
 * 해석은 `ws/castGates`(부작용 없음)가 담당한다. 핸들러는 라이브 상태 조회·결과 사상·되쓰기만 한다.
 *
 * ## 시각·플래그는 1회만 읽는다
 * `now()`를 1회 읽어 게이트 ⑤·실행·`nextCastAt` 계산·재조립에 같은 값을 쓴다(경로에는 입력으로 넘긴다). 단위는 attack 핸들러의 `now`
 * seam과 같은 절대 틱(1Hz = 초)이라 `spellCooldownSeconds`(초)를 그대로 더한다. 게이트·대상 단계의
 * P-flag는 `composeCharacterFlags`로 1회 합성한다. 반영 단계의 `refreshCombatState`는 스펙 §3.3 4단계대로
 * 같은 `now`로 다시 합성한다(영역 성장이 바뀐 문서로 전투상태를 재조립하는 단계다).
 *
 * ## 은신 해제 (#247, 스펙 §3.3)
 * 오라클 cast()는 ⑤ 대기 통과 직후 `F_CLR(PHIDDN)`(magic1.c:86)을 한다. 포트는 `checkSpellGates` 직후
 * `ok || passedWait`이면 `releaseStealth`로 푼다 — ①~⑤ 거부는 풀지 않고 ⑥ 미지원 주문 거부·⑦·⑧·대상 거부·
 * 성공(공격·지원 경로 모두)은 푼다. 이후 단계(조립·대상 해석·지원 경로)는 해제된 엔트리와 재합성 flags를 쓰고,
 * 관찰자 통지는 해제 뒤라 숨은 채로 시전자 이름이 방에 나가지 않는다.
 *
 * 반환:
 *   - 게이트 거부 → `error{rule_rejected}`(id 반향). 라이브 미등록·방 미해석 → `error{internal}`.
 *   - 대상 필드가 둘 이상(스키마 refine이 막아 라이브 도달 불가) → `error{bad_payload}`. 시각·라이브 조회 전에 끊는다.
 *   - 그 밖에는 위임한 경로의 반환을 그대로 돌려준다.
 */
export function createCastHandler(deps: CastHandlerDeps): CommandHandler {
  const castSupportPath = createCastSupport(deps)
  const castDebuffPath = createCastDebuff(deps)
  const castBuffPath = createCastBuff(deps)
  const castOffensivePath = createCastOffensive(deps)
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // 라우터는 progress:cast에만 이 핸들러를 연결한다 — 형제 핸들러와 같은 방어선.
    if (command.type !== 'progress:cast') return undefined

    // 대상 지목을 selector로 접는다 — 스키마 계약 위반(대상 필드 둘 이상)은 어느 하나를 고르지 않고 끊는다.
    const selector = castTargetSelectorOf(command)
    if (selector === undefined) {
      return makeErrorEvent('bad_payload', BAD_PAYLOAD_MESSAGE, command.id)
    }

    const prepared = prepareCast(deps, command, actor, selector)
    if (!('input' in prepared)) return prepared
    const { spellGate, input } = prepared
    switch (spellGate.kind) {
      case 'support':
        return castSupportPath({ ...input, spellNo: spellGate.spellNo, spell: spellGate.spell })
      case 'buff':
        return castBuffPath({ ...input, rule: spellGate.rule })
      case 'debuff':
        return castDebuffPath({ ...input, rule: spellGate.rule })
      case 'offensive':
        return castOffensivePath(input, spellGate)
      default: {
        // 새 주문 종류를 빠뜨리면 무응답(undefined)이 되므로 컴파일에서 막는다.
        const unreachable: never = spellGate
        return unreachable
      }
    }
  }
}
