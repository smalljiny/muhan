// 좁은 화면에서 아래에서 여는 `설정` 패널. 설정 표를 여는 `캐릭터 설정`, 이 브라우저의 표시 설정 셋, 터치 배치의
// 자주 쓰는 명령, `로그아웃`을 차례로 둔다. 표시 설정과 자주 쓰는 명령, `로그아웃`은 연결 상태와 무관해 미연결이어도 막지 않는다.
import type { MouseEvent } from 'react'

import { ChannelFilter } from './ChannelFilter'
import { FavoriteCommandPicker, type FavoriteCommandPickerProps } from './FavoriteCommandPicker'
import { isRepeatedClick, swallowRepeatedPress } from './pressOnce'
import styles from './SettingsPanel.module.css'
import { SidePanel } from './SidePanel'
import { TellSoundCheckbox } from './TellSoundCheckbox'
import { TextSizePicker } from './TextSizePicker'
import type { ChannelFilterState } from './useChannelFilter'
import type { PressProps } from './useOptionsButton'
import type { PanelSheet } from './usePanelSheet'
import type { FocusHandlers } from './useFocusKeeper'
import type { TellSoundState } from './useTellSound'
import type { TextSizeState } from './useTextSize'

export interface SettingsPanelProps {
  sheet: PanelSheet
  optionsButton: PressProps
  /** 로그아웃을 받지 않으면 null이다. */
  logoutButton: PressProps | null
  channelFilter: ChannelFilterState
  textSize: TextSizeState
  tellSound: TellSoundState
  /** 주지 않으면 자주 쓰는 명령의 구역이 없다. */
  favorites?: FavoriteCommandPickerProps
  focusHandlers: FocusHandlers
}

export function SettingsPanel({
  sheet,
  optionsButton,
  logoutButton,
  channelFilter,
  textSize,
  tellSound,
  favorites,
  focusHandlers,
}: SettingsPanelProps) {
  /** 패널을 닫은 뒤 제 일을 한다. 메뉴의 `설정`을 이어 누른 두 번째 클릭이 여기에 떨어지면 닫지도 않는다. */
  const closingFirst = (onClick: PressProps['onClick']) => (event: MouseEvent) => {
    if (isRepeatedClick(event)) return
    // 패널이 닫히면 그 자리에 로그가 드러난다.
    swallowRepeatedPress()
    sheet.onClose()
    onClick(event)
  }
  return (
    <SidePanel sheet={sheet} role="group" label="설정" side="right" {...focusHandlers}>
      <button
        type="button"
        className={styles.button}
        {...optionsButton}
        onClick={closingFirst(optionsButton.onClick)}
      >
        캐릭터 설정
      </button>
      <ChannelFilter hidden={channelFilter.hidden} onToggle={channelFilter.toggle} />
      <TextSizePicker size={textSize.size} onChoose={textSize.choose} />
      <TellSoundCheckbox on={tellSound.on} onChoose={tellSound.choose} />
      {favorites !== undefined && <FavoriteCommandPicker {...favorites} />}
      {logoutButton !== null && (
        <div className={styles.logout}>
          <button
            type="button"
            className={styles.button}
            {...logoutButton}
            onClick={closingFirst(logoutButton.onClick)}
          >
            로그아웃
          </button>
        </div>
      )}
    </SidePanel>
  )
}
