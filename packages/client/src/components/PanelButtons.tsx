// 좁은 화면에서 방, 나, 설정 패널을 여는 버튼.
import styles from './PanelButtons.module.css'
import { preventHeldEnter } from './pressOnce'
import type { usePanelSheet } from './usePanelSheet'
import type { SettingsFocus } from './useSettingsFocus'

export interface PanelButtonsProps extends Pick<ReturnType<typeof usePanelSheet>, 'openerProps'> {
  settingsFocus: SettingsFocus | undefined
  /** 글쓰기 칸이 열려 누르거나 초점이 갈 수 없는지. */
  inert: boolean
}

export function PanelButtons({ openerProps, settingsFocus, inert }: PanelButtonsProps) {
  const settingsOpener = openerProps('settings')
  return (
    <div className={styles.buttons} inert={inert}>
      <button type="button" className={styles.button} {...openerProps('room')}>
        방
      </button>
      <button type="button" className={styles.button} {...openerProps('self')}>
        나 · 소지품
      </button>
      <button
        type="button"
        className={styles.button}
        {...settingsOpener}
        ref={(element) => {
          settingsOpener.ref(element)
          settingsFocus?.openerRef(element)
        }}
        // 패널의 `캐릭터 설정`을 누르고 있으면 닫힌 뒤의 Enter가 여기로 온다. 그것으로 다시 열지 않는다.
        onKeyDown={preventHeldEnter}
        onFocus={(event) => {
          settingsOpener.onFocus()
          settingsFocus?.handlers.onFocus(event)
        }}
        onBlur={(event) => {
          settingsOpener.onBlur(event)
          settingsFocus?.handlers.onBlur(event)
        }}
      >
        설정
      </button>
    </div>
  )
}
