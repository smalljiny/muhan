import type { ItemInstance, ObjectProperties } from 'shared'
import { MONEY } from './taxonomy.js'

/**
 * 금화 바닥 아이템 — 오라클 `load_obj(0)`(금화 템플릿) 뒤 이름 `%d냥`·value만 금액으로 덮어쓰는 동작의 단일
 * 출처다. 몬스터 사망 골드 드롭(creature.c:325-327, `combat/deathDistribution.ts`)과 `냥` 버리기
 * (command2.c:1466-1468, `ws/handlers/dropGold.ts`)가 같이 쓴다.
 *
 * 템플릿 인덱스를 주입하는 대신 상수로 미러하고, objects.json id 0과의 일치는 교차 테스트
 * (`combat/deathDistribution.test.ts`)가 지킨다. 나머지 템플릿 속성(설명·type·수치 필드·별칭·flags·사용 문구)을 그대로
 * 두므로 `줍기 돈`처럼 별칭 지목이 동작한다(#196 D3, #222 G2).
 */

/** 금화 템플릿(objects.json id 0)의 별칭 미러 — 인덱스가 트림·빈 값 제거한 값과 같다(교차 테스트). */
export const GOLD_DROP_KEYS: readonly string[] = Object.freeze(['동전', '돈', '금'])

/** 금화 템플릿(objects.json id 0)의 flags hex 비트필드 미러(교차 테스트). */
export const GOLD_DROP_FLAGS = '0800000000000000'

/**
 * 금화 템플릿(objects.json id 0)의 이름·value·별칭 외 속성 미러(교차 테스트). 이름과 value는 드롭마다
 * 금액으로 덮어쓰고, 별칭은 드롭마다 새 배열로 복사해야 하므로 여기 두지 않는다.
 */
export const GOLD_DROP_PROPERTIES: Readonly<Omit<ObjectProperties, 'name' | 'value' | 'keys'>> =
  Object.freeze({
    description: '보고있으면 마냥 행복합니다',
    type: MONEY,
    weight: 1,
    adjustment: 0,
    shotsmax: 1,
    shotscur: 1,
    ndice: 0,
    sdice: 0,
    pdice: 0,
    armor: 0,
    wearflag: 0,
    magicpower: 0,
    magicrealm: 0,
    special: 0,
    questnum: 0,
    flags: GOLD_DROP_FLAGS,
    use_output: '번쩍이는 동전이 있습니다',
  })

/**
 * 금액 `amount`의 금화 바닥 아이템을 만든다. 이름은 오라클 `"%d냥"`, value는 금액이다. 별칭·내용물은 호출마다
 * 새 배열이라 상수나 다른 인스턴스와 공유되지 않는다. 순수 함수 — instanceId는 호출자가 정한다.
 */
export function makeMoneyItem(amount: number, instanceId: string): ItemInstance {
  return {
    ...GOLD_DROP_PROPERTIES,
    instanceId,
    name: `${amount}냥`,
    value: amount,
    keys: [...GOLD_DROP_KEYS],
    contains: [],
  }
}
