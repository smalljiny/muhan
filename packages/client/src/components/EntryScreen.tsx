// 게임 화면에 들어가기 전 단계 — 연결 중, 캐릭터 선택, 캐릭터 만들기. 가운데 한 단에 놓는다.
import type { WsClientSnapshot } from '../transport/wsClient'
import { CharacterList } from './CharacterList'
import styles from './EntryScreen.module.css'
import { SessionPrompt } from './SessionPrompt'

export interface EntryScreenProps {
  session: WsClientSnapshot['session']
  onSelectCharacter: (characterId: string) => void
  onReplyPrompt: (promptId: string, value: string) => void
}

export function EntryScreen({ session, onSelectCharacter, onReplyPrompt }: EntryScreenProps) {
  const { phase, characterList, activePrompt } = session
  const prompting = phase === 'selecting' || phase === 'creating'

  // 클로저가 렌더 시점의 promptId를 캡처한다. 값은 가공하지 않는다.
  function renderPrompt() {
    if (activePrompt === null) return null
    const reply = (value: string) => onReplyPrompt(activePrompt.promptId, value)
    return <SessionPrompt prompt={activePrompt} onSelectOption={reply} onSubmitText={reply} />
  }

  return (
    <main className={styles.scroll}>
      <div className={styles.content}>
        {phase === 'selecting' && (
          <CharacterList characters={characterList} onSelect={onSelectCharacter} />
        )}
        {prompting ? renderPrompt() : <p>연결 중…</p>}
      </div>
    </main>
  )
}
