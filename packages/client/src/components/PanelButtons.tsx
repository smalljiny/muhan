// 좁은 화면에서 방 패널과 나 패널을 여는 버튼과, 설정 표를 여는 버튼, 로그아웃하는 버튼.
import styles from './PanelButtons.module.css'
import type { OptionsButtonProps } from './useOptionsButton'
import type { usePanelSheet } from './usePanelSheet'

export interface PanelButtonsProps extends Pick<
  ReturnType<typeof usePanelSheet>,
  'openerProps' | 'dismiss'
> {
  optionsButton: OptionsButtonProps | null
  logoutButton: OptionsButtonProps | null
  /** 글쓰기 칸이 열려 누르거나 초점이 갈 수 없는지. */
  inert: boolean
}

export function PanelButtons({
  openerProps,
  dismiss,
  optionsButton,
  logoutButton,
  inert,
}: PanelButtonsProps) {
  return (
    <div className={styles.buttons} inert={inert}>
      <button type="button" className={styles.button} {...openerProps('room')}>
        방
      </button>
      <button type="button" className={styles.button} {...openerProps('self')}>
        나 · 소지품
      </button>
      {optionsButton !== null && (
        <button
          type="button"
          className={styles.button}
          {...optionsButton}
          onClick={(event) => {
            // 누른 버튼에 초점을 주지 않는 브라우저가 있어, 초점이 들어올 때 닫는 것에 기대지 않는다.
            dismiss()
            optionsButton.onClick(event)
          }}
        >
          설정
        </button>
      )}
      {logoutButton !== null && (
        <button type="button" className={styles.button} {...logoutButton}>
          로그아웃
        </button>
      )}
    </div>
  )
}
