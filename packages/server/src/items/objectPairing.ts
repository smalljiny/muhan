import type { ObjectInstance, ObjectProperties } from 'shared'
import type { EquippedPair } from './equipStats.js'
import type { ObjectStats } from './objectTemplate.js'

/**
 * 인스턴스 → 착용 쌍 결합 — `EquippedPair`를 만드는 단일 출처.
 *
 * ## 자기기술 인스턴스 (스펙 §3.1·G4)
 *
 * v2 인스턴스는 오라클 `struct object` 속성(이름·별칭·스탯·flags)을 모두 싣는다. 그래서 결합은 템플릿
 * 인덱스를 조회하지 않고 인스턴스 자신을 `projectStats`로 투영해 `template` 자리에 둔다. 템플릿 번호
 * (`objnum`)가 없는 인스턴스도 그대로 쌍이 되며, 결합 결과에서 빠지는 인스턴스는 없다. v1 문서의
 * 템플릿 미해석은 저장소 읽기 경계(`repo/objectRepository.ts`)가 이미 걸러 라이브 상태에 들어오지 않는다.
 *
 * `instance`는 입력 참조 그대로, `template`은 매번 새로 만든 투영 객체다(입력 불변).
 *
 * 착용 여부(`instance.equipped`) 필터는 여기서 하지 않는다 — 결합은 착용·미착용을 구분하지 않는
 * 순수 조회이고, 필터는 소비자(`projectEquipStats`) 책임이다.
 */

/** 인스턴스 하나를 자기 속성의 투영과 짝짓는다. 입력을 변형하지 않고 새 쌍 객체를 반환한다. */
export function pairObject(instance: ObjectInstance): EquippedPair {
  return { instance, template: projectStats(instance) }
}

/**
 * 인스턴스 배열을 결합해 쌍 배열로 만든다. 모든 원소가 쌍이 되고 **입력 순서는 보존**된다.
 *
 * 입력 배열을 변형하지 않고 새 배열을 반환한다.
 */
export function pairObjects(instances: readonly ObjectInstance[]): readonly EquippedPair[] {
  return instances.map(pairObject)
}

/**
 * 인스턴스 속성을 `ObjectStats`로 투영한다 — 템플릿 번호 없이 자기기술 인스턴스에서 바로 스탯을 얻는다.
 *
 * 서술(`description`)과 런타임값(`shotscur`)은 싣지 않는다. 필드를 하나씩 골라 복사하므로 입력이
 * `ObjectProperties`보다 넓은 객체(`_id`·`owner`·`contains`·`instanceId` 등)여도 결과에 새지 않는다.
 * 입력을 변형하지 않고 새 객체를 반환하며, `keys` 배열도 복사해 참조를 분리한다.
 */
export function projectStats(instance: ObjectProperties): ObjectStats {
  return {
    name: instance.name,
    keys: [...instance.keys],
    type: instance.type,
    value: instance.value,
    weight: instance.weight,
    adjustment: instance.adjustment,
    shotsmax: instance.shotsmax,
    ndice: instance.ndice,
    sdice: instance.sdice,
    pdice: instance.pdice,
    armor: instance.armor,
    wearflag: instance.wearflag,
    magicpower: instance.magicpower,
    magicrealm: instance.magicrealm,
    special: instance.special,
    questnum: instance.questnum,
    flags: instance.flags,
  }
}
