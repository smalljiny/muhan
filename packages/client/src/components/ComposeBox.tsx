// 편지와 게시글을 쓰는 여러 줄 칸(web-client-compose-box 스펙 §3.3·§3.4). 명령 입력란의 자리에 온다.
// - 쓰는 글은 여기서 든다. 부르는 쪽이 key를 바꾸면 버린다.
// - 보이는 줄 수, 보낼 수 있는지의 판정, 보내는 줄은 모두 draftOf가 만든 한 초안이다.
//   끝내는 `.` 줄은 초안에서만 빠지고, 보내지 못하면 칸에 그대로 남는다.
// - `.`과 `!!`로 끝내는 것은 키가 아니라 글의 변화로 가린다(finishByNewline). 한글 조합을 끝내는 Enter와 Enter 키를
//   알리지 않는 휴대폰 키보드 때문이다. 붙여 넣거나 되돌린 줄바꿈으로는 끝내지 않는다.
//   폼을 쓰지 않아 제목 칸의 Enter도 보내지 않는다.
// - 열리면 처음 쓸 칸에 초점을 둔다. 닫힌 뒤의 초점은 InputArea가 맡는다.
import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
} from 'react'

import {
  DRAFT_LIMITS,
  draftLines,
  draftProblem,
  finishByNewline,
  withoutEndMark,
  type Draft,
  type DraftKind,
} from '../commandLine/composeDraft'
import type { OpenDraft } from '../commandLine/useComposer'
import styles from './ComposeBox.module.css'
import { isComposingKey, preventHeldEnter } from './pressOnce'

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

/** 글 칸. 폭이 바뀌어 사라진 버튼의 초점을 받을 때 찾는다. */
export const COMPOSE_BODY_ID = 'compose-body'

const HIDDEN = { visibility: 'hidden' } as const

/** 칸에 쓴 것. */
interface Written {
  readonly title: string
  readonly text: string
  /** 한 번이라도 썼는지. 지워서 비어도 참이다. */
  readonly started: boolean
}

const UNWRITTEN: Written = { title: '', text: '', started: false }

function draftOf(kind: DraftKind, title: string, text: string): Draft {
  const lines = draftLines(kind, withoutEndMark(text))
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

/**
 * 영역이 스크롤해도 글 칸이 버튼 뒤에 걸치지 않게 한다. 브라우저는 초점을 받은 칸이 아니라 커서만 보이게 스크롤한다.
 * 까닭이 칸의 제목 자리에 뜨는 빠듯한 화면에서만 한다. 그 화면은 CSS가 정하고 칸을 격자로 바꾼다.
 */
function revealBody(body: HTMLTextAreaElement): void {
  const box = body.parentElement
  if (box === null || getComputedStyle(box).display !== 'grid') return
  body.scrollIntoView({ block: 'nearest' })
}

/** 끝까지 내린 것으로 보는 여유. 브라우저는 커서만 보이게 내려, 칸의 아래 여백이 남을 수 있다. */
const END_SLACK_PX = 16

/**
 * 글 칸의 높이가 before에서 낮아졌을 때 치고 있는 끝줄이 칸의 아래로 잘리지 않게 한다. 브라우저는 다음 글자를 칠 때까지
 * 칸의 안을 스크롤하지 않는다. 글의 가운데를 고치거나 위로 올려 읽는 중이면 그대로 둔다.
 */
function keepLastLineShown(body: HTMLTextAreaElement, before: number): void {
  const { clientHeight, scrollHeight, scrollTop, selectionStart, value } = body
  const wasAtEnd = scrollTop + before >= scrollHeight - END_SLACK_PX
  if (clientHeight >= before || !wasAtEnd || selectionStart !== value.length) return
  body.scrollTop = scrollHeight
}

/**
 * 칸을 담고 세로로 스크롤하는 영역. 폭 1080px과 높이 600px을 모두 넘는 화면에는 없어, 거기서 연 칸은 창을 줄여도 크기를
 * 지켜보지 않는다.
 */
function scrollAreaOf(body: Element): Element | null {
  for (let it = body.parentElement; it !== null; it = it.parentElement) {
    if (getComputedStyle(it).overflowY === 'auto') return it
  }
  return null
}

/**
 * 쓰는 동안 자리가 바뀌어도 다음 글자를 칠 때까지 치는 줄이 가려 있지 않게 한다. 까닭이 두 줄이 되거나, 까닭이
 * 사라져 두 줄 제목이 돌아오면 글 칸이 내려가거나 낮아지고, 화면 키보드가 올라오면 영역이 줄어든다.
 */
function useBodyShown(bodyRef: RefObject<HTMLTextAreaElement | null>, reason: string | null): void {
  const heightRef = useRef(0)
  const keepShown = useCallback((body: HTMLTextAreaElement) => {
    const before = heightRef.current
    heightRef.current = body.clientHeight
    if (body !== document.activeElement) return
    keepLastLineShown(body, before)
    revealBody(body)
  }, [])

  useLayoutEffect(() => {
    if (bodyRef.current !== null) keepShown(bodyRef.current)
  }, [bodyRef, reason, keepShown])

  useLayoutEffect(() => {
    const body = bodyRef.current
    const area = body === null ? null : scrollAreaOf(body)
    if (body === null || area === null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => keepShown(body))
    observer.observe(area)
    return () => observer.disconnect()
  }, [bodyRef, keepShown])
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
  const [{ title, text, started }, setWritten] = useState(UNWRITTEN)
  const draft = draftOf(kind, title, text)
  const problem = draftProblem(draft)
  const { maxLines } = DRAFT_LIMITS[kind]
  const over = draft.lines.length > maxLines
  const reason = started ? problem : null
  const blocked = disabled || problem !== null

  useBodyShown(bodyRef, reason)

  function changeText(next: string, change: Event): void {
    const ending = isUntypedChange(change) ? null : finishByNewline(kind, text, next)
    if (ending === null) setWritten({ title, text: next, started: true })
    else if (ending === 'cancel') onCancel()
    else if (!blocked) onSend(draft)
  }

  function handleTitleKeyDown(event: KeyboardEvent): void {
    // 한글 조합을 끝내는 Enter는 제목에 남는다.
    if (event.key !== 'Enter' || isComposingKey(event.nativeEvent)) return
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
            onChange={(event) => setWritten({ title: event.target.value, text, started: true })}
          />
        </div>
      )}
      <textarea
        ref={bodyRef}
        id={COMPOSE_BODY_ID}
        className={styles.body}
        aria-label="내용"
        placeholder="내용을 쓰세요"
        rows={8}
        autoFocus={kind === 'mail'}
        spellCheck={false}
        value={text}
        onFocus={(event) => revealBody(event.currentTarget)}
        onKeyDown={handleBodyKeyDown}
        onChange={(event) => changeText(event.target.value, event.nativeEvent)}
      />
      <div className={styles.footer}>
        <div className={styles.notes}>
          {/* 자리는 남겨 까닭이 짧아도 버튼이 움직이지 않는다. */}
          <p
            className={`${styles.note} ${styles.guide}`}
            style={reason === null ? undefined : HIDDEN}
          >
            {WORDS[kind].guide}
          </p>
          {/* 까닭이 생기기 전부터 있어야 스크린 리더가 바뀐 것을 읽는다. */}
          <p role="status" className={styles.note}>
            {reason}
          </p>
        </div>
        <div className={styles.actions}>
          <button type="button" className={styles.cancel} onClick={closeWith(onCancel)}>
            그만두기
          </button>
          <button
            type="button"
            className={styles.send}
            disabled={blocked}
            onClick={closeWith(() => onSend(draft))}
          >
            {WORDS[kind].send}
          </button>
        </div>
      </div>
    </section>
  )
}
