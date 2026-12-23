// 로그 아래의 입력 영역 — 행동 버튼, 명령 입력란, 접어 둔 추가 입력.
// 좁은 화면에서는 맨 위에 출구 줄, 맨 아래에 패널을 여는 버튼이 더 온다.
// 추가 입력에는 주문·말·설정 폼과 채널 표시가 있다. 접혀 있어도 마운트돼 있어 쓰던 글이 남는다.
// 결과는 로그에, 거부는 오류 배너에 보인다. 방이 없어도 명령은 보낼 수 있어 그대로 그린다.
import { useState, type ReactNode } from 'react'

import { typedLine } from '../commandLine/commandHistory'
import type { GameActions } from '../useGameActions'
import type { RoomState } from '../transport/wsClient'
import { ActionBar } from './ActionBar'
import { CastForm } from './CastForm'
import { ChannelFilter } from './ChannelFilter'
import { CommandInput, type CommandInputProps } from './CommandInput'
import styles from './InputArea.module.css'
import { OptionsForm } from './OptionsForm'
import { SayInput } from './SayInput'
import type { ChannelFilterState } from './useChannelFilter'

// 방이 없을 때 CastForm에 넘길 빈 목록 — 렌더마다 새 배열을 만들지 않게 모듈 상수로 둔다.
const NO_CREATURES: RoomState['creatures'] = []
const NO_OCCUPANTS: RoomState['occupants'] = []

export type CommandLineProps = Omit<CommandInputProps, 'disabled' | 'line' | 'onLineChange'>

export interface InputAreaProps {
  room: RoomState | null
  selfCharacterId: string | null
  actions: GameActions
  commandLine: CommandLineProps
  channelFilter: ChannelFilterState
  /** 미연결 시 송신 차단. 로컬 표시 설정인 채널 표시는 막지 않는다. */
  disabled: boolean
  /** 영역 안의 무엇이든 초점을 받으면 부른다. */
  onFocus: () => void
  exitRow: ReactNode
  panelButtons: ReactNode
}

export function InputArea({
  commandLine,
  disabled,
  onFocus,
  exitRow,
  panelButtons,
  ...extra
}: InputAreaProps) {
  const { actions } = extra
  const [line, setLine] = useState(() => typedLine(''))
  return (
    <div className={styles.area} onFocus={onFocus}>
      <div className={styles.content}>
        {exitRow}
        <ActionBar
          onTrain={actions.train}
          onListInventory={actions.listInventory}
          onFlee={actions.flee}
          onHide={actions.hide}
          onUpDmg={actions.upDmg}
          disabled={disabled}
        />
        <CommandInput {...commandLine} line={line} onLineChange={setLine} disabled={disabled} />
        <ExtraInputs {...extra} disabled={disabled} />
        {panelButtons}
      </div>
    </div>
  )
}

function ExtraInputs({
  room,
  selfCharacterId,
  actions,
  channelFilter,
  disabled,
}: Omit<InputAreaProps, 'commandLine' | 'onFocus' | 'exitRow' | 'panelButtons'>) {
  return (
    <details className={styles.details}>
      <summary className={styles.summary}>추가 입력</summary>
      <div className={styles.extra}>
        {/* 방이 없으면 대상은 `자신`뿐이다. 본인 제외는 CastForm이 맡는다. */}
        <CastForm
          creatures={room?.creatures ?? NO_CREATURES}
          occupants={room?.occupants ?? NO_OCCUPANTS}
          selfCharacterId={selfCharacterId}
          onCast={actions.cast}
          disabled={disabled}
        />
        <SayInput onSay={actions.say} disabled={disabled} />
        <OptionsForm onSet={actions.setWimpy} onClear={actions.clearWimpy} disabled={disabled} />
        <ChannelFilter hidden={channelFilter.hidden} onToggle={channelFilter.toggle} />
      </div>
    </details>
  )
}
