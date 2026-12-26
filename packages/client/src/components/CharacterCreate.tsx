// 캐릭터를 한 화면에서 골라 만드는 화면(character-create-screen 스펙 §3.4). 만들던 내용은 App이 갖는다.
import { useId, useLayoutEffect, useRef, type MouseEvent } from 'react'
import { CHARACTER_NAME_MAX, type NameRejectReason } from 'shared/protocol'

import styles from './CharacterCreate.module.css'
import { CHOICE_FIELDS, nameProblem } from './characterDraft'
import { ChoiceGroup } from './ChoiceGroup'
import { DraftSummary } from './DraftSummary'
import frame from './EntryFrame.module.css'
import { isRepeatedClick } from './pressOnce'
import { StatPicker } from './StatPicker'
import type { CharacterCreation } from './useCharacterDraft'

const NAME_REASON_TEXT: Readonly<Record<NameRejectReason, string>> = {
  empty: '이름을 정해 주세요.',
  too_long: `이름이 너무 깁니다. ${CHARACTER_NAME_MAX}자까지 쓸 수 있습니다.`,
  forbidden_char: '이름에 쓸 수 없는 글자가 있습니다.',
  space: '이름 안에는 띄어쓰기를 넣을 수 없습니다.',
  stacked_marks: '글자 위아래에 붙는 부호가 너무 많습니다.',
  taken: '이미 있는 이름입니다. 영문 대소문자만 다른 이름도 쓸 수 없습니다.',
}

/** 원작이 만들 때 동의를 받던 안내와 뜻이 같다. */
const ALIGNMENT_NOTES = {
  1: '다른 사람을 공격할 수 없고 공격받지도 않습니다. 물건을 도둑맞지도 않습니다.',
  2: '공격하고 훔칠 수 있습니다. 다른 악한 사람에게 공격받을 수 있습니다.',
} as const

/** 앞 화면의 버튼을 더블클릭한 둘째 click이 이 화면의 칸을 누르지 않게, 새로 누르기 전까지 막는다. */
function useFreshClicks() {
  const fresh = useRef(false)
  return (event: MouseEvent) => {
    if (fresh.current) return
    if (isRepeatedClick(event)) {
      event.preventDefault()
      event.stopPropagation()
    } else {
      fresh.current = true
    }
  }
}

export interface CharacterCreateProps {
  creation: CharacterCreation
  /** 답을 기다리거나 보낼 수 없는 연결이다. */
  blocked: boolean
}

export function CharacterCreate({ creation, blocked }: CharacterCreateProps) {
  const { draft, nameRejection, change, submit } = creation
  const id = useId()
  const titleRef = useRef<HTMLHeadingElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  // 화면을 열기 전에 받은 거부로는 초점을 옮기지 않는다.
  const seenRejection = useRef(nameRejection)
  const guardClick = useFreshClicks()
  const problem = nameProblem(draft.name)
  const reason = problem ?? nameRejection?.reason

  useLayoutEffect(() => titleRef.current?.focus(), [])

  useLayoutEffect(() => {
    if (nameRejection !== null && nameRejection !== seenRejection.current) nameRef.current?.focus()
    seenRejection.current = nameRejection
  }, [nameRejection])

  return (
    <main className={frame.screen} onClickCapture={guardClick}>
      <div className={styles.content}>
        <h2 ref={titleRef} tabIndex={-1} className={`${frame.title} ${styles.title}`}>
          새 캐릭터
        </h2>
        <div className={styles.fields}>
          <div className={styles.nameField}>
            <label htmlFor={`${id}-name`} className={styles.legend}>
              이름
            </label>
            <input
              ref={nameRef}
              id={`${id}-name`}
              className={styles.name}
              value={draft.name}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={reason !== undefined || undefined}
              aria-describedby={reason && `${id}-reason`}
              onChange={(event) => change({ name: event.target.value })}
            />
            {reason && (
              <p id={`${id}-reason`} className={styles.reason}>
                {NAME_REASON_TEXT[reason]}
              </p>
            )}
          </div>
          <ChoiceGroup
            {...CHOICE_FIELDS.gender}
            value={draft.gender}
            onChange={(gender) => change({ gender })}
          />
          <ChoiceGroup
            {...CHOICE_FIELDS.class}
            value={draft.class}
            onChange={(code) => change({ class: code })}
          />
          <ChoiceGroup
            {...CHOICE_FIELDS.race}
            value={draft.race}
            onChange={(race) => change({ race })}
          />
          <StatPicker
            stats={draft.stats}
            race={draft.race}
            onChange={(stats) => change({ stats })}
          />
          <ChoiceGroup
            {...CHOICE_FIELDS.weapon}
            value={draft.weapon}
            onChange={(weapon) => change({ weapon })}
          />
          <ChoiceGroup
            {...CHOICE_FIELDS.alignment}
            value={draft.alignment}
            notes={ALIGNMENT_NOTES}
            onChange={(alignment) => change({ alignment })}
          />
        </div>
        <DraftSummary
          draft={draft}
          blocked={blocked}
          onStart={problem === null ? submit : () => nameRef.current?.focus()}
        />
      </div>
    </main>
  )
}
