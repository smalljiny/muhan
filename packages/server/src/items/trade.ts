import type { CreatureInstance, ObjectInstance } from 'shared'
import { F_ISSET, MTRADE } from '../world/hexFlags.js'
import type { ObjectTemplate, ObjectTemplateIndex } from './objectTemplate.js'
import { ONAMED } from './renameRemember.js'
import { MISC } from './taxonomy.js'

/**
 * 교환 순수 판정 — 오라클 `trade`(command10.c:664-790)의 판정을 순수 함수로 옮긴다(스펙 §1.1.1·§3.2).
 * 상태를 바꾸지 않는다 — 대상 해석·소지품 교체·마킹·전송은 핸들러가 결과를 보고 한다.
 *
 * 판정 순서(오라클 그대로, 앞 판정이 이긴다):
 * 1. `not-trader` — MTRADE 없음(:695-699).
 * 2. `named` — ONAMED 아이템(:709-712).
 * 3. `no-stock` — 원하는 칸 `carry[0..4]`에 양수가 없음(:714-731).
 * 4. `not-wanted` — 일치 칸이 없거나 닳은 아이템(:733-744).
 * 5. `no-reward` — 짝 칸이 0. 내놓은 아이템만 사라진다(:746-755).
 * 6. `reward-missing` — 짝 칸 템플릿이 없음(:756). 원본은 무응답이고 포트는 핸들러가 오류로 답한다(D7).
 * 7. `quest-reward` — 보상이 이미 완료한 임무의 아이템(:758-761). 처음이면 통과하고 기록·보상은 핸들러가 한다.
 * 8. `reward` — 통과. `template`은 인덱스의 참조 그대로다(:762-772).
 *
 * 원본 목록 구성은 쓰기 색인과 읽기 색인이 달라 빈칸·중복이 있으면 초기화하지 않은 값을 읽는다. 포트는
 * "칸 i가 일치하면 보상은 칸 i+5"로 정의한다(D5). 순수 함수 — 입력을 바꾸지 않는다.
 */

/** 원하는 칸 수이자 원하는 칸에서 짝 보상 칸까지의 거리(`carry[i]` → `carry[i+5]`). */
const WANTED_SLOTS = 5

/** 닳음 문턱의 분모 — `shotsmax/10`(:743). */
const WORN_DIVISOR = 10

/** 일치 판정에 쓰는 이름·별칭·종류. */
type NamedObject = Pick<ObjectInstance, 'name' | 'type'> & { readonly keys: readonly string[] }

/** `judgeTrade` 입력 — 몬스터와 내놓을 아이템은 핸들러가 이미 찾았다. */
export interface TradeInput {
  readonly creature: Pick<CreatureInstance, 'flags' | 'carry'>
  readonly object: NamedObject & Pick<ObjectInstance, 'flags' | 'shotscur' | 'shotsmax'>
  readonly templates: ObjectTemplateIndex
  /** 이미 완료한 임무 번호인가 — `questnum > 0`인 보상에만 묻는다. */
  readonly isQuestDone: (questnum: number) => boolean
}

/** 교환 판정 결과 — 거부·오류 6종과 성공 2종(`no-reward`·`reward`)의 판별 유니온. */
export type TradeOutcome =
  | { readonly kind: 'not-trader' }
  | { readonly kind: 'named' }
  | { readonly kind: 'no-stock' }
  | { readonly kind: 'not-wanted' }
  | { readonly kind: 'no-reward' }
  | { readonly kind: 'reward-missing'; readonly rewardObjnum: number }
  | { readonly kind: 'quest-reward' }
  | { readonly kind: 'reward'; readonly template: ObjectTemplate }

/** 교역 몬스터인가(:695). 핸들러가 아이템 해석보다 먼저 부른다. */
export function isTrader(creature: Pick<CreatureInstance, 'flags'>): boolean {
  return F_ISSET(creature.flags, MTRADE)
}

/** 닳은 아이템인가(:743) — C 정수 나눗셈(0 쪽 절단). MISC는 충전을 보지 않는다. */
export function isWornOut(object: Pick<ObjectInstance, 'type' | 'shotscur' | 'shotsmax'>): boolean {
  return object.shotscur <= Math.trunc(object.shotsmax / WORN_DIVISOR) && object.type !== MISC
}

/**
 * 이름과 첫 별칭이 모두 같은가(:737). 템플릿 번호는 보지 않는다. 별칭이 빈 원하는 아이템은 종류(type)도
 * 본다(포트 전용) — 대장간 무기는 이름을 플레이어가 정하고 별칭이 비어 이름만 맞춘 위조품이 통과한다. 별칭이
 * 있으면 위조할 수 없고, 월드에 종류가 템플릿과 다른 정품(용의 팔찌)이 있어 종류를 보지 않는다.
 */
function isSameKind(object: NamedObject, template: NamedObject): boolean {
  const alias = template.keys[0] ?? ''
  return (
    object.name === template.name &&
    (object.keys[0] ?? '') === alias &&
    (alias !== '' || object.type === template.type)
  )
}

/**
 * 내놓은 아이템과 일치하는 첫 원하는 칸 번호(0..4)를 돌려준다(:714-741). 없으면 `undefined`.
 * 빈칸, 앞 칸과 같은 번호, 템플릿이 없는 칸은 건너뛴다. 같은 번호 건너뛰기는 원본 중복 제거(:718-721)를
 * 옮긴 것으로 결과에는 영향이 없다(같은 번호면 앞 칸이 먼저 일치한다).
 */
export function findTradeSlot(
  carry: readonly number[],
  object: NamedObject,
  templates: ObjectTemplateIndex,
): number | undefined {
  const wanted = carry.slice(0, WANTED_SLOTS)
  const slot = wanted.findIndex((objnum, index) => {
    if (objnum <= 0 || wanted.indexOf(objnum) < index) return false
    const template = templates.get(objnum)
    return template !== undefined && isSameKind(object, template)
  })
  return slot === -1 ? undefined : slot
}

/** 교환 한 건을 판정한다(§1.1.1 T4·T6~T13). */
export function judgeTrade(input: TradeInput): TradeOutcome {
  const { creature, object, templates } = input
  if (!isTrader(creature)) return { kind: 'not-trader' }
  if (F_ISSET(object.flags, ONAMED)) return { kind: 'named' }

  const carry = creature.carry ?? []
  if (!carry.slice(0, WANTED_SLOTS).some((objnum) => objnum > 0)) return { kind: 'no-stock' }

  const slot = findTradeSlot(carry, object, templates)
  if (slot === undefined || isWornOut(object)) return { kind: 'not-wanted' }

  const rewardObjnum = carry[slot + WANTED_SLOTS] ?? 0
  if (rewardObjnum === 0) return { kind: 'no-reward' }

  const template = templates.get(rewardObjnum)
  if (template === undefined) return { kind: 'reward-missing', rewardObjnum }
  if (template.questnum > 0 && input.isQuestDone(template.questnum)) return { kind: 'quest-reward' }
  return { kind: 'reward', template }
}
