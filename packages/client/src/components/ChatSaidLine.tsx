// chat:said 행 표시 — 화자 이름을 본문과 다른 <strong> 요소로 그린다. 본문에 `[말] 나래:` 같은 머리말
// 흉내가 들어 있어도 본문 텍스트 노드에 남아 화자 요소로 보이지 않는다. 행 textContent는
// describeChatSaid 문자열(`[<label>] <speaker>: <text>`)과 같다.
import { chatSaidParts, type ChatSaidEvent } from './chatSaidParts'

export function ChatSaidLine({ event }: { event: ChatSaidEvent }) {
  const { label, speaker, text } = chatSaidParts(event)
  return (
    <>
      {`[${label}] `}
      <strong data-testid="chat-speaker">{speaker}</strong>
      {`: ${text}`}
    </>
  )
}
