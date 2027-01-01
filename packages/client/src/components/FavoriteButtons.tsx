// 추천 줄에서 싸움 버튼 뒤에 두는 자주 쓰는 명령(favorite-command-buttons 스펙 §3.4, §3.5). 이름표는 넣은 글 그대로다.
// - 누른 뒤에도 남는 버튼이라 막 온 때와 누르던 자리의 누름을 싸움 버튼의 기술처럼 거른다.
// - 약을 마시거나 물건을 파는 명령일 수 있어, 보낸 뒤 700ms 안에 같은 버튼을 다시 누른 것은 보내지 않는다. 시계는
//   버튼마다 따로라 서로 다른 명령을 차례로 누르는 것은 막지 않는다.
import type { MouseEvent } from 'react'

import { favoriteKeyOf } from '../commandLine/favoriteCommands'
import type { ButtonPressGuard } from './FightButtons'
import { preventHeldEnter } from './pressOnce'
import styles from './SuggestionBar.module.css'

/** 추천 줄에 둘 자주 쓰는 명령. */
export interface FavoriteLine {
  /** 넣은 차례. 같은 글이 둘 있지 않다. */
  commands: readonly string[]
  /** 이 글을 친 것처럼 보낸다. */
  onPress: (text: string) => void
}

interface FavoriteButtonsProps extends FavoriteLine {
  guard: ButtonPressGuard
  /** 미연결 시 송신 차단. */
  disabled: boolean | undefined
}

export function FavoriteButtons({ commands, onPress, guard, disabled }: FavoriteButtonsProps) {
  const press = (text: string, event: MouseEvent): void => {
    const key = favoriteKeyOf(text)
    if (guard.blocks(event, key)) return
    // 막 왔거나 거듭 눌러 보내지 않는 누름도 자리는 적는다.
    guard.note(event, key)
    if (guard.pressArrival(key, event.timeStamp)) return
    if (guard.blocksRepeat(key, key, event.timeStamp)) return
    guard.noteSent(key)
    onPress(text)
  }

  return commands.map((text) => (
    <button
      key={favoriteKeyOf(text)}
      type="button"
      className={`${styles.button} ${styles.action} ${styles.favorite}`}
      disabled={disabled}
      // 다른 곳에 둔 초점을 버튼이 가져가지 않게 한다.
      onMouseDown={(event) => event.preventDefault()}
      onKeyDown={preventHeldEnter}
      onClick={(event) => press(text, event)}
    >
      {text}
    </button>
  ))
}
