// 게임 화면에 들어가기 전 단계 — 연결 중, 캐릭터 선택, 캐릭터 만들기.
import type { ConnectionStatus, WsClientSnapshot } from '../transport/wsClient'
import { CharacterSelect } from './CharacterSelect'
import styles from './EntryScreen.module.css'
import { SessionPrompt } from './SessionPrompt'

/** 만들기를 시작하는 선택지. 값은 서버가 정하므로 이름으로 찾는다. */
const CREATE_OPTION_LABEL = '새 캐릭터 생성'

export interface EntryScreenProps {
  status: ConnectionStatus
  session: WsClientSnapshot['session']
  onSelectCharacter: (characterId: string) => void
  onDeleteCharacter: (characterId: string, confirm: string) => void
  onReplyPrompt: (promptId: string, value: string) => void
}

export function EntryScreen({
  status,
  session,
  onSelectCharacter,
  onDeleteCharacter,
  onReplyPrompt,
}: EntryScreenProps) {
  const { phase, characterList, activePrompt, awaitingReply } = session
  // 클로저가 렌더 시점의 promptId를 캡처한다. 값은 가공하지 않는다.
  const reply = (value: string) => {
    if (activePrompt !== null) onReplyPrompt(activePrompt.promptId, value)
  }

  if (phase === 'selecting') {
    const create = activePrompt?.options?.find(({ label }) => label === CREATE_OPTION_LABEL)
    return (
      <CharacterSelect
        characters={characterList}
        // 끊긴 뒤에도 새 소켓이 hello를 받을 때까지 이 화면이 남는다. 고를 수 있는 연결은 협상을 시작한 것뿐이다.
        connected={status === 'negotiating'}
        awaiting={awaitingReply}
        onEnter={onSelectCharacter}
        onDelete={onDeleteCharacter}
        onCreate={create === undefined ? null : () => reply(create.value)}
      />
    )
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
