// 편지와 게시글을 쓰는 여러 줄 칸(web-client-compose-box 스펙 §3.3·§3.4). 명령 입력란의 자리에 온다.
// - 쓰는 글은 여기서 든다. 부르는 쪽이 key를 바꾸면 버린다.
// - 보이는 줄 수, 보낼 수 있는지의 판정, 보내는 줄은 모두 draftLines의 한 결과다.
// - `.`과 `!!`로 끝내는 것은 키가 아니라 글의 변화로 가린다(finishByNewline). 한글 조합을 끝내는 Enter와 Enter 키를
//   알리지 않는 휴대폰 키보드 때문이다. 폼을 쓰지 않아 제목 칸의 Enter도 보내지 않는다.
import { useId, useState } from 'react'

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

export interface ComposeBoxProps {
  draft: OpenDraft
  onSend: (draft: Draft) => void
  onCancel: () => void
  /** 미연결 시 송신 차단. */
  disabled: boolean
}

const WORDS: Readonly<Record<DraftKind, { readonly send: string; readonly guide: string }>> = {
  mail: { send: '보내기', guide: '새 줄에 마침표(.)만 쓰고 Enter를 눌러도 보냅니다.' },
  board: { send: '올리기', guide: '새 줄에 마침표(.)만 쓰고 Enter를 눌러도 올립니다.' },
}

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

function headingOf(draft: OpenDraft): string {
  return draft.kind === 'mail' ? `${draft.recipient}에게 편지를 쓰는 중` : '게시물을 쓰는 중'
}

export function ComposeBox({ draft: open, onSend, onCancel, disabled }: ComposeBoxProps) {
  const { kind } = open
  const titleId = useId()
  const [{ title, text, started, refusal }, setWritten] = useState(UNWRITTEN)
  const draft = draftOf(kind, title, text)
  const problem = refusal ?? draftProblem(draft)
  const { maxLines } = DRAFT_LIMITS[kind]
  const over = draft.lines.length > maxLines

  function finish(finalText: string): void {
    if (disabled) return
    const finalDraft = draftOf(kind, title, finalText)
    const finalProblem = draftProblem(finalDraft)
    if (finalProblem === null) onSend(finalDraft)
    else setWritten({ title, text, started: true, refusal: finalProblem })
  }

  function changeText(next: string): void {
    const ending = finishByNewline(kind, text, next)
    if (ending === null) setWritten({ title, text: next, started: true, refusal: null })
    else if (ending.kind === 'cancel') onCancel()
    else finish(ending.text)
  }

  return (
    <div className={styles.compose}>
      <div className={styles.header}>
        <p className={styles.heading}>{headingOf(open)}</p>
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
            onChange={(event) =>
              setWritten({ title: event.target.value, text, started: true, refusal: null })
            }
          />
        </div>
      )}
      <textarea
        className={styles.body}
        aria-label="내용"
        placeholder="내용을 쓰세요"
        rows={8}
        spellCheck={false}
        value={text}
        onChange={(event) => changeText(event.target.value)}
      />
      <div className={styles.footer}>
        <p className={styles.guide}>{(started ? problem : null) ?? WORDS[kind].guide}</p>
        <button type="button" className={styles.cancel} onClick={onCancel}>
          그만두기
        </button>
        <button
          type="button"
          className={styles.send}
          disabled={disabled || problem !== null}
          onClick={() => onSend(draft)}
        >
          {WORDS[kind].send}
        </button>
      </div>
    </div>
  )
}
