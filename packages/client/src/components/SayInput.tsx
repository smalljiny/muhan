// 방 채팅(say 채널) 입력 폼 — 입력란 + 제출 버튼 `말`. WsClient를 참조하지 않고 onSay 콜백 주입만으로 동작한다
// (RoomPanel·SuggestionBar 관례).
//
// 입력 상한은 shared/protocol의 CHAT_TEXT_MAX를 maxLength로 건다 — 값을 복제하지 않아 길이 때문에 송신 검증이
// 실패하는 경로가 없다(D15). 빈 문자열은 min(1) 위반이므로 UI에서 막는다(콜백 미호출).
// onSay가 true를 돌려줄 때만 초안을 비운다. false(미연결·닫히는 중인 소켓·송신 예외 등)면 초안을 남기고 폼 아래에
// `보내지 못했습니다.`를 보이며, 다음 송신이 성공하면 문구를 지운다.
// disabled는 CommandInput 관례대로 제출 버튼과 submit 처리만 막고 입력란은 열어 둔다(초안 작성은 허용).
import { useState, type FormEvent } from 'react'
import { CHAT_TEXT_MAX } from 'shared/protocol'

import styles from './forms.module.css'

export interface SayInputProps {
  /** 방 채팅 송신 콜백. 송신에 성공하면 true, 실패하면 false를 돌려준다. */
  onSay: (text: string) => boolean
  /** 미연결 시 조작 차단 — 참이면 제출 버튼과 submit 처리를 막는다. */
  disabled?: boolean
}

const SEND_FAILED_TEXT = '보내지 못했습니다.'

export function SayInput({ onSay, disabled }: SayInputProps) {
  const [draft, setDraft] = useState('')
  const [failed, setFailed] = useState(false)

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    if (disabled || draft === '') return
    const sent = onSay(draft)
    setFailed(!sent)
    if (sent) setDraft('')
  }

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      <label htmlFor="say-input" className={styles.lead}>
        말 입력
      </label>
      <input
        id="say-input"
        className={styles.field}
        value={draft}
        maxLength={CHAT_TEXT_MAX}
        onChange={(event) => setDraft(event.target.value)}
      />
      <button type="submit" disabled={disabled}>
        말
      </button>
      {failed && (
        <p role="alert" className={styles.error}>
          {SEND_FAILED_TEXT}
        </p>
      )}
    </form>
  )
}
