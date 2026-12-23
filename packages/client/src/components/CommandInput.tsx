// 명령 입력 폼. submit 시 주입된 onSubmit 콜백에 원문을 넘기고 입력을 클리어한다. 해석(아이템 명령·로컬 거부·
// debug:echo)은 호출자(App)가 한다(#264). 빈 문자열은 UI에서 막는다(콜백 미호출) — allowEmpty일 때만 연다.
import { useState, type FormEvent } from 'react'

import styles from './CommandInput.module.css'

export interface CommandInputProps {
  onSubmit: (text: string) => void
  /** 미연결 시 명령 제출 차단 — 참이면 제출 버튼과 submit 처리를 막는다. 입력란은 비활성화하지 않는다. */
  disabled?: boolean
  /** 편지 쓰기 중 자리표시("-: "·": "), 빈 줄 제출 허용, 입력란 위 한 줄 상태 힌트(post-office-mail 결정 6). */
  placeholder?: string
  allowEmpty?: boolean
  hint?: string
}

export function CommandInput(props: CommandInputProps) {
  const { onSubmit, disabled, placeholder, allowEmpty = false, hint } = props
  const [text, setText] = useState('')

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    if (disabled || (text === '' && !allowEmpty)) return
    onSubmit(text)
    setText('')
  }

  return (
    <form onSubmit={handleSubmit}>
      {hint !== undefined && hint !== '' && <p className={styles.hint}>{hint}</p>}
      <div className={styles.box}>
        <span className={styles.mark} aria-hidden="true">
          &gt;
        </span>
        <label htmlFor="command-input" className="visually-hidden">
          명령
        </label>
        <input
          id="command-input"
          className={styles.input}
          value={text}
          placeholder={placeholder}
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" className={styles.send} disabled={disabled}>
          보내기
        </button>
      </div>
    </form>
  )
}
