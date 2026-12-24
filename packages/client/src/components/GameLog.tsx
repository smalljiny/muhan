// 받은 이벤트와 내 명령을 순서대로 쌓는 로그와 보기 탭. props 주입 방식 — WsClient를 직접 참조하지 않는다.
// - 기록은 WsClient가 저마다 최근 EVENT_LOG_LIMIT건으로 상한을 둔 LoggedEvent와 LoggedCommand 배열이다. 두 배열을
//   합치는 순서, 무엇을 줄로, 무엇을 방 띠로 그릴지와 탭·채널 표시로 거르는 규칙은 gameLogItems가 정한다.
// - 키는 WsClient가 이벤트와 명령에 이어서 매긴 seq다. 상한으로 앞 항목이 빠져도 남은 줄의 키가 유지된다.
// - 스크롤 칸이 role="log"(암묵 polite)이고 접근성 이름은 '기록'이다. 키보드로 스크롤할 수 있게 초점을 받는다.
//   줄의 목록 구조를 지키려고 <ol>은 그 안에 따로 둔다.
//
// 자동 스크롤 — 보이는 새 항목이 붙거나 채널 표시가 바뀌는 커밋에서, 커밋의 DOM 변경 직전 바닥 거리가 40px 이내였으면 바닥으로 내린다.
// - 측정은 렌더 단계가 아니라 커밋 직전에 한다. React는 렌더와 커밋 사이에 간격을 허용하므로 렌더 시점
//   측정은 낡을 수 있다. 함수 컴포넌트에는 커밋 직전 훅이 없어, 스크롤 컨테이너를 클래스 컴포넌트
//   GameLogScroller로 두고 getSnapshotBeforeUpdate에서 scrollHeight·scrollTop·clientHeight를 함께 읽는다.
// - 새 항목 판별은 개수가 아니라 화면에 그리는 마지막 항목의 seq(lastVisibleSeq) 비교로 한다. 버퍼 상한에서
//   앞 항목 제거와 새 항목 추가가 한 커밋에 함께 일어날 수 있다. 항목 제거만 있거나 줄이 없는 이벤트만 온
//   커밋은 스크롤하지 않는다. 사용자 스크롤은 커밋 직전 측정에 반영된다.
// - 컨테이너에 overflow-anchor: none을 둔다. 브라우저 스크롤 앵커링이 앞 항목 제거·뒤 항목 추가 커밋에서
//   scrollTop을 보정해 판정 기준(갱신 직전 거리)과 실제 위치가 갈리는 것을 막는다.
// - 창이나 옆 칸(오류 배너, 펼친 추가 입력)이 바뀌어 칸이나 내용의 크기가 달라지면 바뀌기 전 크기로 거리를 재고,
//   바닥 근처였으면 바닥으로 내린다. 크기를 바꾸는 쪽을 모두 알 수 없어 ResizeObserver로 본다. 내용이 잠깐
//   짧아지면 브라우저가 scrollTop을 끌어내리므로, 위치는 마지막 scroll 이벤트 때 적어 둔 값을 쓴다.
// - 첫 마운트는 거리와 상관없이 바닥으로 내린다. 탭을 바꾸면 스크롤 칸을 새로 마운트해 바닥에서 시작하고,
//   바뀐 줄 전부가 새로 온 줄로 읽히지 않게 한다.
// - 표에서 명령을 보내는 버튼을 누르면 거리와 상관없이 먼저 바닥으로 내린다. 이어서 붙는 명령 줄과 결과는 위 규칙으로
//   따라간다. 입력줄만 채우는 줄과 듣지 않는 표는 이어 붙는 것이 없어 내리지 않는다.
//   설정을 켜고 끄는 줄도 먼저 내리지 않는다. 바뀐 값이 누른 자리에 보인다. 바닥 근처였으면 붙는 줄을 위 규칙대로 따라간다.
// - 밖에서는 showLatest로 `전체` 탭의 바닥을 보인다. 표는 전체 탭에만 있어 `설정` 버튼이 쓴다.
import {
  Component,
  createRef,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { ReactNode, Ref, RefObject } from 'react'

import type { OptionsState } from '../transport/optionsState'
import type { LoggedCommand, LoggedEvent } from '../transport/wsClient'
import { CommandRow } from './CommandRow'
import styles from './GameLog.module.css'
import { GameLogRow } from './GameLogRow'
import { gameLogItems, lastVisibleSeq, type GameLogItem } from './gameLogRows'
import type { LogTab } from './logCategory'
import type { PickedProduct } from './logTable'
import { LogTableView, type LogTableViewContext } from './LogTableView'
import { NoticeRow } from './NoticeRow'
import { RoomBand } from './RoomBand'
import type { ChatStreamChannel } from './streamChannel'

/** 커밋 직전 바닥 거리가 이 값 이하이면 새 항목을 따라 바닥으로 내린다. */
const AUTO_SCROLL_THRESHOLD_PX = 40

const TABS: readonly { readonly id: LogTab; readonly label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'combat', label: '전투' },
  { id: 'chat', label: '대화' },
]

const NO_COMMANDS: readonly LoggedCommand[] = []
const NO_HIDDEN_CHANNELS: ReadonlySet<ChatStreamChannel> = new Set()

const IGNORE = () => undefined

// 렌더마다 새 객체를 만들지 않게 모듈 상수로 둔다.
const NO_SCROLL_ANCHORING = { overflowAnchor: 'none' } as const

/** 로그 밖의 조작이 로그에 시키는 일. */
export interface GameLogHandle {
  /** `전체` 탭으로 바꾸고 바닥으로 내린다. */
  readonly showLatest: () => void
}

export interface GameLogProps {
  ref?: Ref<GameLogHandle>
  events: readonly LoggedEvent[]
  /** 로그에 남긴 내 명령과 클라이언트의 알림. */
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
  /** 미연결 시 송신 차단. 입력줄만 채우는 줄은 막지 않는다. */
  disabled?: boolean
  /** 글을 쓰는 중이면 표의 버튼을 모두 막는다. 이때 표의 버튼이 보낼 글은 명령으로 가지 않는다. */
  composing?: boolean
}

interface GameLogScrollerProps {
  /** 화면에 그리는 마지막 항목의 번호. */
  lastSeq: number | null
  hidden: ReadonlySet<ChatStreamChannel>
  children: ReactNode
}

interface ScrollSnapshot {
  /** 커밋 직전 내용 높이. */
  readonly scrollHeight: number
  /** 보이는 새 항목이 붙거나 채널 표시가 바뀐 커밋이면 커밋 직전 바닥 거리, 아니면 null. */
  readonly distance: number | null
}

/** 스크롤 컨테이너. 커밋 직전 바닥 거리를 스냅샷으로 넘겨 바닥 근처일 때만 바닥을 따라간다. */
class GameLogScroller extends Component<GameLogScrollerProps> {
  private readonly listRef = createRef<HTMLDivElement>()
  private resizeObserver: ResizeObserver | null = null
  private scrollHeight = 0
  private clientHeight = 0
  private scrollTop = 0

  override componentDidMount(): void {
    this.scrollToBottom()
    const el = this.listRef.current
    if (el === null) return
    this.scrollHeight = el.scrollHeight
    this.clientHeight = el.clientHeight
    if (typeof ResizeObserver === 'undefined') return
    this.resizeObserver = new ResizeObserver(this.handleResize)
    this.resizeObserver.observe(el)
    if (el.firstElementChild !== null) this.resizeObserver.observe(el.firstElementChild)
  }

  override componentWillUnmount(): void {
    this.resizeObserver?.disconnect()
  }

  override getSnapshotBeforeUpdate(
    prevProps: Readonly<GameLogScrollerProps>,
  ): ScrollSnapshot | null {
    const { lastSeq, hidden } = this.props
    const el = this.listRef.current
    const added = lastSeq !== null && lastSeq !== prevProps.lastSeq
    if (el === null) return null
    const { scrollHeight } = el
    if (!added && hidden === prevProps.hidden) return { scrollHeight, distance: null }
    // 칸이 막 낮아져 handleResize가 아직 불리지 않았으면 낮아지기 전 높이로 잰다.
    const distance = scrollHeight - el.scrollTop - Math.max(el.clientHeight, this.clientHeight)
    return { scrollHeight, distance }
  }

  override componentDidUpdate(
    _prevProps: Readonly<GameLogScrollerProps>,
    _prevState: unknown,
    snapshot: ScrollSnapshot | null,
  ): void {
    const el = this.listRef.current
    if (el === null || snapshot === null) return
    const { scrollHeight, distance } = snapshot
    if (distance !== null && distance <= AUTO_SCROLL_THRESHOLD_PX) this.scrollToBottom()
    // 이 커밋에서 줄이 붙거나 빠진 만큼만 더한다. 칸의 크기가 바뀐 몫은 handleResize가 견주도록 남긴다.
    this.scrollHeight += el.scrollHeight - scrollHeight
  }

  private readonly handleResize = (): void => {
    const el = this.listRef.current
    if (el === null) return
    const { scrollHeight, clientHeight } = el
    if (scrollHeight === this.scrollHeight && clientHeight === this.clientHeight) return
    const distance = this.scrollHeight - this.scrollTop - this.clientHeight
    this.scrollHeight = scrollHeight
    this.clientHeight = clientHeight
    if (distance <= AUTO_SCROLL_THRESHOLD_PX) this.scrollToBottom()
    else this.scrollTop = el.scrollTop
  }

  private readonly handleScroll = (): void => {
    this.scrollTop = this.listRef.current?.scrollTop ?? 0
  }

  /** 지금 위치와 상관없이 바닥으로 내린다. */
  scrollToBottom(): void {
    const el = this.listRef.current
    if (el === null) return
    el.scrollTop = el.scrollHeight
    this.scrollTop = el.scrollTop
  }

  override render(): ReactNode {
    return (
      <div
        ref={this.listRef}
        className={styles.log}
        role="log"
        aria-label="기록"
        tabIndex={0}
        style={NO_SCROLL_ANCHORING}
        onScroll={this.handleScroll}
      >
        <ol role="list" className={styles.lines}>
          {this.props.children}
        </ol>
      </div>
    )
  }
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

export function GameLog({
  ref,
  events,
  commands = NO_COMMANDS,
  hidden = NO_HIDDEN_CHANNELS,
  selfCharacterId = null,
  gold = null,
  onRun,
  picked = null,
  onPick = IGNORE,
  options = null,
  onFill = IGNORE,
  disabled = false,
  composing = false,
}: GameLogProps) {
  const [tab, setTab] = useState<LogTab>('all')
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
  }
  const items = useMemo(
    () => gameLogItems(events, { tab, hidden, selfCharacterId }, commands),
    [events, commands, tab, hidden, selfCharacterId],
  )
  const lastSeq = useMemo(() => lastVisibleSeq(items, selfCharacterId), [items, selfCharacterId])
  return (
    <div className={styles.root}>
      <div className={styles.tabs} role="group" aria-label="보기">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className={styles.tab}
            aria-pressed={id === tab}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <GameLogScroller key={tab} ref={scrollerRef} lastSeq={lastSeq} hidden={hidden}>
        {items.map((item) => logRow(item, selfCharacterId, tableContext))}
      </GameLogScroller>
    </div>
  )
}
