import type { ItemInstance, ObjectProperties } from 'shared'

/**
 * 디스크 산출물(rooms.json 방 `items[]`·몬스터 `inventory[]`)의 raw 아이템. 오라클 struct object
 * 속성(13 수치 필드 + keys·type·flags 포함)을 전부 싣고 컨테이너 내용물을 `contains`로 중첩한다(#222 G2).
 * `use_output`은 합성 JSON 픽스처 호환을 위해 선택 필드이며 `toItemInstance`가 `''`로 정규화한다
 * (`RawObjectTemplate.keys` 선례). 변환기 산출물은 항상 싣는다.
 */
export type RawItem = Omit<ObjectProperties, 'use_output'> & {
  use_output?: string
  contains: RawItem[]
}

/**
 * raw 아이템을 인메모리 인스턴스로 재귀 변환한다. 결정적·순수(Math.random/Date.now 미사용)이며
 * 입력 raw를 바꾸지 않는다.
 *
 * instanceId 스킴: `${idPrefix}:${path}` — path는 아이템 트리의 인덱스 경로를 점으로 이은 값.
 *   - 방 아이템: idPrefix = 방 id, path = `<k>`. 예: 방50 첫 아이템=`50:0`, 그 첫 중첩=`50:0.0`.
 *   - 몬스터 소지품: idPrefix = 몬스터 instanceId(`<방>:c<n>`), path = `i<k>`.
 *     예: 방135 첫 몬스터의 첫 소지품=`135:c0:i0`, 그 첫 중첩=`135:c0:i0.0`.
 * 방 id가 Map 키로 유일하고 몬스터 instanceId가 전역 유일하며, 경로가 그 안에서 유일하므로
 * 전역 유일성이 보장된다. 방 아이템(`<방>:<숫자>`)과 소지품(`<방>:c<n>:i<k>`)은 방 id 바로 뒤
 * 부분이 숫자와 `c`로 갈려 서로 겹치지 않는다.
 */
export function toItemInstance(raw: RawItem, idPrefix: string, path: string): ItemInstance {
  return {
    instanceId: `${idPrefix}:${path}`,
    name: raw.name,
    description: raw.description,
    // 별칭 배열은 복사한다 — 폐기될 raw 번들이나 같은 raw로 만든 다른 인스턴스와 공유하지 않게.
    keys: [...raw.keys],
    type: raw.type,
    value: raw.value,
    weight: raw.weight,
    adjustment: raw.adjustment,
    shotsmax: raw.shotsmax,
    shotscur: raw.shotscur,
    ndice: raw.ndice,
    sdice: raw.sdice,
    pdice: raw.pdice,
    armor: raw.armor,
    wearflag: raw.wearflag,
    magicpower: raw.magicpower,
    magicrealm: raw.magicrealm,
    special: raw.special,
    questnum: raw.questnum,
    flags: raw.flags,
    use_output: raw.use_output ?? '',
    contains: raw.contains.map((child, i) => toItemInstance(child, idPrefix, `${path}.${i}`)),
  }
}
