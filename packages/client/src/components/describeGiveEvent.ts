// 줘(물건·금화 주기) 이벤트의 로그 한 행 문구를 만드는 순수 함수(item-give-command 스펙 §3.5·D4·D17).
// describeEvent.ts가 800줄 상한에 가까워 이 모듈로 뺐다. describeEvent는 위임만 한다.
//
// 사람 이름에는 원본 `%M`(crt_str) 출력대로 `님`을 붙인다 — `님`이 받침 ㅁ이라 뒤 조사가 `이`·`에게`로 정해진다.
// 몬스터 받는이는 이름 그대로 쓰고(`에게`는 받침과 무관하다), 물건 이름의 조사는 받침에 맞춰
// `을/를`에서 고른다. 원문이 고정 조사를 쓰는 `<N>냥을`은 그대로 둔다. 끝 마침표는 원문대로 보존한다.
//
// item:given(본인): `당신은 <받는이>에게 <목적어>`
// item:received(받는 사람): `<주는이>님이 당신에게 <목적어>` — giverName null(투명한 주는 사람)은 `누군가가`
// item:giveObserved(관찰자): `<주는이>님이 <받는이>에게 <목적어>`
// <목적어>는 물건이면 `<물건>을/를 줍니다.`, 금화면 `<N>냥을 주었습니다.`다.
import { withJosa } from 'shared/naming'
import type { ServerEvent } from 'shared/protocol'

type GiveEvent = Extract<
  ServerEvent,
  { type: 'item:given' | 'item:received' | 'item:giveObserved' }
>
type RecipientKind = Extract<ServerEvent, { type: 'item:given' }>['recipientKind']

/** 줘 이벤트 한 행의 표시 문자열. undefined면 줘 이벤트가 아니다(호출자가 다른 규칙으로 그린다). */
export function describeGiveEvent(event: ServerEvent): string | undefined {
  switch (event.type) {
    case 'item:given':
      return `당신은 ${recipientText(event.recipientName, event.recipientKind)}에게 ${giftText(event)}`
    case 'item:received': {
      const giver = event.giverName === null ? '누군가가' : `${event.giverName}님이`
      return `${giver} 당신에게 ${giftText(event)}`
    }
    case 'item:giveObserved':
      return `${event.giverName}님이 ${recipientText(event.recipientName, event.recipientKind)}에게 ${giftText(event)}`
    default:
      return undefined
  }
}

function recipientText(name: string, kind: RecipientKind): string {
  return kind === 'player' ? `${name}님` : name
}

// 스키마가 itemName과 amount 중 정확히 하나만 싣는다고 보장한다.
function giftText(event: GiveEvent): string {
  return event.itemName !== null
    ? `${withJosa(event.itemName, '을/를')} 줍니다.`
    : `${event.amount}냥을 주었습니다.`
}
