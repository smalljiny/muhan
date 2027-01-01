// 처음 생긴 일에 다음에 할 일을 알리는 안내의 글과, 이벤트가 어느 안내의 일인지 정하는 순수 함수
// (docs/specs/transport-shell.md 「처음 생긴 일의 안내」).
// - 글은 칠 명령을 알린다. 입력줄 없이 시작하는 터치 배치의 글은 누를 버튼을 알리고, 명령은 `입력`을 누른 뒤에 쓰게 한다.
//   어느 글을 쓸지는 부르는 쪽이 고른다.
// - 이미 보인 종류인지는 부르는 쪽이 기억한다.
// - 사람과의 싸움은 세지 않는다. 도망의 규칙이 다르다.
import { neededExp } from 'shared/progression'
import type { ServerEvent } from 'shared/protocol'

import type { LoggedEvent, TipKind } from '../transport/wsClient'
import type { LogTab } from './logCategory'
import type { ChatStreamChannel } from './streamChannel'

interface Tip {
  readonly text: string
  /** 터치 배치의 글. */
  readonly touchText: string
  /** `전체` 탭 말고 함께 보이는 탭. 'all'이면 전체 탭에만 보인다. */
  readonly tab: LogTab
}

/** 이 레벨부터는 경험치만으로 오르지 않고 승급 규칙이 따로 있다. */
const ADVANCEMENT_LEVEL = 100

export const TIPS: Readonly<Record<TipKind, Tip>> = {
  fight: {
    text: "위험하면 '도망'을 치거나 '도망' 버튼을 누르세요",
    touchText: "위험하면 '도망' 버튼을 누르세요",
    tab: 'combat',
  },
  tell: {
    text: "'고마워요 대답'처럼 할 말 뒤에 '대답'을 쓰면 답장이 갑니다",
    touchText: "'입력'을 누르고 '고마워요 대답'처럼 할 말 뒤에 '대답'을 쓰면 답장이 갑니다",
    tab: 'chat',
  },
  mail: {
    text: "우체국에 가서 '편지받기'를 치면 읽을 수 있습니다",
    touchText: "우체국에 가서 '입력'을 누르고 '편지받기'를 쓰면 읽을 수 있습니다",
    tab: 'all',
  },
  item: {
    text: "가진 물건은 '소지품'으로 봅니다. 옷은 '입어', 무기는 '무장'을 물건 이름 뒤에 쓰세요",
    touchText:
      "가진 물건은 '메뉴'의 '소지품'에 있습니다. '입력'을 누르고 물건 이름 뒤에 옷은 '입어', 무기는 '무장'을 쓰세요",
    tab: 'all',
  },
  train: {
    text: "경험치가 찼습니다. 직업에 맞는 수련장에서 '수련'을 치면 레벨이 오릅니다. 돈이 듭니다",
    touchText:
      "경험치가 찼습니다. 직업에 맞는 수련장에서 '수련' 버튼을 누르면 레벨이 오릅니다. 돈이 듭니다",
    tab: 'all',
  },
}

/** 이벤트가 알리는 일의 종류. 안내할 일이 아니면 null이다. */
function tipKindOf(event: ServerEvent): TipKind | null {
  switch (event.type) {
    case 'combat:attacked':
      return event.died ? null : 'fight'
    case 'combat:round':
      return event.received !== null && !event.monsterDied && !event.youDied ? 'fight' : null
    case 'chat:told':
      return 'tell'
    case 'mail:waiting':
      return 'mail'
    case 'item:got':
      return 'item'
    case 'character:stats':
      return event.level < ADVANCEMENT_LEVEL && event.experience >= neededExp(event.level)
        ? 'train'
        : null
    default:
      return null
  }
}

/** events에서 처음 생긴 일의 종류를 생긴 순서로 하나씩 돌려준다. 이야기 채널을 껐으면 이야기는 세지 않는다. */
export function newTipKinds(
  events: readonly LoggedEvent[],
  seen: ReadonlySet<TipKind>,
  hidden: ReadonlySet<ChatStreamChannel>,
): readonly TipKind[] {
  const kinds = events.flatMap(({ event }) => tipKindOf(event) ?? [])
  return [...new Set(kinds)].filter(
    (kind) => !seen.has(kind) && !(kind === 'tell' && hidden.has('tell')),
  )
}
