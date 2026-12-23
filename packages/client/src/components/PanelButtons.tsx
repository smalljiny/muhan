// 좁은 화면에서 방 패널과 나 패널을 여는 버튼.
import styles from './PanelButtons.module.css'
import type { usePanelSheet } from './usePanelSheet'

export type PanelButtonsProps = Pick<ReturnType<typeof usePanelSheet>, 'openerProps'>

export function PanelButtons({ openerProps }: PanelButtonsProps) {
  return (
    <div className={styles.buttons}>
      <button type="button" className={styles.button} {...openerProps('room')}>
        방
      </button>
      <button type="button" className={styles.button} {...openerProps('self')}>
        나 · 소지품
      </button>
    </div>
  )
}
