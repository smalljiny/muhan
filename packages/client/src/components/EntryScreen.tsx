// 게임 화면에 들어가기 전 단계 — 연결 중, 캐릭터 선택, 캐릭터 만들기. 오류 배너는 어느 단계에서나 본문의 위쪽 끝에 겹친다.
import { useLayoutEffect, useRef } from 'react'

import type { ConnectionStatus, WsClientSnapshot } from '../transport/wsClient'
import { CharacterCreate } from './CharacterCreate'
import { CharacterSelect } from './CharacterSelect'
import styles from './EntryScreen.module.css'
import { ErrorOverlay, type OverlaidErrors } from './ErrorOverlay'
import { canChooseCharacter, type CharacterCreation } from './useCharacterDraft'

export interface EntryScreenProps {
  status: ConnectionStatus
  session: WsClientSnapshot['session']
  creation: CharacterCreation
  errors: OverlaidErrors
  onSelectCharacter: (characterId: string) => void
  onDeleteCharacter: (characterId: string, confirm: string) => void
}

/**
 * 만들기 화면을 닫으면 연 버튼으로, 자리가 없어 못 누르면 제목으로 초점을 옮긴다. 협상 중에 닫혀 아직 선택 화면이
 * 없으면 뜰 때 옮기고, 그사이 다른 곳으로 간 초점은 빼앗지 않는다.
 */
function useReturnFocus(creating: boolean, selecting: boolean) {
  const titleRef = useRef<HTMLHeadingElement>(null)
  const createRef = useRef<HTMLButtonElement>(null)
  const owed = useRef(false)

  useLayoutEffect(() => {
    if (creating) owed.current = true
    if (creating || !selecting || !owed.current) return
    owed.current = false
    if (document.activeElement !== document.body) return
    const target = createRef.current?.disabled === false ? createRef : titleRef
    target.current?.focus()
  }, [creating, selecting])

  return { titleRef, createRef }
}

export function EntryScreen({ errors, ...props }: EntryScreenProps) {
  return (
    <div className={styles.frame}>
      <ErrorOverlay {...errors} place="entry" />
      <EntryStep {...props} />
    </div>
  )
}

function EntryStep({
  status,
  session,
  creation,
  onSelectCharacter,
  onDeleteCharacter,
}: Omit<EntryScreenProps, 'errors'>) {
  const { phase, characterList, awaitingReply } = session
  const returnFocus = useReturnFocus(creation.creating, phase === 'selecting')
  const connected = canChooseCharacter({ status, session })

  // 재연결하는 동안 phase가 바뀌어도 화면을 그대로 둔다.
  if (creation.creating) {
    return <CharacterCreate creation={creation} blocked={awaitingReply || !connected} />
  }

  if (phase === 'selecting') {
    return (
      <CharacterSelect
        {...returnFocus}
        characters={characterList}
        connected={connected}
        awaiting={awaitingReply}
        onEnter={onSelectCharacter}
        onDelete={onDeleteCharacter}
        onCreate={creation.open}
      />
    )
  }

  return (
    <main className={styles.scroll}>
      <div className={styles.content}>
        <p>연결 중…</p>
      </div>
    </main>
  )
}
