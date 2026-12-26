// 캐릭터를 지우기 전에 확인하는 칸. 정해진 글을 정확히 쳐야 지울 수 있다. 쓰는 글은 여기서 들고, 닫으면 버린다.
import { useEffect, useId, useState, type FormEvent, type KeyboardEvent } from 'react'
import { withJosa } from 'shared/naming'
import { DELETE_CONFIRM_VALUE } from 'shared/protocol'

import { AwaitingButton } from './AwaitingButton'
import styles from './CharacterSelect.module.css'
import { isComposingKey, preventHeldEnter } from './pressOnce'

export interface DeleteConfirmProps {
  name: string
  connected: boolean
  awaiting: boolean
  onDelete: (confirm: string) => void
  onCancel: () => void
}

export function DeleteConfirm({
  name,
  connected,
  awaiting,
  onDelete,
  onCancel,
}: DeleteConfirmProps) {
  const guideId = useId()
  const [text, setText] = useState('')
  const ready = connected && text === DELETE_CONFIRM_VALUE

  // 초점이 다른 줄에 있어도 닫히게 문서에서 듣는다.
  useEffect(() => {
    if (awaiting) return
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && !isComposingKey(event)) onCancel()
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [awaiting, onCancel])

  function handleKeyDown(event: KeyboardEvent): void {
    preventHeldEnter(event)
    // 조합 중에도 칸에는 다 쓴 글이 보이므로, 조합을 끝내는 Enter가 지우지 않게 한다.
    if (event.key === 'Enter' && isComposingKey(event.nativeEvent)) event.preventDefault()
  }

  function submit(): void {
    if (ready && !awaiting) onDelete(text)
  }

  function handleSubmit(event: FormEvent): void {
    event.preventDefault()
    submit()
  }

  return (
    <form className={styles.confirm} onSubmit={handleSubmit}>
      <p id={guideId} className={styles.guide}>
        {withJosa(name, '을/를')} 지우면 되돌릴 수 없습니다. 지우려면{' '}
        <strong className={styles.confirmText}>{DELETE_CONFIRM_VALUE}</strong>를 입력하세요.
      </p>
      <input
        className={styles.answer}
        aria-labelledby={guideId}
        value={text}
        autoComplete="off"
        autoFocus
        spellCheck={false}
        onKeyDown={handleKeyDown}
        onChange={(event) => setText(event.target.value)}
      />
      <AwaitingButton
        className={styles.delete}
        awaiting={awaiting}
        disabled={!ready}
        onPress={submit}
      >
        삭제
      </AwaitingButton>
      <AwaitingButton className={styles.cancel} awaiting={awaiting} onPress={onCancel}>
        그만두기
      </AwaitingButton>
    </form>
  )
}
