import type { ClientCommand } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { APPRAISE_MESSAGES, isAppraiser, judgeAppraise } from '../../info/appraise.js'
import { resolveUnwornObject } from '../../items/carriedTargetResolver.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'

/**
 * 감정(appraise) — 원본 `info_obj`(command3.c:958-1045)의 판정 순서를 잇는다(item-burn-appraise 스펙 §3.3).
 *
 * ## 판정 순서(첫 거부에서 멈춘다)
 *   1. 직업(도둑 또는 INVINCIBLE 이상) — 인자 검사보다 먼저다(:970-973).
 *   2. 인자 없음(:975-978).
 *   3. P-flag 합성 → 미착용 소지품 해석(`resolveUnwornObject`, OINVIS 게이트·접두·서수, :981-987).
 *   4. 값 판정(`judgeAppraise`) → 본인에게 `info:result{action:'appraise'}` 1건.
 *
 * 상태를 바꾸지 않는 조회다 — 은신 해제·관찰자 통지·마킹·레지스트리 갱신이 없다.
 * 거부는 `error{rule_rejected, 원문}`이고 명령 `id`를 반향한다.
 *
 * `infoCommand.ts`를 import하지 않는다(순환 방지) — 장면 타입은 필요한 필드만 여기서 따로 선언한다.
 */

type AppraiseCommand = Extract<ClientCommand, { type: 'info:query'; action: 'appraise' }>

/** 라이브 해석을 통과한 장면 중 감정이 읽는 부분 — `infoCommand.ts`의 `InfoScene`이 구조적으로 맞는다. */
export interface AppraiseScene {
  readonly live: LiveCharacter
  readonly now: number
}

/** 감정 — 직업 → 인자 없음 → 미착용 소지품 해석 → 값 판정. */
export function runAppraise(scene: AppraiseScene, command: AppraiseCommand): HandlerResult {
  const { character, inventory } = scene.live
  if (!isAppraiser(character.class)) return ruleRejected(APPRAISE_MESSAGES.notThief, command.id)
  if (command.target === '') return ruleRejected(APPRAISE_MESSAGES.noArg, command.id)
  const flags = composeCharacterFlags(character, scene.now)
  const pair = resolveUnwornObject(inventory, command.target, flags, command.ordinal)
  if (pair === undefined) return ruleRejected(APPRAISE_MESSAGES.notCarried, command.id)
  return judgeAppraise(pair)
}
