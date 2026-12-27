// 서버에 물어보는 화면의 버튼. 한 번 누르면 한 번만 부르고, 답을 기다리는 동안에는 눌리지 않는다.
import type { ComponentPropsWithRef } from 'react'

import styles from './AwaitingButton.module.css'
import { isRepeatedClick, preventHeldEnter } from './pressOnce'

export interface AwaitingButtonProps extends Omit<
  ComponentPropsWithRef<'button'>,
  'type' | 'onClick' | 'onKeyDown'
> {
  /** 앞서 보낸 명령의 답을 기다리는 중인지. disabled로 막으면 초점을 잃어, 거부된 뒤 키보드로 이어 갈 수 없다. */
  awaiting: boolean
  onPress: () => void
}

export function AwaitingButton({
  awaiting,
  onPress,
  className = '',
  ...rest
}: AwaitingButtonProps) {
  return (
    <button
      {...rest}
      type="button"
      className={`${styles.button} ${className}`}
      aria-disabled={awaiting || undefined}
      onKeyDown={preventHeldEnter}
      onClick={(event) => {
        if (!awaiting && !isRepeatedClick(event)) onPress()
      }}
    />
  )
}
