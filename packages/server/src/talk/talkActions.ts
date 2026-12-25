import {
  canCarry,
  NEVER_TARGET_GROUPS,
  SOCIAL_ACTION_GROUP,
  TARGETED_GROUPS,
  type CarrierState,
  type ItemInstance,
  type SocialActionVerb,
} from 'shared'
import { CARETAKER } from '../combat/constants.js'
import { toWeightNode } from '../items/carryState.js'
import { applyRandEnchant } from '../items/enchant.js'
import { needsRandEnchant } from '../items/flags.js'
import { instantiateObjectTemplate, type ObjectTemplate } from '../items/objectTemplate.js'
import { F_ISSET, MDINVI, MNOCIR, PDMINV, PINVIS } from '../world/hexFlags.js'
import type { WorldMrand } from '../world/worldRng.js'

/**
 * 키워드 응답 뒤 몬스터 행동의 순수 계획 — 원본 `talk_action`(command8.c:883-1015)의 사회 행동(A2)과
 * 주기(A4)를 옮긴다(monster-keyword-talk §3.5). 상태를 바꾸지 않는다 — 소지품 추가·마킹·전송은 핸들러 몫이다.
 */

/** `planSocial` 입력. `playerFlags`는 합성한 P-flag hex다. */
export interface SocialInput {
  readonly creatureFlags: string
  readonly verb: SocialActionVerb
  /** 행동 대상이 대화한 플레이어인가(원본 대상 단어 `PLAYER`). */
  readonly targetPlayer: boolean
  readonly playerFlags: string
  readonly playerClass: number
}

/** 사회 행동 계획. `modifier`가 undefined면 행동의 기본 부사를 쓴다. */
export type SocialPlan =
  | { readonly kind: 'none' }
  | { readonly kind: 'targeted'; readonly verb: SocialActionVerb }
  | {
      readonly kind: 'untargeted'
      readonly verb: SocialActionVerb
      readonly modifier: SocialActionVerb | undefined
    }

/** 몬스터 시야 판정 입력 — 몬스터 flags, 합성한 플레이어 flags, 플레이어 class. */
export type CreatureSightInput = Pick<SocialInput, 'creatureFlags' | 'playerFlags' | 'playerClass'>

/** 몬스터가 플레이어를 찾을 수 있는가 — `find_crt`의 운영진 투명(creature.c:40-43)·투명(:44-46) 조건. */
export function canCreatureSee(input: CreatureSightInput): boolean {
  const { creatureFlags, playerFlags, playerClass } = input
  if (playerClass >= CARETAKER && F_ISSET(playerFlags, PDMINV)) return false
  return !F_ISSET(playerFlags, PINVIS) || F_ISSET(creatureFlags, MDINVI)
}

/**
 * 몬스터가 행위자인 사회 행동을 계획한다(§1.1.4).
 *
 * - MNOCIR 몬스터는 아무것도 하지 않는다 — 원본 `action`이 같은 비트 번호의 PSILNC로 읽는다(action.c:60-63).
 * - 대상을 못 찾으면 명령문 전체가 부사로 잘려 행동 이름이 부사 자리에 들어간다(action.c:89-102).
 *   대상을 찾지 않는 행동(`생각`)도 같다(action.c:92).
 * - 대상 문구가 없는 행동(`부끄러`)은 대상을 찾아도 기본 부사의 대상 없는 문구다(action.c:257-259).
 */
export function planSocial(input: SocialInput): SocialPlan {
  const { creatureFlags, verb, targetPlayer } = input
  if (F_ISSET(creatureFlags, MNOCIR)) return { kind: 'none' }
  if (!targetPlayer) return { kind: 'untargeted', verb, modifier: undefined }
  const group = SOCIAL_ACTION_GROUP[verb]
  if (NEVER_TARGET_GROUPS.has(group) || !canCreatureSee(input)) {
    return { kind: 'untargeted', verb, modifier: verb }
  }
  if (!TARGETED_GROUPS.has(group)) return { kind: 'untargeted', verb, modifier: undefined }
  return { kind: 'targeted', verb }
}

/** `judgeGive` 입력 — 템플릿과 소지 상태는 핸들러가 구해 넘긴다. */
export interface GiveInput {
  readonly template: ObjectTemplate | undefined
  readonly carrier: CarrierState
  readonly rng: WorldMrand
  /** 이미 완료한 임무 번호인가. */
  readonly isQuestDone: (questnum: number) => boolean
}

/** 주기 판정 결과. `item`은 아직 누구의 소유도 아닌 새 인스턴스다. */
export type GiveOutcome =
  | { readonly kind: 'no-template' }
  | { readonly kind: 'full' }
  | { readonly kind: 'quest-item' }
  | { readonly kind: 'give'; readonly item: ItemInstance }

/**
 * 주기 한 건을 판정한다(command8.c:977-1008, 앞 판정이 이긴다).
 *
 * 1. `no-template` — 템플릿이 없음(:977-978·1007-1008).
 * 2. ORENCH 아이템이면 인챈트를 한 번 굴린다(:979-980). 뒤 판정에서 거부돼도 굴림은 이미 일어난다.
 * 3. `full` — 무게·개수 한도 초과(:982-986).
 * 4. `quest-item` — 이미 완료한 임무의 아이템(:988-992). 처음이면 통과하고 완료 확정은 핸들러가 한다.
 * 5. `give` — 통과(:1002).
 */
export function judgeGive({ template, carrier, rng, isQuestDone }: GiveInput): GiveOutcome {
  if (template === undefined) return { kind: 'no-template' }

  const created = instantiateObjectTemplate(template, `talk:${String(template.objnum)}`)
  const item = needsRandEnchant(created.flags) ? applyRandEnchant(created, rng) : created
  if (!canCarry(carrier, toWeightNode(item), 'give')) return { kind: 'full' }
  if (item.questnum > 0 && isQuestDone(item.questnum)) return { kind: 'quest-item' }
  return { kind: 'give', item }
}
