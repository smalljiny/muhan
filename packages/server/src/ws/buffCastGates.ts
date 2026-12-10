import type { RoomNode } from 'shared'
import type { Caster } from '../magic/caster.js'
import { BUFF_GATE_ORDER, BUFF_MANA_MESSAGE, type BuffCastRule } from '../magic/buffSpells.js'
import { passesKnowledgeGate, passesManaGate } from '../magic/gate.js'
import type { CastGateRejection, CastTargetSelector } from './castGates.js'
import {
  resolveNamedPlayer,
  selfIfAlive,
  type PlayerTargetDeps,
  type PlayerTargetResult,
} from './playerTargetGates.js'

/**
 * 버프 주문 게이트 ⑧과 대상 해석 — 스펙 §3.3·§3.5(G2). 둘 다 **부작용 없는** 순수 함수다(마나·rng·버프 불변).
 *
 * 게이트 ⑧(`checkBuffGates`)은 14종 공통 `BUFF_GATE_ORDER`(마나 → 습득)로 판정하고 첫 실패 문구를 돌려준다.
 * 클래스 게이트는 없다 — ⑦ class 0 거부는 공격 경로 전용이고, 원본 버프 함수는 클래스를 보지 않는다(D3).
 *
 * 대상 해석(`resolveBuffTarget`):
 *   - D4: 지원 경로의 플레이어 지목 규칙(`playerTargetGates.ts`의 리졸버 → 자기 → 라이브 → HP → 이름)을 그대로
 *     재사용한다. 원본 대상 탐색이 회복 주문과 같은 `find_crt(first_ply)` 구조다. HP 0 대상 거부(#234 D9)도 같은
 *     이유(사망 처리 중인 대상과의 쓰기 경합 방지)로 적용한다. 없음 문구는 주문별 원문(`rule.messages.notFound`)이다.
 *   - D21: self로 끝나는 모든 분기(`none`·자기 이름·자기 id, 발광의 모든 selector)에 시전자 HP 검사를 건다.
 *     발광은 대상 인자를 읽지 않으므로(magic2.c:284-326) 리졸버를 부르지 않고 self로 보되, HP 0이면 표의 포트
 *     문구(`지금은 주문을 외울 수 없습니다.`)로 거부한다.
 *   - 자기 이름·id 지목은 self다(divergence §3.14) — 원본은 타인 분기로 들어가 자신에게 타인용 문구를 낸다.
 *   - 오라클 사람 탐색의 `strlen(str) < 3` 거부는 두지 않는다(#122 선례).
 *   - 게이트 ⑥(`castGates.ts`)이 버프 14종을 `kind: 'buff'`로 통과시키면 시전 경로(`handlers/castBuff.ts`)가 이
 *     두 함수를 순서대로 부른다(#229 스펙 §3.4 1·2단계).
 */

/** 버프 게이트 ⑧ 결과 — 통과 또는 거부 문구. */
export type BuffGateResult = { readonly ok: true } | CastGateRejection

type BuffGateStep = (typeof BUFF_GATE_ORDER)[number]

/** 한 단계를 통과하는지 판정한다(순수). */
function passesStep(caster: Caster, rule: BuffCastRule, step: BuffGateStep): boolean {
  switch (step) {
    case 'mana':
      return passesManaGate(caster.mpCurrent, rule.manaCost)
    case 'knowledge':
      return passesKnowledgeGate(caster, rule.spellNo)
  }
}

/** 단계별 거부 문구 — 마나는 14종 공통, 습득은 행 문구. */
function gateMessage(rule: BuffCastRule, step: BuffGateStep): string {
  return step === 'mana' ? BUFF_MANA_MESSAGE : rule.messages.knowledge
}

/** 버프 게이트 ⑧ — `BUFF_GATE_ORDER` 순서로 판정하고 첫 실패 문구를 돌려준다(순수 — MP 불변). */
export function checkBuffGates(caster: Caster, rule: BuffCastRule): BuffGateResult {
  for (const step of BUFF_GATE_ORDER) {
    if (!passesStep(caster, rule, step)) {
      return { ok: false, message: gateMessage(rule, step), passedWait: false }
    }
  }
  return { ok: true }
}

/** 버프 대상 해석 결과 — 공유 모듈의 플레이어 지목 결과와 같다. */
export type BuffTargetResult = PlayerTargetResult

/**
 * 버프 대상을 해석한다(부작용 없음) — 스펙 §3.5 표.
 *
 *   - `selfOnly`(발광): selector를 보지 않고 self. 시전자 HP 0이면 표의 notFound(포트 문구, D21).
 *   - `selfOrPlayer`(13종): `none`은 self(시전자 HP 0이면 notFound), `creature`는 notFound(리졸버 0회),
 *     `name`·`player`는 `resolveNamedPlayer`(자기 = self 허용). 시전자에게 투명한 사람은 notFound다(`casterFlags`
 *     — 스펙 §3.9 행 4).
 */
export function resolveBuffTarget(
  deps: PlayerTargetDeps,
  room: RoomNode,
  casterId: string,
  casterFlags: string,
  rule: BuffCastRule,
  selector: CastTargetSelector,
): BuffTargetResult {
  const notFound = (): string => rule.messages.notFound
  if (rule.targeting === 'selfOnly' || selector.kind === 'none') {
    return selfIfAlive(deps, casterId, notFound)
  }
  if (selector.kind === 'creature') return { kind: 'rejected', message: notFound() }
  return resolveNamedPlayer(deps, room, casterId, casterFlags, notFound, true, selector)
}
