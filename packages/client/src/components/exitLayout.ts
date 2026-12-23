// 출구 이름을 4열 3행 자리와 그 밖의 출구로 나눈다. 이름은 월드 데이터의 출구 이름 그대로다(`북쪽`이나 `아래`는 없다).

export type ExitCell =
  /** 갈 수 있는 방위. */
  | { readonly kind: 'exit'; readonly name: string }
  /** 이 방에 없는 방위. */
  | { readonly kind: 'none'; readonly name: string }
  /** 방위가 없는 빈칸. */
  | { readonly kind: 'blank' }

export interface ExitLayout {
  /** 1행부터 왼쪽에서 오른쪽으로 12칸. */
  readonly cells: readonly ExitCell[]
  /** 자리가 없는 출구. 받은 순서다. */
  readonly others: readonly string[]
}

const GRID: readonly (string | null)[] = [
  ...['북서', '북', '북동', '위'],
  ...['서', null, '동', null],
  ...['남서', '남', '남동', '밑'],
]

export function exitLayout(exits: readonly string[]): ExitLayout {
  const open = new Set(exits)
  const cells = GRID.map((name): ExitCell => {
    if (name === null) return { kind: 'blank' }
    return { kind: open.has(name) ? 'exit' : 'none', name }
  })
  // 같은 방위가 두 번 오면 두 번째부터는 자리가 없으므로 그 밖의 출구로 남긴다.
  const others = exits.filter(
    (name, index) => !GRID.includes(name) || exits.indexOf(name) !== index,
  )
  return { cells, others }
}

/** 목록의 키. 같은 이름이 몇 번째인지로 가려, 옮긴 방에서 순서가 달라져도 같은 출구의 버튼과 초점이 남는다. */
export function exitKeys(names: readonly string[]): readonly string[] {
  return names.map(
    (name, index) => `${name}:${names.slice(0, index).filter((other) => other === name).length}`,
  )
}
