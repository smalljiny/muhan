// 받은 이벤트와 내 명령을 순서대로 쌓는 로그와 보기 탭. props 주입 방식 — WsClient를 직접 참조하지 않는다.
// - 기록은 WsClient가 저마다 최근 EVENT_LOG_LIMIT건으로 상한을 둔 LoggedEvent와 LoggedCommand 배열이다. 두 배열을
//   합치는 순서, 무엇을 줄로, 무엇을 방 띠로 그릴지와 탭·채널 표시로 거르는 규칙은 gameLogItems가 정한다.
// - 이벤트의 상한에 밀려난 사람의 말(olderChat)은 `대화` 탭에만 이어 그린다.
// - 키는 WsClient가 이벤트와 명령에 이어서 매긴 seq다. 상한으로 앞 항목이 빠져도 남은 줄의 키가 유지되고,
//   olderChat으로 옮겨 간 줄도 `대화` 탭에서는 같은 줄이다.
// - 스크롤 칸이 role="log"(암묵 polite)이고 접근성 이름은 '기록'이다. 키보드로 스크롤할 수 있게 초점을 받는다.
//   줄의 목록 구조를 지키려고 <ol>은 그 안에 따로 둔다.
//
// 자동 스크롤의 규칙은 GameLogScroller에 있다. 여기서는 바닥으로 내리는 조작을 정한다.
// - 표에서 명령을 보내는 버튼을 누르면 거리와 상관없이 먼저 바닥으로 내린다. 이어서 붙는 명령 줄과 결과는
//   자동 스크롤로 따라간다. 입력줄만 채우는 줄과 듣지 않는 표는 이어 붙는 것이 없어 내리지 않는다.
//   편지를 지우는 `지우기`는 먼저 보내고, 보냈을 때만 내린다. 못 보냈으면 묻는 줄과 읽던 자리를 둔다.
//   설정을 켜고 끄는 줄도 먼저 내리지 않는다. 바뀐 값이 누른 자리에 보인다. 바닥 근처였으면 붙는 줄을 따라간다.
// - 편지를 지울지 묻는 줄이 열리면 그 줄이 다 보일 만큼만 내린다.
// - 밖에서는 showLatest로 `전체` 탭의 바닥을 보인다. 표는 전체 탭에만 있어 `설정` 버튼이 쓴다.
//
// 새 글 버튼 — 스크롤 칸이 바닥을 떠났다고 알리면 그때의 마지막 기록 번호를 적어 두고, 그 뒤에 온 보이는 항목을 센다.
// - 개수는 저장하지 않고 지금 보이는 항목에서 센다. 화면에서 빠지거나 채널 표시로 숨긴 줄은 빠지고, 다시 켜면 돌아온다.
// - 기준은 보이는 마지막 줄이 아니라 숨긴 줄까지 넣은 마지막 기록이다. 떠나기 전에 온 숨긴 줄이 채널을 켰을 때 새 글로
//   세이지 않는다.
//
// 처음 들어온 사람의 안내 — 닫기 전까지 `전체` 탭에서 처음 본 방의 바로 뒤에 둔다. 로그는 바닥부터 보여, 첫 항목이면
// 휴대폰에서 들어오자마자 화면 밖에 있다. 기록이 아니므로 items에 넣지 않는다. 그래서 상한으로 빠지지 않고, 새 글의 수와
// 자동 스크롤의 판정에 끼지 않는다.
//
// 안 본 이야기 — `전투` 탭을 보거나, 올려 읽거나, 문서가 가려진 동안 나에게 온 이야기는 `대화` 탭의 점과 문서 제목으로
// 알린다. 새로 올 때마다 onUnseenTell도 부른다. 규칙은 unseenTells와 useUnseenTells가 정한다.
import { useCallback, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode, Ref, RefObject } from 'react'

import type { OptionsState } from '../transport/optionsState'
import type { LoggedCommand, LoggedEvent } from '../transport/wsClient'
import { CommandRow } from './CommandRow'
import { FirstSteps } from './FirstSteps'
import styles from './GameLog.module.css'
import { GameLogRow } from './GameLogRow'
import { GameLogScroller } from './GameLogScroller'
import { gameLogItems, lastVisibleSeq, newItemCount, type GameLogItem } from './gameLogRows'
import type { LogTab } from './logCategory'
import type { PickedProduct } from './logTable'
import { LogTabs } from './LogTabs'
import { LogTableView, type LogTableViewContext } from './LogTableView'
import type { MailDeletionCallbacks } from './MailDeletion'
import { NewLinesButton } from './NewLinesButton'
import { NoticeRow } from './NoticeRow'
import { RoomBand } from './RoomBand'
import type { ChatStreamChannel } from './streamChannel'
import { TabbableContext } from './tabbable'
import { TipRow } from './TipRow'
import type { FirstStepsState } from './useFirstSteps'
import { useStrayTapGuard } from './useStrayTapGuard'
import { useUnseenTells } from './useUnseenTells'

const NO_COMMANDS: readonly LoggedCommand[] = []
const NO_OLDER_CHAT: readonly LoggedEvent[] = []
const NO_HIDDEN_CHANNELS: ReadonlySet<ChatStreamChannel> = new Set()

const IGNORE = () => undefined

/** 로그 밖의 조작이 로그에 시키는 일. */
export interface GameLogHandle {
  /** `전체` 탭으로 바꾸고 바닥으로 내린다. */
  readonly showLatest: () => void
}

export interface GameLogProps {
  ref?: Ref<GameLogHandle>
  events: readonly LoggedEvent[]
  /** events의 상한에 밀려난 사람의 말. */
  olderChat?: readonly LoggedEvent[]
  /** 로그에 남긴 내 명령, 클라이언트의 알림과 안내. */
  commands?: readonly LoggedCommand[]
  /** 채널 표시에서 끈 채널. */
  hidden?: ReadonlySet<ChatStreamChannel>
  selfCharacterId?: string | null
  /** 지금 가진 돈. 능력치를 아직 받지 않았으면 null이다. */
  gold?: number | null
  /** 표의 버튼이 고른 글을 친 것처럼 보낸다. 듣지 않는 표의 버튼은 부르지 않는다. */
  onRun?: (text: string) => void
  /** 품목 표에서 고른 상품. */
  picked?: PickedProduct | null
  /** 지금 방에서 받은 품목 표에서 상품을 골랐다. 표를 메모하므로 참조가 바뀌지 않아야 한다. */
  onPick?: (product: PickedProduct) => void
  /** 지금의 설정. 모르면 null이고, 설정 표가 듣지 않는다. */
  options?: OptionsState | null
  /** 설정 표의 도망수치를 눌러 입력줄에 부름말을 채운다. 표를 메모하므로 참조가 바뀌지 않아야 한다. */
  onFill?: (callWord: string) => void
  /** 편지 표에서 그 id의 편지를 지우라고 보낸다. 보냈으면 참이다. */
  onDeleteLetters?: (letterIds: readonly string[]) => boolean
  /** 미연결 시 송신 차단. 입력줄만 채우는 줄은 막지 않는다. */
  disabled?: boolean
  /** 글을 쓰는 중이면 표의 버튼을 모두 막는다. 이때 표의 버튼이 보낼 글은 명령으로 가지 않는다. */
  composing?: boolean
  /** 처음 들어온 사람의 안내를 닫았는지와 닫는 함수. 없으면 안내를 보이지 않는다. */
  firstSteps?: FirstStepsState
  /** 터치 배치인지. 처음 들어온 사람의 안내가 버튼으로 하는 법을 적는다. */
  touch?: boolean
  /** Tab으로 탭과 로그, 그 안의 버튼에 갈 수 있는지. 거짓이어도 새로 붙는 줄은 스크린 리더가 읽는다. */
  tabbable?: boolean
  /** 화면 전체를 덮는 것에 가려져 누를 수도 읽을 수도 없는지. */
  inert?: boolean
  /** 안 보는 사이에 나에게 이야기가 왔다. 한 번에 여럿이 와도 한 번 부른다. */
  onUnseenTell?: () => void
  /** 스크롤 칸 위에 겹칠 것. 탭 줄은 덮지 않고, 탭을 바꿔도 남는다. */
  overlay?: ReactNode
}

function logRow(
  item: GameLogItem,
  selfCharacterId: string | null,
  tableContext: LogTableViewContext,
): ReactNode {
  switch (item.kind) {
    case 'band':
      return <RoomBand key={item.seq} event={item.event} current={item.current} />
    case 'command':
      return <CommandRow key={item.seq} text={item.text} />
    case 'notice':
      return <NoticeRow key={item.seq} text={item.text} />
    case 'tip':
      return <TipRow key={item.seq} text={item.text} />
    case 'table':
      return <LogTableView key={item.seq} item={item} {...tableContext} />
    case 'line':
      return (
        <GameLogRow
          key={item.seq}
          event={item.event}
          selfCharacterId={selfCharacterId}
          text={item.text}
        />
      )
  }
}

interface TableRunners {
  /** 로그를 바닥으로 내린 뒤 보낸다. */
  readonly runFromTable: (text: string) => void
  /** 로그를 그대로 두고 보낸다. */
  readonly runInPlace: (text: string) => void
}

/** 표에서 고른 글을 보내는 콜백. 표를 메모하므로 참조를 유지하고, 렌더마다 새로 올 수 있는 onRun은 ref로 읽는다. */
function useTableRunners(
  scrollerRef: RefObject<GameLogScroller | null>,
  onRun: GameLogProps['onRun'],
): TableRunners {
  const onRunRef = useRef(onRun)
  useLayoutEffect(() => {
    onRunRef.current = onRun
  }, [onRun])
  const runInPlace = useCallback((text: string) => onRunRef.current?.(text), [])
  const runFromTable = useCallback(
    (text: string) => {
      scrollerRef.current?.scrollToBottom()
      runInPlace(text)
    },
    [scrollerRef, runInPlace],
  )
  return { runFromTable, runInPlace }
}

/**
 * 편지 표가 지우기를 보내고 묻는 줄을 보이는 콜백. useTableRunners처럼 참조를 유지한다. 보냈을 때만 바닥으로 내려,
 * 못 보냈으면 읽던 자리가 그대로다. 내린 뒤의 커밋에서 붙는 명령 줄은 자동 스크롤이 따라간다.
 * 로그가 내려가면 다른 편지 항목의 `지우기`가 누르던 자리로 올 수 있어, 이어 누름의 막음은 여기서 하나만 둔다.
 */
function useMailDeletion(
  scrollerRef: RefObject<GameLogScroller | null>,
  onDeleteLetters: GameLogProps['onDeleteLetters'],
): MailDeletionCallbacks {
  const isStrayTap = useStrayTapGuard(true)
  const onDeleteRef = useRef(onDeleteLetters)
  useLayoutEffect(() => {
    onDeleteRef.current = onDeleteLetters
  }, [onDeleteLetters])
  const deleteFromTable = useCallback(
    (letterIds: readonly string[]) => {
      const sent = onDeleteRef.current?.(letterIds) ?? false
      if (sent) scrollerRef.current?.scrollToBottom()
      return sent
    },
    [scrollerRef],
  )
  const revealInLog = useCallback(
    (element: HTMLElement) => scrollerRef.current?.revealBottomOf(element),
    [scrollerRef],
  )
  return { onDeleteLetters: deleteFromTable, onReveal: revealInLog, isStrayTap }
}

/**
 * 안내를 끼울 자리. 처음 본 방의 띠나 가려진 방의 문구 바로 뒤이고, 방이 없거나 그 항목이 상한으로 빠졌으면 맨 앞이다.
 * 처음 그릴 때 이미 여러 방이 있으면(재접속) 바닥에 가장 가까운 방으로 정한다. 한번 정한 방은 바꾸지 않는다.
 * 안내를 보이지 않으면 찾지 않아, 첫 방이 와도 자리 때문에 한 번 더 그리지 않는다. 방은 `전체` 탭에만 있어 다른
 * 탭에서는 찾을 것도 없다.
 */
function useFirstStepsIndex(items: readonly GameLogItem[], shown: boolean): number {
  const [roomSeq, setRoomSeq] = useState<number | null>(null)
  if (!shown) return 0
  if (roomSeq === null) {
    const room = items.filter((item) => 'event' in item && item.event.type === 'world:room').at(-1)
    if (room !== undefined) setRoomSeq(room.seq)
  }
  return items.findIndex((item) => item.seq === roomSeq) + 1
}

/** 숨긴 줄까지 넣은 마지막 기록의 번호. 없으면 -1이다. */
function lastRecordSeq(events: readonly LoggedEvent[], commands: readonly LoggedCommand[]): number {
  return Math.max(events.at(-1)?.seq ?? -1, commands.at(-1)?.seq ?? -1)
}

export function GameLog({
  ref,
  events,
  olderChat = NO_OLDER_CHAT,
  commands = NO_COMMANDS,
  hidden = NO_HIDDEN_CHANNELS,
  selfCharacterId = null,
  gold = null,
  onRun,
  picked = null,
  onPick = IGNORE,
  options = null,
  onFill = IGNORE,
  onDeleteLetters,
  disabled = false,
  composing = false,
  firstSteps,
  touch = false,
  tabbable = true,
  inert = false,
  onUnseenTell,
  overlay,
}: GameLogProps) {
  const [tab, setTab] = useState<LogTab>('all')
  /** 바닥을 떠난 때의 마지막 기록 번호. 바닥을 따라가는 중이면 null이다. */
  const [leftAt, setLeftAt] = useState<number | null>(null)
  /** 스크롤 칸이 마지막으로 알린 leftAt. 커밋 안에서 알린 값은 상태에 아직 없어 따로 적는다. */
  const leftAtRef = useRef<number | null>(null)
  const changeLeftAt = useCallback((next: number | null) => {
    leftAtRef.current = next
    setLeftAt(next)
  }, [])
  const unseenTells = useUnseenTells({
    events,
    olderChat,
    tab,
    hidden,
    leftAtRef,
    onUnseenTell,
  })
  const scrollerRef = useRef<GameLogScroller>(null)
  useImperativeHandle(
    ref,
    () => ({
      showLatest: () => {
        // 탭이 바뀌면 스크롤 칸이 새로 마운트돼 바닥에서 시작한다. 내리는 것은 이미 `전체`일 때의 몫이다.
        setTab('all')
        scrollerRef.current?.scrollToBottom()
      },
    }),
    [],
  )
  const { runFromTable, runInPlace } = useTableRunners(scrollerRef, onRun)
  const mailDeletion = useMailDeletion(scrollerRef, onDeleteLetters)
  const scrollToLatest = useCallback(() => scrollerRef.current?.scrollToBottom(), [])
  const focusLog = useCallback(() => scrollerRef.current?.focus(), [])
  const firstStepsRef = useRef<HTMLLIElement>(null)
  // 올려 읽던 중에 안내의 위쪽이 가려져 있으면 먼저 그 자리를 칸의 맨 위로 맞춘다. 그대로 두면 안내가 빠진 만큼 뒤의 줄이
  // 위로 가려진다. 바닥을 따라가던 중이면 내용이 줄 때 브라우저가 바닥에 맞춘다. 누른 버튼이 사라지므로 초점은 스크롤 칸으로 옮긴다.
  const dismissFirstSteps = () => {
    if (leftAtRef.current !== null && firstStepsRef.current !== null) {
      scrollerRef.current?.revealTopOf(firstStepsRef.current)
    }
    focusLog()
    firstSteps?.dismiss()
  }
  const tableContext: LogTableViewContext = {
    gold,
    onRun: runFromTable,
    disabled: disabled || composing,
    composing,
    picked,
    onPick,
    options,
    onRunInPlace: runInPlace,
    onFill,
    ...mailDeletion,
  }
  const items = useMemo(
    () => gameLogItems(events, { tab, hidden, selfCharacterId }, commands, olderChat),
    [events, olderChat, commands, tab, hidden, selfCharacterId],
  )
  const showsFirstSteps = tab === 'all' && firstSteps?.dismissed === false
  const firstStepsIndex = useFirstStepsIndex(items, showsFirstSteps)
  const rows = items.map((item) => logRow(item, selfCharacterId, tableContext))
  const lastSeq = useMemo(() => lastVisibleSeq(items, selfCharacterId), [items, selfCharacterId])
  const newCount = useMemo(
    () => (leftAt === null ? 0 : newItemCount(items, leftAt, selfCharacterId)),
    [items, leftAt, selfCharacterId],
  )
  return (
    <div className={styles.root} inert={inert}>
      <div className={styles.bar} inert={!tabbable}>
        <LogTabs tab={tab} unseenTells={unseenTells} onSelect={setTab} />
        {newCount > 0 && (
          <NewLinesButton count={newCount} onPress={scrollToLatest} onGone={focusLog} />
        )}
      </div>
      <div className={styles.scrollArea}>
        {overlay}
        <GameLogScroller
          key={tab}
          ref={scrollerRef}
          lastSeq={lastSeq}
          recordSeq={lastRecordSeq(events, commands)}
          hidden={hidden}
          tabbable={tabbable}
          onLeftAtChange={changeLeftAt}
        >
          {/* 한 배열에 두어, 안내가 맨 앞에서 방의 뒤로 옮겨 가도 줄을 다시 만들지 않는다. */}
          <TabbableContext value={tabbable}>
            {showsFirstSteps
              ? [
                  ...rows.slice(0, firstStepsIndex),
                  <FirstSteps
                    key="first-steps"
                    ref={firstStepsRef}
                    touch={touch}
                    onDismiss={dismissFirstSteps}
                  />,
                  ...rows.slice(firstStepsIndex),
                ]
              : rows}
          </TabbableContext>
        </GameLogScroller>
      </div>
    </div>
  )
}
