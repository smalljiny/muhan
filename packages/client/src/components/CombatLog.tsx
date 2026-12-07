// 전투·주문 이벤트를 한 줄 문장으로 보이는 전투 로그 패널(스펙 G5). props 주입 방식 — WsClient를 직접
// 참조하지 않고, 받은 행을 그대로 그린다(필터링은 호출자가 isCombatLogEvent로 한다).
// - 행 규칙은 EventLog를 따른다: 행 키는 seq, 각 행은 메모된 행이 describeEvent 문자열을 useMemo로 계산하고,
//   null이면 행을 그리지 않는다. selfCharacterId는 describeEvent로 넘긴다.
// - combat:attacked 행에만 data-target-instance-id를 단다 — 요약 문장에 instanceId가 없어 e2e가 표시
//   문자열 대신 이 속성으로 대상을 단언한다(D11).
// - <ol role="log">(암묵 polite, D8)이고 접근성 이름은 '전투 로그'다.
//
// 자동 스크롤(D9) — 새 행이 붙는 커밋에서, 커밋의 DOM 변경 직전 바닥 거리가 24px 이내였으면 바닥으로 내린다.
// - 측정은 렌더 단계가 아니라 커밋 직전에 한다. React는 렌더와 커밋 사이에 간격을 허용하므로 렌더 시점
//   측정은 낡을 수 있다. 함수 컴포넌트에는 커밋 직전 훅이 없어, 스크롤 컨테이너를 클래스 컴포넌트
//   CombatLogScroller로 두고 getSnapshotBeforeUpdate에서 scrollHeight·scrollTop·clientHeight를 함께 읽는다.
// - 새 행 판별은 행 개수가 아니라 마지막 seq 비교로 한다. 공유 버퍼 상한에서 앞 행 제거와 새 행 추가가 한
//   커밋에 함께 일어날 수 있고, 호출자의 분할은 비전투 이벤트만 와도 새 배열 참조를 만든다. 행 제거만 있는
//   커밋(마지막 seq 불변)은 스크롤하지 않는다. 사용자 스크롤은 커밋 직전 측정에 반영되므로 onScroll은 두지 않는다.
// - 컨테이너에 overflow-anchor: none을 둔다. 브라우저 스크롤 앵커링이 앞 행 제거·뒤 행 추가 커밋에서
//   scrollTop을 보정해 판정 기준(갱신 직전 거리)과 실제 위치가 갈리는 것을 막는다.
// - 첫 마운트는 바닥으로 내린다(초기 상태는 바닥).
import { Component, createRef, memo, useMemo } from 'react'
import type { ReactNode } from 'react'
import type { ServerEvent } from 'shared/protocol'

import type { LoggedEvent } from '../transport/wsClient'
import { describeEvent } from './describeEvent'

/** 커밋 직전 바닥 거리가 이 값 이하이면 새 행을 따라 바닥으로 내린다. */
const AUTO_SCROLL_THRESHOLD_PX = 24

export interface CombatLogProps {
  events: readonly LoggedEvent[]
  selfCharacterId?: string | null
}

interface CombatLogRowProps {
  event: ServerEvent
  selfCharacterId: string | null
}

const CombatLogRow = memo(function CombatLogRow({ event, selfCharacterId }: CombatLogRowProps) {
  const text = useMemo(() => describeEvent(event, selfCharacterId), [event, selfCharacterId])
  if (text === null) return null
  const targetInstanceId = event.type === 'combat:attacked' ? event.targetInstanceId : undefined
  return <li data-target-instance-id={targetInstanceId}>{text}</li>
})

interface CombatLogScrollerProps {
  lastSeq: number | null
  children: ReactNode
}

/** 스크롤 컨테이너. 커밋 직전 바닥 거리를 스냅샷으로 넘겨 새 행 커밋에서만 바닥을 따라간다. */
class CombatLogScroller extends Component<CombatLogScrollerProps> {
  private readonly listRef = createRef<HTMLOListElement>()

  override componentDidMount(): void {
    const el = this.listRef.current
    if (el !== null) el.scrollTop = el.scrollHeight
  }

  override getSnapshotBeforeUpdate(prevProps: Readonly<CombatLogScrollerProps>): number | null {
    const { lastSeq } = this.props
    const el = this.listRef.current
    if (el === null || lastSeq === null || lastSeq === prevProps.lastSeq) return null
    return el.scrollHeight - el.scrollTop - el.clientHeight
  }

  override componentDidUpdate(
    _prevProps: Readonly<CombatLogScrollerProps>,
    _prevState: unknown,
    snapshot: number | null,
  ): void {
    const el = this.listRef.current
    if (el === null || snapshot === null || snapshot > AUTO_SCROLL_THRESHOLD_PX) return
    el.scrollTop = el.scrollHeight
  }

  override render(): ReactNode {
    return (
      <ol
        ref={this.listRef}
        role="log"
        aria-label="전투 로그"
        style={{ maxHeight: '16em', overflowY: 'auto', overflowAnchor: 'none' }}
      >
        {this.props.children}
      </ol>
    )
  }
}

export function CombatLog({ events, selfCharacterId = null }: CombatLogProps) {
  const lastSeq = events.at(-1)?.seq ?? null
  return (
    <CombatLogScroller lastSeq={lastSeq}>
      {events.map(({ seq, event }) => (
        <CombatLogRow key={seq} event={event} selfCharacterId={selfCharacterId} />
      ))}
    </CombatLogScroller>
  )
}
