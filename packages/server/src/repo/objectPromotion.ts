import type { ObjectInstanceV1, OwnedObject } from 'shared'
import type { ObjectTemplateIndex } from '../items/objectTemplate.js'

/**
 * v1 소유 문서 → 자기기술 v2 문서 승격(순수 함수).
 *
 * v1 문서는 템플릿 참조(`objnum`)와 런타임값만 싣는다. 승격은 `objnum`으로 템플릿을 찾아
 * 빠진 속성을 채운다.
 *
 * - **저장값 우선**: `_id`·`objnum`·`type`·`value`·`shotscur`·`owner`·`slot`·`equipped`는 문서에
 *   이미 저장된 값이다. 저장 이후 바뀌었을 수 있으므로(인챈트·판매가 변동·충전 소모 등) 템플릿 값으로
 *   덮지 않는다.
 * - **템플릿 출처**: 그 밖의 속성(name·description·keys·weight·adjustment·shotsmax·ndice·sdice·pdice·
 *   armor·wearflag·magicpower·magicrealm·special·questnum·flags·use_output)은 템플릿에서 복사한다. `keys`는
 *   배열을 복사해 템플릿 인덱스와 참조를 분리한다.
 * - v1은 컨테이너 내용물을 싣지 않으므로 `contains`는 빈 배열이다. `schemaVersion`은 2.
 *
 * 템플릿이 없으면 승격할 수 없으므로 `undefined`를 돌려 호출자가 처리를 정한다.
 * 입력 문서·템플릿을 변형하지 않고 새 객체를 반환한다.
 */
export function promoteV1(
  doc: ObjectInstanceV1,
  templates: ObjectTemplateIndex,
): OwnedObject | undefined {
  const template = templates.get(doc.objnum)
  if (template === undefined) return undefined
  return {
    _id: doc._id,
    objnum: doc.objnum,
    owner: { ...doc.owner },
    slot: doc.slot,
    equipped: doc.equipped,
    name: template.name,
    description: template.description,
    keys: [...template.keys],
    type: doc.type,
    value: doc.value,
    weight: template.weight,
    adjustment: template.adjustment,
    shotsmax: template.shotsmax,
    shotscur: doc.shotscur,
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
    schemaVersion: 2,
  }
}
