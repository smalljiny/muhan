// chat:said 행 표시 — 화자 이름을 본문과 다른 <strong> 요소로 그린다. 본문에 `[말] 나래:` 같은 머리말
// 흉내가 들어 있어도 본문 텍스트 노드에 남아 화자 요소로 보이지 않는다. 문장의 textContent는
// describeChatSaid 문자열(`<speaker>: <text>`)과 같다.
// 화자 이름은 <bdi>로 방향을 격리해, 이름 속 양방향 문자가 뒤따르는 `: 본문` 표시를 뒤집지 못하게 한다.
// 줄이 바뀐 본문은 들여 써서 새 대화와 구분한다.
import styles from './ChatSaidLine.module.css'
import { chatSaidParts, type ChatSaidEvent } from './chatSaidParts'

export function ChatSaidLine({ event }: { event: ChatSaidEvent }) {
  const { speaker, text } = chatSaidParts(event)
  return (
    <span className={styles.line}>
      <bdi>
        <strong data-testid="chat-speaker">{speaker}</strong>
      </bdi>
      {`: ${text}`}
    </span>
  )
}
