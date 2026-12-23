// 로그 아래의 입력 영역 — 추천 버튼, 명령 입력란, 접어 둔 추가 입력.
// 좁은 화면에서는 맨 위에 출구 줄, 맨 아래에 패널을 여는 버튼이 더 온다.
// 추가 입력에는 주문·설정 폼과 채널 표시가 있다. 접혀 있어도 마운트돼 있어 쓰던 글이 남는다.
// 결과는 로그에, 거부는 오류 배너에 보인다. 방이 없어도 명령은 보낼 수 있어 그대로 그린다.
import { useMemo, useState, type ReactNode } from 'react'

import { typedLine, type InputLine } from '../commandLine/commandHistory'
import { suggestionsFor, type Suggestions } from '../commandLine/suggestions'
import type { InventoryState } from '../transport/inventoryState'
import type { GameActions } from '../useGameActions'
import type { RoomState } from '../transport/wsClient'
import { CastForm } from './CastForm'
import { ChannelFilter } from './ChannelFilter'
import { CommandInput, type CommandInputProps } from './CommandInput'
import styles from './InputArea.module.css'
import { OptionsForm } from './OptionsForm'
import { SuggestionBar } from './SuggestionBar'
import type { ChannelFilterState } from './useChannelFilter'

// 방이 없을 때 CastForm에 넘길 빈 목록 — 렌더마다 새 배열을 만들지 않게 모듈 상수로 둔다.
const NO_CREATURES: RoomState['creatures'] = []
const NO_OCCUPANTS: RoomState['occupants'] = []

const NO_SUGGESTIONS: Suggestions = { items: [], hint: null }

export interface CommandLineProps extends Omit<
  CommandInputProps,
  'disabled' | 'held' | 'line' | 'onLineChange' | 'focusRequest'
> {
  /** 편지나 게시글을 쓰는 중인지. 이때 입력줄의 글은 명령이 아니라 추천하지 않는다. */
  composing?: boolean
}

export interface InputAreaProps {
  room: RoomState | null
  inventory: InventoryState | null
  selfCharacterId: string | null
  actions: GameActions
  commandLine: CommandLineProps
  channelFilter: ChannelFilterState
  /** 미연결 시 송신 차단. 로컬 표시 설정인 채널 표시는 막지 않는다. */
  disabled: boolean
  /** 영역 안의 무엇이든 초점을 받으면 부른다. */
  onFocus: () => void
  /** 한 단 배치인지. */
  narrow: boolean
  exitRow: ReactNode
  panelButtons: ReactNode
}

export function InputArea({
  commandLine: { composing = false, ...commandLine },
  inventory,
  disabled,
  onFocus,
  narrow,
  exitRow,
  panelButtons,
  ...extra
}: InputAreaProps) {
  const { actions, room, selfCharacterId } = extra
  const [line, setLine] = useState(() => typedLine(''))
  // 이름 버튼이 채운 줄. 고치면 line이 새 객체가 되어 달라진다.
  const [filledLine, setFilledLine] = useState<InputLine | null>(null)
  const [focusRequest, setFocusRequest] = useState(0)
  const { text } = line
  const suggestions = useMemo(
    () => (composing ? NO_SUGGESTIONS : suggestionsFor({ text, room, inventory, selfCharacterId })),
    [composing, text, room, inventory, selfCharacterId],
  )
  const focusInput = () => setFocusRequest((count) => count + 1)

  function fill(next: string): void {
    const filled = typedLine(next)
    setLine(filled)
    setFilledLine(filled)
    focusInput()
  }

  function run(command: string, byPointer: boolean): void {
    commandLine.onSubmit(command)
    setLine(typedLine(''))
    // 손가락으로 눌렀을 때 초점을 옮기면 화면 키보드가 올라온다.
    if (!byPointer || !narrow) focusInput()
  }

  return (
    <div className={styles.area} onFocus={onFocus}>
      <div className={styles.content}>
        {exitRow}
        <SuggestionBar
          suggestions={suggestions}
          idle={!composing && text.trim() === ''}
          onFill={fill}
          onRun={run}
          onFlee={actions.flee}
          onHide={actions.hide}
          onTrain={actions.train}
          onUpDmg={actions.upDmg}
          disabled={disabled}
        />
        <CommandInput
          {...commandLine}
          line={line}
          onLineChange={setLine}
          // 채운 글은 공백으로 끝나 그대로 보내면 말하기가 된다. 동작을 고르기 전에는 보내지 않는다.
          held={!composing && line === filledLine}
          focusRequest={focusRequest}
          disabled={disabled}
        />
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
}: Pick<InputAreaProps, 'room' | 'selfCharacterId' | 'actions' | 'channelFilter' | 'disabled'>) {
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
        <OptionsForm onSet={actions.setWimpy} onClear={actions.clearWimpy} disabled={disabled} />
        <ChannelFilter hidden={channelFilter.hidden} onToggle={channelFilter.toggle} />
      </div>
    </details>
  )
}
