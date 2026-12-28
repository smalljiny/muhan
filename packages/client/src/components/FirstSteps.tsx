// 처음 들어온 사람의 안내(docs/specs/transport-shell.md 「처음 들어온 사람의 안내」) — 기본 명령을 치는 법을 로그 안의 표와 같은 상자에 적는다.
// 명령은 치는 법을 보이는 글이라 버튼으로 만들지 않는다. 버튼은 추천 줄에 있다.
import { Fragment, type Ref } from 'react'

import styles from './FirstSteps.module.css'
import { TableSection } from './LogTableParts'
import { useTabIndex } from './tabbable'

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
  ref?: Ref<HTMLLIElement>
  onDismiss: () => void
}

export function FirstSteps({ ref, onDismiss }: FirstStepsProps) {
  const tabIndex = useTabIndex()
  return (
    <li ref={ref}>
      <TableSection
        title="처음 오셨나요?"
        note={
          <button type="button" className={styles.dismiss} tabIndex={tabIndex} onClick={onDismiss}>
            다시 보지 않기
          </button>
        }
      >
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
      </TableSection>
    </li>
  )
}
