// 도망수치 설정 폼 — `도망수치 [정수 입력][설정][해제]`. WsClient를 참조하지 않고 onSet·onClear 콜백 주입만으로
// 동작한다(CastForm·SuggestionBar 관례). 텍스트 명령 파서가 없어(CommandInput은 debug:echo 전용) 이 폼이 원본
// `설정 도망수치 [값]`·`해제 도망수치`의 유일한 입력 경로다(D10, CastForm 선례). 버튼 라벨은 원본 동사다.
//
// 입력 해석: 앞뒤 공백을 뗀 값이 비었으면 onSet(undefined)(원본 인자 없음 → 서버가 10으로 해석). `/^-?\d+$/`이고
// −2147483648 ~ 2147483647(서버 스키마 setOption.value와 같은 C long 32비트 경계, D9)이면 onSet(n). 그 밖
// (`1.5`·`abc`·범위 밖)은 보내지 않고 `정수를 입력하세요.`(role="alert")를 보이며 input에 aria-invalid를 붙인다
// (CastForm 실패 문구 선례). 이 표시는 입력이 유효한 값으로 바뀌거나 유효한 설정을 보낼 때 지운다.
// 1·0·음수 같은 값의 해석(10, 최소 2, 16비트 잘림)은 서버가 맡는다.
//
// 결과는 이 컴포넌트가 다루지 않는다 — character:options·character:optionCleared는 로그가 보인다.
// 입력 초안은 로컬 상태이고 송신 뒤에도 비우지 않는다. 폼 안에 놓여도 제출하지 않도록 버튼은 type="button"이다.
// disabled는 입력과 두 버튼을 모두 막는다(SuggestionBar와 같은 미연결 차단).
import { useState } from 'react'

import styles from './forms.module.css'

export interface OptionsFormProps {
  /** 미연결 시 조작 차단 — 참이면 입력과 두 버튼을 비활성화한다. */
  disabled: boolean
  /** `설정` — 값 생략(undefined)은 원본 인자 없음이다. */
  onSet: (value?: number) => void
  /** `해제` — 도망수치 해제 송신 콜백. */
  onClear: () => void
}

const INT32_MIN = -2147483648
const INT32_MAX = 2147483647
const INTEGER_PATTERN = /^-?\d+$/
const INVALID_TEXT = '정수를 입력하세요.'

type ParsedInput =
  { readonly ok: true; readonly value: number | undefined } | { readonly ok: false }

function parseThreshold(raw: string): ParsedInput {
  const text = raw.trim()
  if (text === '') return { ok: true, value: undefined }
  if (!INTEGER_PATTERN.test(text)) return { ok: false }
  const value = Number(text)
  if (value < INT32_MIN || value > INT32_MAX) return { ok: false }
  return { ok: true, value }
}

export function OptionsForm({ disabled, onSet, onClear }: OptionsFormProps) {
  const [draft, setDraft] = useState('')
  const [invalid, setInvalid] = useState(false)

  function handleChange(next: string): void {
    setDraft(next)
    if (invalid && parseThreshold(next).ok) setInvalid(false)
  }

  function handleSet(): void {
    const parsed = parseThreshold(draft)
    setInvalid(!parsed.ok)
    if (!parsed.ok) return
    onSet(parsed.value)
  }

  return (
    <div role="group" aria-label="도망수치 설정" className={styles.form}>
      <label htmlFor="option-wimpy" className={styles.lead}>
        도망수치
      </label>
      <input
        id="option-wimpy"
        className={styles.short}
        inputMode="numeric"
        value={draft}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        onChange={(event) => handleChange(event.target.value)}
      />{' '}
      <button type="button" disabled={disabled} onClick={handleSet}>
        설정
      </button>{' '}
      <button type="button" disabled={disabled} onClick={() => onClear()}>
        해제
      </button>
      {invalid && (
        <p role="alert" className={styles.error}>
          {INVALID_TEXT}
        </p>
      )}
    </div>
  )
}
