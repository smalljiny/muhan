// 출구와 가는 곳을 인접 지도의 자리와 그 밖의 출구로 나눈다. 이름은 월드 데이터의 출구 이름 그대로다(`북쪽`이나 `아래`는 없다).

export interface ExitTo {
  readonly name: string
  /** 가는 곳의 이름. 안 가 본 곳은 null이고, 이름이 없는 방은 빈 문자열이다. */
  readonly place: string | null
}

export interface ExitSpot extends ExitTo {
  /** 출구가 없는 줄을 접은 뒤의 칸. `위`와 `밑`은 칸이 아니라 지도 아래(floor)에 둔다. */
  readonly at: Readonly<{ row: number; column: number }> | 'floor'
}

export interface ExitLayout {
  /** 접고 남은 줄의 수. 1부터 3까지다. */
  readonly rowCount: number
  /** 지금 방이 있는 줄. 열은 늘 가운데다. */
  readonly hereRow: number
  /** 방향이 있는 출구. 읽는 차례다. */
  readonly spots: readonly ExitSpot[]
  /** 자리가 없는 출구. 받은 순서다. */
  readonly others: readonly ExitTo[]
}

const FLOOR = 'floor'
const HERE_ROW = 1
const HERE_COLUMN = 1

/** 읽는 차례로 적은 방향과, 접기 전의 줄과 열. */
const DIRECTIONS = new Map<string, readonly [row: number, column: number] | typeof FLOOR>([
  ['북서', [0, 0]],
  ['북', [0, 1]],
  ['북동', [0, 2]],
  ['위', FLOOR],
  ['서', [1, 0]],
  ['동', [1, 2]],
  ['남서', [2, 0]],
  ['남', [2, 1]],
  ['남동', [2, 2]],
  ['밑', FLOOR],
])

/** 출구 이름의 방향. x는 동쪽, y는 남쪽이 양수다. 방위가 아닌 이름(`위`, `밑`, `문` 따위)이면 undefined다. */
export function compassOf(name: string): Readonly<{ x: number; y: number }> | undefined {
  const at = DIRECTIONS.get(name)
  if (at === undefined || at === FLOOR) return undefined
  return { x: at[1] - HERE_COLUMN, y: at[0] - HERE_ROW }
}

/** exits와 exitPlaces는 순서로 짝짓는다. 한 방에 이름이 같은 출구가 둘일 수 있다. */
export function exitLayout(
  exits: readonly string[],
  exitPlaces: readonly (string | null)[],
): ExitLayout {
  const all = exits.map((name, index): ExitTo => ({ name, place: exitPlaces[index] ?? null }))
  const usedRows = new Set([HERE_ROW])
  for (const name of exits) {
    const at = DIRECTIONS.get(name)
    if (at !== undefined && at !== FLOOR) usedRows.add(at[0])
  }
  const rows = [...usedRows].sort()

  const spots = [...DIRECTIONS].flatMap(([direction, at]): ExitSpot[] => {
    const exit = all.find(({ name }) => name === direction)
    if (exit === undefined) return []
    return [{ ...exit, at: at === FLOOR ? at : { row: rows.indexOf(at[0]), column: at[1] } }]
  })
  // 같은 방향이 두 번 오면 두 번째부터는 자리가 없으므로 그 밖의 출구로 남긴다.
  const others = all.filter(
    ({ name }, index) => !DIRECTIONS.has(name) || exits.indexOf(name) !== index,
  )
  return { rowCount: rows.length, hereRow: rows.indexOf(HERE_ROW), spots, others }
}

/** 목록의 키. 같은 이름이 몇 번째인지로 가려, 옮긴 방에서 순서가 달라져도 같은 출구의 버튼과 초점이 남는다. */
export function exitKeys(names: readonly string[]): readonly string[] {
  return names.map(
    (name, index) => `${name}:${names.slice(0, index).filter((other) => other === name).length}`,
  )
}
