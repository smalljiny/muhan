// 처음 들어온 사람의 안내(web-client-first-steps 스펙 §3.1) — 기본 명령을 치는 법을 로그 안의 표와 같은 상자에 적는다.
// 명령은 치는 법을 보이는 글이라 버튼으로 만들지 않는다. 버튼은 추천 줄에 있다.
import { Fragment } from 'react'

import styles from './FirstSteps.module.css'
import { TableSection } from './LogTableParts'
import tableStyles from './LogTableView.module.css'

interface Step {
  /** 칠 글. 하나의 일에 여럿이면 나란히 적는다. */
  readonly commands: readonly string[]
  readonly effect: string
}

const STEPS: readonly Step[] = [
  { commands: ['봐'], effect: '지금 있는 곳을 둘러봅니다' },
  { commands: ['동', '서', '남', '북'], effect: '그쪽으로 갑니다' },
  { commands: ['늑대 공격'], effect: '대상을 먼저 쓰고 할 일을 뒤에 씁니다' },
  { commands: ['안녕하세요 말'], effect: '같은 방에 있는 사람에게 말합니다' },
  { commands: ['도움말'], effect: '명령을 모두 봅니다' },
]

interface FirstStepsProps {
  onDismiss: () => void
}

export function FirstSteps({ onDismiss }: FirstStepsProps) {
  return (
    <li>
      <TableSection title="처음 오셨나요?" note={null}>
        <dl className={styles.steps}>
          {STEPS.map(({ commands, effect }) => (
            <div key={effect} className={styles.step}>
              <dt className={styles.commands}>
                {commands.map((command, index) => (
                  <Fragment key={command}>
                    {index > 0 && ' '}
                    <code>{command}</code>
                  </Fragment>
                ))}
              </dt>
              <dd className={styles.effect}>{effect}</dd>
            </div>
          ))}
        </dl>
        <div className={tableStyles.actions}>
          <button type="button" onClick={onDismiss}>
            다시 보지 않기
          </button>
        </div>
      </TableSection>
    </li>
  )
}
