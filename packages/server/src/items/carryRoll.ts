import type { ItemInstance } from 'shared'
import { F_ISSET, MNRGLD } from '../world/hexFlags.js'
import type { WorldMrand } from '../world/worldRng.js'
import type { CarryRoller, CarryRollInput, CarryValueMode } from '../world/creatureFactory.js'
import type { ObjectTemplate, ObjectTemplateIndex } from './objectTemplate.js'
import { applyRandEnchant } from './enchant.js'
import { needsRandEnchant } from './flags.js'

/**
 * 몬스터 소지품 굴림기 — 템플릿에서 생기는 몬스터가 `carry[10]`으로 소지품을 갖고 생기게 한다.
 *
 * 오라클 절차(perm 리스폰 room.c:357-376, random 배회 update.c:160-182, 소환 creature.c:855-877 공통):
 *   1. `mrand(1,100)`이 90 미만이면 1회, 96 미만이면 2회, 나머지는 3회 시도한다.
 *   2. 시도마다 슬롯을 뽑는다. MNRGLD면 `mrand(0,49)`를 굴려 9를 넘으면 그 시도를 버리고,
 *      아니면 `mrand(0,9)`다.
 *   3. 슬롯 값이 0이면 그 시도는 빈손이다(다시 뽑지 않는다). 같은 슬롯이 다시 나오면 같은 물건을
 *      여러 개 갖는다.
 *   4. 템플릿으로 새 아이템을 만들고 ORENCH면 `rand_enchant`를 적용한다.
 *   5. random·소환(`'jitter'`)만 `value = mrand(value*9/10, value*11/10)`을 적용한다(C 정수 나눗셈 → trunc).
 * 금화 굴림은 이 굴림기가 끝난 뒤 팩토리가 한다.
 *
 * 없는 템플릿: `carry`가 가리키는 번호가 템플릿 인덱스에 없으면(이름이 비어 objects.json에서 빠진 번호,
 * type>14 게시판 물건) 그 시도는 빈손으로 끝낸다. 부팅·스폰을 실패시키지 않으며, 원본과 달리
 * 인챈트·값 굴림도 하지 않는다. 아이템 순번 `n`은 실제로 만든 아이템만 센다.
 *
 * perm 리스폰에 값 변동이 없는 이유: 오라클 room.c의 perm 경로에는 값 굴림 줄이 없다(update.c·
 * creature.c에만 있다). 원본 동작을 따라 `'fixed'`는 템플릿 값을 그대로 쓴다.
 *
 * 아이템 id는 `${creatureInstanceId}:i${n}`이다. `keys`·`contains`는 아이템마다 새 배열로 만든다.
 */

/** 시도 횟수 경계 — `mrand(1,100)`이 이 값 미만이면 해당 횟수. */
const ONE_TRY_BELOW = 90
const TWO_TRIES_BELOW = 96

/** carry 슬롯 수와 MNRGLD 몬스터의 슬롯 굴림 상한(오라클 `mrand(0,49)`). */
const CARRY_SLOTS = 10
const MNRGLD_SLOT_MAX = 49

/** 1단계 — 시도 횟수를 굴린다. */
function rollTryCount(mrand: WorldMrand): number {
  const draw = mrand(1, 100)
  if (draw < ONE_TRY_BELOW) return 1
  if (draw < TWO_TRIES_BELOW) return 2
  return 3
}

/** 2단계 — 슬롯을 뽑는다. MNRGLD 몬스터가 유효 범위(0~9) 밖을 뽑으면 undefined(시도 버림). */
function rollSlot(creatureFlags: string, mrand: WorldMrand): number | undefined {
  if (!F_ISSET(creatureFlags, MNRGLD)) return mrand(0, CARRY_SLOTS - 1)
  const slot = mrand(0, MNRGLD_SLOT_MAX)
  return slot < CARRY_SLOTS ? slot : undefined
}

/** 템플릿 → 새 아이템 인스턴스. 템플릿 번호(`objnum`)는 싣지 않고, 배열은 새로 만든다. */
function instantiate(template: ObjectTemplate, instanceId: string): ItemInstance {
  return {
    instanceId,
    name: template.name,
    description: template.description,
    keys: [...template.keys],
    type: template.type,
    value: template.value,
    weight: template.weight,
    adjustment: template.adjustment,
    shotsmax: template.shotsmax,
    shotscur: template.shotscur,
    ndice: template.ndice,
    sdice: template.sdice,
    pdice: template.pdice,
    armor: template.armor,
    wearflag: template.wearflag,
    magicpower: template.magicpower,
    magicrealm: template.magicrealm,
    special: template.special,
    questnum: template.questnum,
    flags: template.flags,
    use_output: template.use_output,
    contains: [],
  }
}

/** 4·5단계 — 새 아이템에 인챈트(ORENCH)와 값 변동(`'jitter'`)을 차례로 적용한다. */
function finishItem(
  item: ItemInstance,
  valueMode: CarryValueMode,
  mrand: WorldMrand,
): ItemInstance {
  const enchanted = needsRandEnchant(item.flags) ? applyRandEnchant(item, mrand) : item
  if (valueMode === 'fixed') return enchanted
  const v = enchanted.value
  return { ...enchanted, value: mrand(Math.trunc((v * 9) / 10), Math.trunc((v * 11) / 10)) }
}

/** 시도 한 번 — 슬롯을 뽑아 아이템을 만들거나 빈손(undefined)으로 끝낸다. */
function rollOnce(
  templates: ObjectTemplateIndex,
  mrand: WorldMrand,
  input: CarryRollInput,
  n: number,
): ItemInstance | undefined {
  const slot = rollSlot(input.creatureFlags, mrand)
  if (slot === undefined) return undefined
  const objnum = input.carry[slot] ?? 0
  if (objnum === 0) return undefined
  const template = templates.get(objnum)
  if (template === undefined) return undefined
  const item = instantiate(template, `${input.creatureInstanceId}:i${n}`)
  return finishItem(item, input.valueMode, mrand)
}

/** 아이템 템플릿 인덱스와 `mrand`로 소지품 굴림기를 만든다. 생성 시에는 `mrand`를 부르지 않는다. */
export function createCarryRoller(templates: ObjectTemplateIndex, mrand: WorldMrand): CarryRoller {
  return (input) => {
    const items: ItemInstance[] = []
    const tries = rollTryCount(mrand)
    for (let k = 0; k < tries; k++) {
      const item = rollOnce(templates, mrand, input, items.length)
      if (item !== undefined) items.push(item)
    }
    return items
  }
}
