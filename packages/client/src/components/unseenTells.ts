// 안 보는 사이에 나에게 온 이야기를 가리는 순수 함수.
// - 이야기는 나에게 온 것(chat:told)뿐이다. 내가 보낸 이야기와 다른 채널은 세지 않는다.
// - 보는 중이었는지는 이야기가 로그에 들어온 때에 한 번만 정한다. 부르는 쪽이 판정한 마지막 기록 번호를 적어 둔다.
// - `대화` 탭에서 보면 모두 본 것이 된다. `전체` 탭에서는 다른 줄에 밀려 화면 밖에 있을 수 있어 지우지 않는다.
// - 상한으로 로그에서 빠진 이야기는 밀려난 대화(olderChat)로 옮겨 `대화` 탭에 남으므로 지킨다. 거기서도 빠지면 눌러도 볼
//   것이 없어 뺀다.
import type { LoggedEvent } from '../transport/wsClient'
import type { LogTab } from './logCategory'

/** 제목에 적는 가장 큰 수. 이보다 많으면 `99+`로 적는다. */
const MAX_TITLE_COUNT = 99

/** 기록을 판정하는 때의 로그. */
export interface TellWatch {
  /** 새로 온 이야기가 보이는 상태인지. */
  readonly watching: boolean
  readonly tab: LogTab
}

/** judgedSeq 뒤에 온 이야기의 번호. 줄이 올 때마다 부르므로 새로 온 기록만 뒤에서부터 본다. */
function tellsAfter(events: readonly LoggedEvent[], judgedSeq: number): readonly number[] {
  let from = events.length
  while (from > 0 && (events[from - 1]?.seq ?? judgedSeq) > judgedSeq) from -= 1
  return events.slice(from).flatMap(({ seq, event }) => (event.type === 'chat:told' ? [seq] : []))
}

/**
 * 다음 안 본 이야기의 번호들. 바뀐 것이 없으면 unseen을 그대로 돌려준다.
 * 로그에서 빠진 이야기는 모두 olderChat의 끝에 붙으므로, 남은 첫 기록의 번호만 보면 빠진 것을 안다.
 */
export function nextUnseenTells(
  unseen: readonly number[],
  events: readonly LoggedEvent[],
  judgedSeq: number,
  { watching, tab }: TellWatch,
  olderChat: readonly LoggedEvent[] = [],
): readonly number[] {
  if (watching && tab === 'chat') return unseen.length === 0 ? unseen : []
  const firstSeq = (olderChat[0] ?? events[0])?.seq ?? Infinity
  const kept = unseen.filter((seq) => seq >= firstSeq)
  const added = watching ? [] : tellsAfter(events, judgedSeq)
  return kept.length === unseen.length && added.length === 0 ? unseen : [...kept, ...added]
}

/** 문서 제목 앞에 붙이는 글. 없으면 빈 글이다. */
export function titlePrefix(count: number): string {
  if (count === 0) return ''
  return `(${count > MAX_TITLE_COUNT ? `${MAX_TITLE_COUNT}+` : count}) `
}
