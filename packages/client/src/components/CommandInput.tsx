// 명령 입력 폼. submit 시 주입된 onSubmit 콜백에 원문을 넘기고 입력을 클리어한다. 해석(아이템 명령·로컬 거부·
// debug:echo)은 호출자(App)가 한다(#264). 빈 문자열은 UI에서 막는다(콜백 미호출) — allowEmpty일 때만 연다.
// 위아래 방향키로 치던 글로 시작하는 이전 명령을 부르고 Esc로 비운다. Enter는 폼 제출에 맡긴다 — 직접 처리하면
// 한글 조합을 끝내는 Enter에서 두 번 보낸다. 터치 화면에서는 끝에 입력줄을 닫는 `닫기`가 있고, 빈 줄의 Esc로도 닫는다.
import { useLayoutEffect, useRef, type FormEvent, type KeyboardEvent, type Ref } from 'react'

import { recallNewer, recallOlder, typedLine, type InputLine } from '../commandLine/commandHistory'
import styles from './CommandInput.module.css'
import { COMMAND_INPUT_ID } from './lineElements'
import { isComposingKey, isPointerClick, isRepeatedClick, preventHeldEnter } from './pressOnce'
import type { FocusHandlers } from './useFocusKeeper'

export interface CommandInputProps {
  /** 입력줄의 글과 불러온 명령의 자리. 입력란 밖에서도 읽고 바꾸므로 부르는 쪽이 든다. */
  line: InputLine
  onLineChange: (line: InputLine) => void
  /** 값이 바뀔 때마다 초점을 글 끝에 둔다. 처음 값에서는 옮기지 않는다. */
  focusRequest?: number
  onSubmit: (text: string) => void
  /** 미연결 시 명령 제출 차단 — 참이면 제출 버튼과 submit 처리를 막는다. 입력란은 비활성화하지 않는다. */
  disabled?: boolean
  /** 참이면 제출해도 보내지 않고 글을 둔다. 버튼은 막지 않는다. */
  held?: boolean
  /** 참이면 보내는 버튼이 `말하기`가 된다. 보내는 방법은 그대로다. */
  saying?: boolean
  /** 한 줄씩 받는 대화(대장간 등) 중 자리표시, 빈 줄 제출 허용, 입력란 위 한 줄 상태 힌트. */
  placeholder?: string
  allowEmpty?: boolean
  hint?: string
  /** 이전 명령(오래된 것부터). 없으면 방향키를 처리하지 않는다. */
  history?: readonly string[]
  /** 입력줄을 닫는다. 있으면 `닫기`가 있고, `보내기`를 눌러도 입력란의 초점을 가져가지 않는다. */
  onClose?: (() => void) | undefined
  formRef?: Ref<HTMLFormElement>
  /** 입력줄이 통째로 사라질 때의 초점을 되찾으려고 form에 건다. */
  focusHandlers?: FocusHandlers
  /** 입력란이 초점을 받을 때마다 부른다. */
  onInputFocus?: (() => void) | undefined
  /** `보내기`를 마우스나 손가락으로 누른 때(이벤트의 timeStamp)를 받아, 보내지 않을 것이면 참이다. */
  blocksPress?: (at: number) => boolean
}

/** 조합 중인 글자나 브라우저 단축키에 쓰는 키인지. */
function isReservedKey(event: KeyboardEvent): boolean {
  const { nativeEvent, shiftKey, ctrlKey, altKey, metaKey } = event
  return isComposingKey(nativeEvent) || shiftKey || ctrlKey || altKey || metaKey
}

/** 키를 누른 뒤의 줄. 바뀌지 않으면 받은 줄을 그대로 돌려준다. */
function lineAfterKey(
  key: string,
  line: InputLine,
  history: readonly string[] | undefined,
): InputLine {
  if (key === 'Escape') return line.text === '' ? line : typedLine('')
  if (history === undefined) return line
  if (key === 'ArrowUp') return recallOlder(line, history)
  if (key === 'ArrowDown') return recallNewer(line, history)
  return line
}

export function CommandInput(props: CommandInputProps) {
  const { line, onLineChange, onSubmit, disabled, placeholder, history, onClose } = props
  const { allowEmpty = false, held = false, saying = false, hint, focusRequest = 0 } = props
  const { formRef, focusHandlers, onInputFocus, blocksPress } = props
  const { text } = line
  const inputRef = useRef<HTMLInputElement>(null)
  const caretToEnd = useRef(false)
  const lastFocusRequest = useRef(focusRequest)

  // 부른 글이 입력란에 들어간 뒤에 커서를 옮긴다. 글을 고칠 때는 커서를 건드리지 않는다.
  useLayoutEffect(() => {
    if (!caretToEnd.current) return
    caretToEnd.current = false
    inputRef.current?.setSelectionRange(line.text.length, line.text.length)
  }, [line])

  useLayoutEffect(() => {
    // 글쓰기 칸을 닫으면 입력란이 다시 만들어진다. 그때 예전 요청으로 초점을 가져가지 않는다.
    if (focusRequest === lastFocusRequest.current) return
    lastFocusRequest.current = focusRequest
    const input = inputRef.current
    if (input === null) return
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
  }, [focusRequest])

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    // 글쓰기 칸을 닫은 Enter를 계속 누르고 있거나 이어서 click하면, 돌아온 입력란의 치던 글이 나갈 수 있어 막는다.
    // 빈 줄도 받는 대화에서는 지금처럼 거듭 보낸다.
    if (!allowEmpty) preventHeldEnter(event)
    if (isReservedKey(event)) return
    // 글을 지운 Esc를 계속 누르고 있는 것으로는 닫지 않는다.
    if (onClose !== undefined && event.key === 'Escape' && text === '' && !event.repeat) {
      event.preventDefault()
      onClose()
      return
    }
    const next = lineAfterKey(event.key, line, history)
    if (next === line) {
      // 부를 명령이 더 없을 때 위쪽을 누르면 브라우저가 커서를 글 앞으로 옮긴다. 기억한 명령이 있으면 막는다.
      const hasHistory = history !== undefined && history.length > 0
      if (event.key === 'ArrowUp' && hasHistory && text.trim() !== '') event.preventDefault()
      return
    }
    event.preventDefault()
    caretToEnd.current = true
    onLineChange(next)
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    if (disabled || held || (text === '' && !allowEmpty)) return
    onSubmit(text)
    onLineChange(typedLine(''))
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} {...focusHandlers}>
      {hint !== undefined && hint !== '' && <p className={styles.hint}>{hint}</p>}
      <div className={onClose === undefined ? styles.box : `${styles.box} ${styles.closable}`}>
        <span className={styles.mark} aria-hidden="true">
          &gt;
        </span>
        <label htmlFor={COMMAND_INPUT_ID} className="visually-hidden">
          명령
        </label>
        <input
          ref={inputRef}
          id={COMMAND_INPUT_ID}
          className={styles.input}
          value={text}
          placeholder={placeholder}
          // 브라우저의 제안 목록이 뜨면 방향키가 그 목록으로 간다.
          autoComplete="off"
          onChange={(event) => onLineChange(typedLine(event.target.value))}
          onKeyDown={handleKeyDown}
          onFocus={onInputFocus}
        />
        <button
          type="submit"
          className={saying ? `${styles.send} ${styles.saying}` : styles.send}
          disabled={disabled}
          // 입력란이 초점을 잃으면 화면 키보드가 내려간다.
          onMouseDown={onClose && ((event) => event.preventDefault())}
          onClick={(event) => {
            const blocked = isPointerClick(event) && blocksPress?.(event.timeStamp) === true
            if (blocked || (!allowEmpty && isRepeatedClick(event))) event.preventDefault()
          }}
        >
          {saying ? '말하기' : '보내기'}
        </button>
        {onClose !== undefined && (
          <button
            type="button"
            className={styles.close}
            // `입력`을 두 번 두드린 둘째 탭이 막 온 이 버튼에 떨어져도 입력란의 초점을 둔다.
            onMouseDown={(event) => {
              if (isRepeatedClick(event)) event.preventDefault()
            }}
            onKeyDown={preventHeldEnter}
            onClick={(event) => {
              if (!isRepeatedClick(event)) onClose()
            }}
          >
            닫기
          </button>
        )}
      </div>
    </form>
  )
}
