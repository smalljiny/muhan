// 로그의 스크롤 칸.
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
// - 창이나 옆 칸(펼친 추가 입력)이 바뀌어 칸이나 내용의 크기가 달라지면 바뀌기 전 크기로 거리를 재고,
//   바닥 근처였으면 바닥으로 내린다. 크기를 바꾸는 쪽을 모두 알 수 없어 ResizeObserver로 본다. 내용이 잠깐
//   짧아지면 브라우저가 scrollTop을 끌어내리므로, 위치는 마지막 scroll 이벤트 때 적어 둔 값을 쓴다.
// - 첫 마운트는 거리와 상관없이 바닥으로 내린다. 탭을 바꾸면 스크롤 칸을 새로 마운트해 바닥에서 시작하고,
//   바뀐 줄 전부가 새로 온 줄로 읽히지 않게 한다.
// - 로그 안에서 연 줄은 가려진 만큼만 내려 보인다(revealBottomOf). 바닥 근처에서 열었으면 바닥으로 내린다.
//
// 바닥을 떠났는지 — 바닥 거리가 40px을 넘으면 떠난 것이고, 떠난 때의 마지막 기록 번호를 밖에 알린다(새 글 버튼의 기준).
// - 스크롤, 칸의 크기 변화, 커밋 뒤에 판정하고 바뀔 때만 알린다. 커밋으로 내용이 줄거나 칸이 커져 바닥에 닿으면
//   scroll 이벤트가 없어도 돌아온 것이다.
import { Component, createRef } from 'react'
import type { ReactNode } from 'react'

import styles from './GameLog.module.css'
import type { ChatStreamChannel } from './streamChannel'

/** 바닥 거리가 이 값 이하이면 바닥을 따라가는 중으로 보고, 새 항목을 따라 바닥으로 내린다. */
const AUTO_SCROLL_THRESHOLD_PX = 40

// 렌더마다 새 객체를 만들지 않게 모듈 상수로 둔다.
const NO_SCROLL_ANCHORING = { overflowAnchor: 'none' } as const

interface GameLogScrollerProps {
  /** 화면에 그리는 마지막 항목의 번호. */
  lastSeq: number | null
  /** 숨긴 줄까지 넣은 마지막 기록의 번호. */
  recordSeq: number
  hidden: ReadonlySet<ChatStreamChannel>
  /** Tab으로 갈 수 있는지. 거짓이어도 초점은 받는다. */
  tabbable: boolean
  /** 바닥을 떠나면 그때의 마지막 기록 번호를, 바닥에 돌아오면 null을 받는다. 마운트할 때는 늘 null을 받는다. */
  onLeftAtChange: (leftAt: number | null) => void
  children: ReactNode
}

interface ScrollSnapshot {
  /** 커밋 직전 내용 높이. */
  readonly scrollHeight: number
  /** 커밋 직전 바닥 거리. */
  readonly distance: number
  /** 보이는 새 항목이 붙거나 채널 표시가 바뀌어, 바닥 근처였으면 따라 내려가는 커밋인지. */
  readonly follows: boolean
}

/** 스크롤 컨테이너. 커밋 직전 바닥 거리를 스냅샷으로 넘겨 바닥 근처일 때만 바닥을 따라간다. */
export class GameLogScroller extends Component<GameLogScrollerProps> {
  private readonly listRef = createRef<HTMLDivElement>()
  private resizeObserver: ResizeObserver | null = null
  private scrollHeight = 0
  private clientHeight = 0
  private scrollTop = 0
  /** 마지막으로 알린 값. */
  private leftAt: number | null = null

  override componentDidMount(): void {
    // 탭을 바꿔 새로 마운트했으면 앞의 스크롤 칸이 알린 값이 밖에 남아 있다.
    this.props.onLeftAtChange(null)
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
    // 칸이 막 낮아져 handleResize가 아직 불리지 않았으면 낮아지기 전 높이로 잰다.
    const distance = scrollHeight - el.scrollTop - Math.max(el.clientHeight, this.clientHeight)
    return { scrollHeight, distance, follows: added || hidden !== prevProps.hidden }
  }

  override componentDidUpdate(
    prevProps: Readonly<GameLogScrollerProps>,
    _prevState: unknown,
    snapshot: ScrollSnapshot | null,
  ): void {
    const el = this.listRef.current
    if (el === null || snapshot === null) return
    const { scrollHeight, distance, follows } = snapshot
    const near = distance <= AUTO_SCROLL_THRESHOLD_PX
    if (near && follows) this.scrollToBottom()
    // 이 커밋에서 줄이 붙거나 빠진 만큼만 더한다. 칸의 크기가 바뀐 몫은 handleResize가 견주도록 남긴다.
    this.scrollHeight += el.scrollHeight - scrollHeight
    if (near) return
    // scroll 이벤트가 아직 오지 않았어도 이 커밋의 줄은 떠난 뒤에 온 것이다. 브라우저가 끌어내린 위치일 수도 있어
    // this.scrollTop에는 적지 않는다. 적으면 handleResize가 바닥으로 되돌리지 못한다.
    this.judgeLeft(el.scrollTop, prevProps.recordSeq)
  }

  private readonly handleResize = (): void => {
    const el = this.listRef.current
    if (el === null) return
    const { scrollHeight, clientHeight } = el
    if (scrollHeight === this.scrollHeight && clientHeight === this.clientHeight) return
    const near = this.isNearBottom(this.scrollTop)
    this.scrollHeight = scrollHeight
    this.clientHeight = clientHeight
    if (near) this.scrollToBottom()
    else this.handleScroll()
  }

  private readonly handleScroll = (): void => {
    this.scrollTop = this.listRef.current?.scrollTop ?? 0
    this.judgeLeft(this.scrollTop)
  }

  /** 적어 둔 크기로 재어 바닥을 따라갈 거리인지 본다. */
  private isNearBottom(scrollTop: number): boolean {
    return this.scrollHeight - scrollTop - this.clientHeight <= AUTO_SCROLL_THRESHOLD_PX
  }

  /**
   * 바닥을 떠났는지 판정해 알린다. 막 바뀐 크기는 handleResize가 바닥으로 내린 뒤에 본다.
   * 이미 떠나 있으면 처음 떠난 때의 기준을 지킨다.
   */
  private judgeLeft(scrollTop: number, recordSeq = this.props.recordSeq): void {
    this.report(this.isNearBottom(scrollTop) ? null : (this.leftAt ?? recordSeq))
  }

  /** 바뀔 때만 알려, 스크롤할 때마다 로그를 다시 그리지 않는다. */
  private report(leftAt: number | null): void {
    if (leftAt === this.leftAt) return
    this.leftAt = leftAt
    this.props.onLeftAtChange(leftAt)
  }

  /** 자리를 움직이지 않고 초점만 받는다. */
  focus(): void {
    this.listRef.current?.focus({ preventScroll: true })
  }

  /** 항목의 위쪽이 가려졌으면 칸의 맨 위에 오게 한다. 바닥을 떠났는지는 이어지는 scroll 이벤트나 커밋에서 판정한다. */
  revealTopOf(item: Element): void {
    const el = this.listRef.current
    if (el === null) return
    const covered = el.getBoundingClientRect().top - item.getBoundingClientRect().top
    if (covered <= 0) return
    el.scrollTop -= covered
    this.scrollTop = el.scrollTop
  }

  /**
   * 막 열린 항목의 아래쪽이 가려졌으면 다 보일 만큼만 내린다. 칸보다 높은 항목은 위쪽이 칸의 맨 위에 올 때까지만 내린다.
   *
   * 열리며 바뀐 크기를 먼저 처리한다. 바닥 근처였으면 여기서 바닥으로 내려간다. 건너뛰면 뒤이은 ResizeObserver 알림이
   * 옮긴 위치를 열리기 전 크기로 재어 바닥 근처로 잘못 보고 끝까지 내린다. 크기를 적어 두면 그 알림은 할 일이 없다.
   */
  revealBottomOf(item: HTMLElement): void {
    const el = this.listRef.current
    if (el === null) return
    this.handleResize()
    const view = el.getBoundingClientRect()
    const { top, bottom } = item.getBoundingClientRect()
    const covered = Math.min(bottom - view.bottom, top - view.top)
    if (covered <= 0) return
    el.scrollTop += covered
    this.handleScroll()
  }

  /** 지금 위치와 상관없이 바닥으로 내린다. 바닥으로 가는 길은 모두 이곳을 지나 떠난 기준도 여기서 지운다. */
  scrollToBottom(): void {
    const el = this.listRef.current
    if (el === null) return
    el.scrollTop = el.scrollHeight
    this.scrollTop = el.scrollTop
    this.report(null)
  }

  override render(): ReactNode {
    return (
      <div
        ref={this.listRef}
        className={styles.log}
        role="log"
        aria-label="기록"
        tabIndex={this.props.tabbable ? 0 : -1}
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
