// 싸우는 동안 `도망` 바로 뒤에 두는 버튼. `공격`이 먼저고, 마지막에 쓴 기술이나 주문이 있으면 그 뒤에 있다. 약의 `마셔`는
// 끝에 있다.
// - 누른 뒤에도 남아 이어 누르는 버튼이라, 이어 누른 click도 누를 때마다 보낸다. Enter를 누르고 있는 것만 막는다.
// - `마셔`는 누를 때마다 약이 줄어, 보낸 뒤 700ms 안에 다시 누른 것을 보내지 않는다. 키보드로 눌러도, 약의 이름이
//   달라도 같다.
// - `공격`이 아닌 버튼은 막 온 때의 누름을 보내지 않는다. `공격`은 이미 싸우는 상대에게 하는 것이라 막 온 때에도 보낸다.
// - 누른 자리와 막 온 때는 줄 전체에서 세므로 SuggestionBar가 가드로 넘긴다.
import type { MouseEvent } from 'react'

import { fightKeyOf, type FightButton } from '../commandLine/fightButtons'
import { preventHeldEnter } from './pressOnce'
import styles from './SuggestionBar.module.css'

/** 이어 누르는 버튼의 누름을 거르는 것. 자주 쓰는 명령(FavoriteButtons)도 함께 쓴다. key는 버튼의 키다. */
export interface ButtonPressGuard {
  /** 다른 것을 두드리던 자리에 온 것이거나, 줄이 저절로 바뀐 직후면 참. */
  blocks: (event: MouseEvent, key: string) => boolean
  /** 막 온 버튼을 눌렀으면 참. */
  pressArrival: (key: string, at: number) => boolean
  /**
   * 누른 자리를 적는다. 막 온 버튼이거나 거듭 눌러 보내지 않은 누름도 적어, 이어 두드리는 동안 그 자리로 온 것이
   * 나가지 않게 한다.
   */
  note: (event: MouseEvent, key: string) => void
  /**
   * 이 시계로 보낸 지 얼마 지나지 않았으면 참. 아니면 이때를 보낸 때로 적으므로, 다른 것이 막지 않은 뒤에만 부른다.
   */
  blocksRepeat: (key: string, clock: string, at: number) => boolean
  /** 보낸 버튼을 적는다. */
  noteSent: (key: string) => void
}

interface FightButtonsProps {
  buttons: readonly FightButton[]
  guard: ButtonPressGuard
  onPress: (button: FightButton) => void
  /** 미연결 시 송신 차단. */
  disabled: boolean | undefined
}

export function FightButtons({ buttons, guard, onPress, disabled }: FightButtonsProps) {
  const press = (button: FightButton, event: MouseEvent): void => {
    const key = fightKeyOf(button)
    if (guard.blocks(event, key)) return
    guard.note(event, key)
    if (button.kind !== 'attack' && guard.pressArrival(key, event.timeStamp)) return
    if (button.kind === 'drink' && guard.blocksRepeat(key, 'drink', event.timeStamp)) return
    guard.noteSent(key)
    onPress(button)
  }

  return buttons.map((button) => (
    <button
      key={fightKeyOf(button)}
      type="button"
      className={`${styles.button} ${button.kind === 'spell' ? styles.cast : styles.action}`}
      disabled={disabled}
      // 다른 곳에 둔 초점을 버튼이 가져가지 않게 한다.
      onMouseDown={(event) => event.preventDefault()}
      onKeyDown={preventHeldEnter}
      onClick={(event) => press(button, event)}
    >
      {button.label}
    </button>
  ))
}
