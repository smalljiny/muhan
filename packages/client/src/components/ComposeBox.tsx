// 편지와 게시글을 쓰는 여러 줄 칸(web-client-compose-box 스펙 §3.3·§3.4). 명령 입력란의 자리에 온다.
// - 쓰는 글은 여기서 든다. 부르는 쪽이 key를 바꾸면 버린다.
// - 보이는 줄 수, 보낼 수 있는지의 판정, 보내는 줄은 모두 draftLines의 한 결과다.
// - `.`과 `!!`로 끝내는 것은 키가 아니라 글의 변화로 가린다(finishByNewline). 한글 조합을 끝내는 Enter와 Enter 키를
//   알리지 않는 휴대폰 키보드 때문이다. 붙여 넣거나 되돌린 줄바꿈으로는 끝내지 않는다.
//   폼을 쓰지 않아 제목 칸의 Enter도 보내지 않는다.
// - 열리면 처음 쓸 칸에 초점을 둔다. 닫힌 뒤의 초점은 InputArea가 맡는다.
import { useId, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'

import {
  DRAFT_LIMITS,
  draftLines,
  draftProblem,
  finishByNewline,
  type Draft,
  type DraftKind,
} from '../commandLine/composeDraft'
import type { OpenDraft } from '../commandLine/useComposer'
import styles from './ComposeBox.module.css'
import { preventHeldEnter } from './pressOnce'

export interface ComposeBoxProps {
  draft: OpenDraft
  onSend: (draft: Draft) => void
  onCancel: () => void
  /** 버튼을 키보드가 아니라 마우스나 손가락으로 눌러 칸을 닫기 직전에 부른다. */
  onPointerClose: () => void
  /** 미연결 시 송신 차단. */
  disabled: boolean
}

const WORDS: Readonly<Record<DraftKind, { readonly send: string; readonly guide: string }>> = {
  mail: { send: '보내기', guide: '새 줄에 마침표(.)만 쓰고 Enter를 눌러도 보냅니다.' },
  board: { send: '올리기', guide: '새 줄에 마침표(.)만 쓰고 Enter를 눌러도 올립니다.' },
}

const HIDDEN = { visibility: 'hidden' } as const

/** 칸에 쓴 것과, 보낼 수 없어 되돌린 `.`의 까닭. */
interface Written {
  readonly title: string
  readonly text: string
  /** 한 번이라도 썼는지. 지워서 비어도 참이다. */
  readonly started: boolean
  readonly refusal: string | null
}

const UNWRITTEN: Written = { title: '', text: '', started: false, refusal: null }

function draftOf(kind: DraftKind, title: string, text: string): Draft {
  const lines = draftLines(kind, text)
  return kind === 'mail' ? { kind, lines } : { kind, title, lines }
}

/**
 * 붙여 넣기, 끌어다 놓기, 되붙이기(yank), 실행 취소, 다시 실행으로 바뀐 글인지. 이때 들어온 줄바꿈은 친 Enter가 아니다.
 * `insertFrom`으로 묶지 않는다. insertFromComposition은 친 글이다.
 */
function isUntypedChange(change: Event): boolean {
  if (!(change instanceof InputEvent)) return false
  const { inputType } = change
  return (
    inputType === 'insertFromPaste' ||
    inputType === 'insertFromPasteAsQuotation' ||
    inputType === 'insertFromDrop' ||
    inputType === 'insertFromYank' ||
    inputType.startsWith('history')
  )
}

function headingOf(draft: OpenDraft): string {
  return draft.kind === 'mail' ? `${draft.recipient}에게 편지를 쓰는 중` : '게시물을 쓰는 중'
}

export function ComposeBox({
  draft: open,
  onSend,
  onCancel,
  onPointerClose,
  disabled,
}: ComposeBoxProps) {
  const { kind } = open
  const headingId = useId()
  const titleId = useId()
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const [{ title, text, started, refusal }, setWritten] = useState(UNWRITTEN)
  const draft = draftOf(kind, title, text)
  const problem = refusal ?? draftProblem(draft)
  const { maxLines } = DRAFT_LIMITS[kind]
  const over = draft.lines.length > maxLines
  const reason = started ? problem : null

  function finish(finalText: string): void {
    if (disabled) return
    const finalDraft = draftOf(kind, title, finalText)
    const finalProblem = draftProblem(finalDraft)
    if (finalProblem === null) onSend(finalDraft)
    else setWritten({ title, text, started: true, refusal: finalProblem })
  }

  function changeText(next: string, change: Event): void {
    const ending = isUntypedChange(change) ? null : finishByNewline(kind, text, next)
    if (ending === null) setWritten({ title, text: next, started: true, refusal: null })
    else if (ending.kind === 'cancel') onCancel()
    else finish(ending.text)
  }

  function handleTitleKeyDown(event: KeyboardEvent): void {
    // 한글 조합을 끝내는 Enter는 제목에 남는다. 조합 중인데 isComposing이 거짓인 브라우저는 keyCode 229로 가린다.
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return
    // 막지 않으면 초점이 옮겨 간 글 칸에 줄바꿈이 들어간다.
    event.preventDefault()
    // 명령을 보낸 Enter를 누른 채 칸이 열려도 제목을 건너뛰지 않는다.
    if (!event.repeat) bodyRef.current?.focus()
  }

  /** 제목에서 넘어온 Enter를 계속 누르고 있어도 글이 빈 줄로 시작하지 않게 한다. */
  function handleBodyKeyDown(event: KeyboardEvent): void {
    if (text === '') preventHeldEnter(event)
  }

  /** 닫는 버튼의 click. 키보드로 누른 click은 detail이 0이다. */
  const closeWith = (close: () => void) => (event: MouseEvent) => {
    if (event.detail !== 0) onPointerClose()
    close()
  }

  return (
    <section className={styles.compose} aria-labelledby={headingId}>
      <div className={styles.header}>
        <p id={headingId} className={styles.heading}>
          {headingOf(open)}
        </p>
        <p className={over ? `${styles.count} ${styles.over}` : styles.count}>
          {`${draft.lines.length} / ${maxLines}줄`}
        </p>
      </div>
      {kind === 'board' && (
        <div className={styles.titleRow}>
          <label htmlFor={titleId} className={styles.titleLabel}>
            제목
          </label>
          <input
            id={titleId}
            className={styles.title}
            value={title}
            autoComplete="off"
            autoFocus
            enterKeyHint="next"
            onKeyDown={handleTitleKeyDown}
            onChange={(event) =>
              setWritten({ title: event.target.value, text, started: true, refusal: null })
            }
          />
        </div>
      )}
      <textarea
        ref={bodyRef}
        className={styles.body}
        aria-label="내용"
        placeholder="내용을 쓰세요"
        rows={8}
        autoFocus={kind === 'mail'}
        spellCheck={false}
        value={text}
        onKeyDown={handleBodyKeyDown}
        onChange={(event) => changeText(event.target.value, event.nativeEvent)}
      />
      <div className={styles.footer}>
        <div className={styles.notes}>
          {/* 자리는 남겨 까닭이 짧아도 버튼이 움직이지 않는다. */}
          <p className={styles.note} style={reason === null ? undefined : HIDDEN}>
            {WORDS[kind].guide}
          </p>
          {/* 까닭이 생기기 전부터 있어야 스크린 리더가 바뀐 것을 읽는다. */}
          <p role="status" className={styles.note}>
            {reason}
          </p>
        </div>
        <button type="button" className={styles.cancel} onClick={closeWith(onCancel)}>
          그만두기
        </button>
        <button
          type="button"
          className={styles.send}
          disabled={disabled || problem !== null}
          onClick={closeWith(() => onSend(draft))}
        >
          {WORDS[kind].send}
        </button>
      </div>
    </section>
  )
}
