// 터치 배치의 `설정` 패널에서 추천 줄에 버튼으로 둘 명령을 넣고 빼는 구역(favorite-command-buttons 스펙 §3.3). props
// 주입만으로 동작하는 순수 컴포넌트다 — 목록의 상태와 저장은 useFavoriteCommands가, 후보는 favoriteCandidates가 맡는다.
// - 서버로 보내는 것이 없어 미연결이어도 조작을 막지 않는다.
// - 누르면 행이 사라지고 아래의 행이 그 자리로 온다. 이어 두드린 손가락이 다른 명령을 넣거나 빼지 않게, 두 목록이 막음
//   하나를 함께 쓴다.
// - 누른 버튼이 사라지면 초점은 SidePanel이 패널로 옮긴다.
import { useId, type MouseEvent } from 'react'

import { FAVORITES_MAX } from '../commandLine/favoriteCommands'
import styles from './FavoriteCommandPicker.module.css'
import panel from './panel.module.css'
import type { FavoriteCommandsState } from './useFavoriteCommands'
import { useStrayTapGuard } from './useStrayTapGuard'

export interface FavoriteCommandPickerProps extends FavoriteCommandsState {
  /** 넣을 수 있는 최근 명령. 최근 것부터다. */
  readonly candidates: readonly string[]
}

interface CommandListProps {
  readonly headingId: string
  readonly commands: readonly string[]
  /** 목록이 비었을 때의 안내. */
  readonly empty: string
  readonly action: '넣기' | '빼기'
  readonly disabled?: boolean
  readonly onPress: (event: MouseEvent, text: string) => void
}

function CommandList({
  headingId,
  commands,
  empty,
  action,
  disabled = false,
  onPress,
}: CommandListProps) {
  if (commands.length === 0) return <p className={panel.empty}>{empty}</p>
  return (
    <ul role="list" aria-labelledby={headingId} className={panel.list}>
      {commands.map((text) => (
        <li key={text} className={panel.row}>
          <span className={panel.name}>{text}</span>{' '}
          <button
            type="button"
            className={panel.action}
            aria-label={`${text} ${action}`}
            disabled={disabled}
            onClick={(event) => onPress(event, text)}
          >
            {action}
          </button>
        </li>
      ))}
    </ul>
  )
}

export function FavoriteCommandPicker({
  commands,
  candidates,
  add,
  remove,
}: FavoriteCommandPickerProps) {
  const headingId = useId()
  const recentId = useId()
  const isStrayTap = useStrayTapGuard(true)
  const full = commands.length >= FAVORITES_MAX
  return (
    <section aria-labelledby={headingId} className={styles.picker}>
      <div className={panel.section}>
        <h2 id={headingId} className={panel.title}>
          자주 쓰는 명령
        </h2>
        <CommandList
          headingId={headingId}
          commands={commands}
          empty="아래에서 골라 넣으면 버튼으로 나옵니다"
          action="빼기"
          onPress={(event, text) => {
            if (!isStrayTap(event, `remove:${text}`)) remove(text)
          }}
        />
      </div>
      <div className={panel.section}>
        <h3 id={recentId} className={panel.title}>
          최근에 쓴 명령
        </h3>
        {full && <p className={panel.empty}>다섯 개까지 넣을 수 있습니다</p>}
        <CommandList
          headingId={recentId}
          commands={candidates}
          empty="명령을 한 번 쓰면 여기서 고를 수 있습니다"
          action="넣기"
          disabled={full}
          onPress={(event, text) => {
            if (!isStrayTap(event, `add:${text}`)) add(text)
          }}
        />
      </div>
    </section>
  )
}
