// 이웃한 같은 이름을 `<이름> N개`로 묶는 순수 함수 모음.
// 소지품 조회 로그(describeEvent)와 인벤토리 패널이 같은 묶음 규칙을 쓰도록 공용으로 둔다.
// adjustment가 와이어에 없어 이름만으로 묶는다(spec D8 known-divergence).
// 순환 import를 피하려 wsClient 등 다른 모듈을 import하지 않는다.

export interface NameGroup {
  readonly name: string
  readonly count: number
}

/** 이웃한 같은 이름을 하나의 묶음으로 센다. 떨어져 있는 같은 이름은 별도 묶음으로 남긴다. */
export function groupAdjacentNames(names: readonly string[]): readonly NameGroup[] {
  return names.reduce<readonly NameGroup[]>((groups, name) => {
    const last = groups.at(-1)
    if (last !== undefined && last.name === name) {
      return [...groups.slice(0, -1), { name, count: last.count + 1 }]
    }
    return [...groups, { name, count: 1 }]
  }, [])
}

/** 묶음의 표시 문자열. 2개 이상이면 `<이름> N개`, 하나면 이름만 쓴다. */
export function formatNameGroup({ name, count }: NameGroup): string {
  return count >= 2 ? `${name} ${count}개` : name
}

/** 이웃한 같은 이름을 묶어 쉼표로 잇는다(`단검 2개, 방패`). */
export function formatNameList(names: readonly string[]): string {
  return groupAdjacentNames(names).map(formatNameGroup).join(', ')
}
