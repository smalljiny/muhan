// 처음 들어온 사람의 안내(docs/specs/transport-shell.md 「처음 들어온 사람의 안내」) — 로그 안의 표와 같은 상자에 기본 명령을 치는 법을 적는다.
// 입력줄 없이 시작하는 터치 배치에서는 화면에 보이는 버튼의 글자로 누르는 법을 적는다.
// 어느 쪽도 하는 법을 보이는 글이라 버튼으로 만들지 않는다. 진짜 버튼은 화면에 따로 있다.
import { Fragment, type Ref } from 'react'

import styles from './FirstSteps.module.css'
import { TableSection } from './LogTableParts'
import { NextMark } from './NextMark'
import { useTabIndex } from './tabbable'

interface Step {
  /** 앞 칸의 글. 칠 글이고, 터치 배치에서는 화면의 버튼과 같은 글자다. 하나의 일에 여럿이면 나란히 적는다. */
  readonly labels: readonly string[]
  /** 이름 버튼처럼 앞 칸의 끝에 `›`를 붙일지. */
  readonly marksNext?: boolean
  readonly effect: string
}

const TYPED_STEPS: readonly Step[] = [
  { labels: ['봐'], effect: '지금 있는 곳을 둘러봅니다' },
  { labels: ['동', '서', '남', '북'], effect: '그쪽으로 갑니다' },
  { labels: ['늑대 공격'], effect: '대상을 먼저 쓰고 할 일을 뒤에 씁니다' },
  { labels: ['안녕하세요 말'], effect: '같은 방에 있는 사람에게 말합니다' },
  { labels: ['도움말'], effect: '명령을 모두 봅니다' },
]

const TOUCH_STEPS: readonly Step[] = [
  { labels: ['봐'], effect: '지금 있는 곳을 둘러봅니다' },
  { labels: ['동', '서', '남', '북'], effect: '그쪽으로 갑니다' },
  { labels: ['늑대'], marksNext: true, effect: '이름을 누르면 할 일이 나옵니다' },
  { labels: ['입력'], effect: "'안녕하세요 말'처럼 써서 말합니다" },
  { labels: ['메뉴'], effect: '지도, 소지품, 도움말을 엽니다' },
]

interface FirstStepsProps {
  ref?: Ref<HTMLLIElement>
  /** 터치 배치인지. */
  touch?: boolean
  onDismiss: () => void
}

export function FirstSteps({ ref, touch = false, onDismiss }: FirstStepsProps) {
  const tabIndex = useTabIndex()
  const steps = touch ? TOUCH_STEPS : TYPED_STEPS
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
          {steps.map(({ labels, marksNext, effect }) => (
            <div key={effect} className={styles.step}>
              <dt className={styles.commands}>
                {labels.map((label, index) => (
                  <Fragment key={label}>
                    {index > 0 && ' '}
                    <code>
                      {label}
                      {marksNext && <NextMark />}
                    </code>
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
