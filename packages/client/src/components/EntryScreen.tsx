// 게임 화면에 들어가기 전 단계 — 연결 중, 캐릭터 선택, 캐릭터 만들기.
import { useLayoutEffect, useRef } from 'react'

import type { ConnectionStatus, WsClientSnapshot } from '../transport/wsClient'
import { CharacterCreate } from './CharacterCreate'
import { CharacterSelect } from './CharacterSelect'
import styles from './EntryScreen.module.css'
import { SessionPrompt } from './SessionPrompt'
import type { CharacterCreation } from './useCharacterDraft'

export interface EntryScreenProps {
  status: ConnectionStatus
  session: WsClientSnapshot['session']
  creation: CharacterCreation
  onSelectCharacter: (characterId: string) => void
  onDeleteCharacter: (characterId: string, confirm: string) => void
  onReplyPrompt: (promptId: string, value: string) => void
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

export function EntryScreen({
  status,
  session,
  creation,
  onSelectCharacter,
  onDeleteCharacter,
  onReplyPrompt,
}: EntryScreenProps) {
  const { phase, characterList, activePrompt, awaitingReply } = session
  const returnFocus = useReturnFocus(creation.creating, phase === 'selecting')
  // 끊긴 뒤에도 새 소켓이 hello를 받을 때까지 phase가 남는다. 고를 수 있는 연결은 협상을 시작한 것뿐이다.
  const connected = status === 'negotiating' && phase === 'selecting'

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

  // 클로저가 렌더 시점의 promptId를 캡처한다. 값은 가공하지 않는다.
  const reply = (value: string) => {
    if (activePrompt !== null) onReplyPrompt(activePrompt.promptId, value)
  }
  return (
    <main className={styles.scroll}>
      <div className={styles.content}>
        {phase === 'creating' && activePrompt !== null ? (
          <SessionPrompt prompt={activePrompt} onSelectOption={reply} onSubmitText={reply} />
        ) : (
          <p>연결 중…</p>
        )}
      </div>
    </main>
  )
}
