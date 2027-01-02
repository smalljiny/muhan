// 들어갈 캐릭터를 고르고 지우는 화면(character-create-screen 스펙 §3.4). 한 줄이 들어가는 버튼이고, 삭제는 그 옆의
// 다른 버튼이다. 확인 칸은 한 번에 한 줄에만 열린다.
import { useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import {
  classLabel,
  levelTitle,
  MAX_CHARACTERS_PER_ACCOUNT,
  raceLabel,
  type CharacterSummary,
} from 'shared/protocol'

import { AwaitingButton } from './AwaitingButton'
import styles from './CharacterSelect.module.css'
import { DeleteConfirm } from './DeleteConfirm'
import frame from './EntryFrame.module.css'

interface SelectActions {
  /** 명령을 보낼 수 있는 연결인지. */
  connected: boolean
  /** 앞서 보낸 명령의 답을 기다리는 중인지. */
  awaiting: boolean
  onEnter: (characterId: string) => void
  onDelete: (characterId: string, confirm: string) => void
}

export interface CharacterSelectProps extends SelectActions {
  characters: readonly CharacterSummary[]
  /** 만들기 화면에서 돌아올 때 초점을 받는 제목과 버튼. */
  titleRef: RefObject<HTMLHeadingElement | null>
  createRef: RefObject<HTMLButtonElement | null>
  onCreate: () => void
}

interface CharacterRowProps extends SelectActions {
  character: CharacterSummary
  confirming: boolean
  onConfirmingChange: (confirming: boolean) => void
}

function CharacterRow({
  character: { characterId, name, level, class: classCode, race },
  confirming,
  onConfirmingChange,
  connected,
  awaiting,
  onEnter,
  onDelete,
}: CharacterRowProps) {
  const openerRef = useRef<HTMLButtonElement>(null)
  const title = levelTitle(classCode, level)

  function cancel(): void {
    onConfirmingChange(false)
    openerRef.current?.focus()
  }

  return (
    <li className={styles.row}>
      <AwaitingButton
        className={styles.enter}
        awaiting={awaiting}
        disabled={!connected}
        onPress={() => onEnter(characterId)}
      >
        <strong className={styles.name}>{name}</strong>{' '}
        <span className={styles.level}>Lv.{level}</span>{' '}
        <span className={styles.class}>
          {classLabel(classCode)}
          {title !== '' && ` · ${title}`}
        </span>{' '}
        <span className={styles.race}>{raceLabel(race)}</span>
      </AwaitingButton>
      <AwaitingButton
        ref={openerRef}
        className={styles.opener}
        aria-label={`${name} 삭제`}
        aria-expanded={confirming}
        // 끊긴 동안 그만두어도 초점이 돌아올 수 있게 disabled로 막지 않는다.
        awaiting={awaiting || !connected}
        onPress={() => onConfirmingChange(!confirming)}
      >
        삭제
      </AwaitingButton>
      {confirming && (
        <DeleteConfirm
          name={name}
          connected={connected}
          awaiting={awaiting}
          onDelete={(confirm) => onDelete(characterId, confirm)}
          onCancel={cancel}
        />
      )}
    </li>
  )
}

export function CharacterSelect({
  characters,
  titleRef,
  createRef,
  onCreate,
  ...actions
}: CharacterSelectProps) {
  const fullNoteId = useId()
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const deleted =
    confirmingId !== null && !characters.some(({ characterId }) => characterId === confirmingId)
  const full = characters.length >= MAX_CHARACTERS_PER_ACCOUNT

  // 초점이 있던 확인 칸이 줄과 함께 사라졌다.
  useLayoutEffect(() => {
    if (!deleted) return
    titleRef.current?.focus()
    setConfirmingId(null)
  }, [deleted, titleRef])

  return (
    <main className={frame.screen}>
      <div className={styles.content}>
        <h2 ref={titleRef} tabIndex={-1} className={frame.title}>
          누구로 들어가시겠습니까?
        </h2>
        {characters.length === 0 ? (
          <p>아직 캐릭터가 없습니다.</p>
        ) : (
          <ul role="list" aria-label="캐릭터 목록" className={styles.rows}>
            {characters.map((character) => (
              <CharacterRow
                key={character.characterId}
                {...actions}
                character={character}
                confirming={character.characterId === confirmingId}
                onConfirmingChange={(confirming) =>
                  setConfirmingId(confirming ? character.characterId : null)
                }
              />
            ))}
          </ul>
        )}
        <div className={styles.creation}>
          <AwaitingButton
            ref={createRef}
            className={styles.create}
            awaiting={actions.awaiting}
            disabled={full}
            aria-describedby={full ? fullNoteId : undefined}
            onPress={onCreate}
          >
            새 캐릭터 만들기
          </AwaitingButton>
          {full && (
            <p id={fullNoteId} className={styles.note}>
              캐릭터는 다섯까지 만들 수 있습니다.
            </p>
          )}
        </div>
      </div>
    </main>
  )
}
