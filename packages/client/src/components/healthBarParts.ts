// 체력 막대의 대괄호 안 글. 상태 명령의 줄(describeInfoEvent)과 공격이 맞은 줄의 막대(HealthBar)가 함께 쓴다.
import { HP_BAR_CELLS_MAX } from 'shared/protocol'

export interface HealthBarParts {
  /** 남은 칸의 `=`. 막대에서 색을 칠하는 부분이다. */
  readonly filled: string
  /** 빈 칸의 공백. */
  readonly empty: string
}

export function healthBarParts(cells: number): HealthBarParts {
  return { filled: '='.repeat(cells), empty: ' '.repeat(HP_BAR_CELLS_MAX - cells) }
}
