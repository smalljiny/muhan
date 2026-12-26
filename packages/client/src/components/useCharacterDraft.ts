// 만들기 화면을 열었는지와 만들던 내용. 재연결하면 다시 만들어지는 화면이 아니라 App이 갖는다.
import { useState } from 'react'
import { MAX_CHARACTERS_PER_ACCOUNT } from 'shared/protocol'

import type { CreateCharacterRequest, NameRejection, SessionState } from '../transport/wsClient'
import { INITIAL_DRAFT, requestOf, type CharacterDraft } from './characterDraft'

export interface CharacterCreation {
  /** 만들기 화면을 열었는지. */
  readonly creating: boolean
  readonly draft: CharacterDraft
  /** 서버가 지금 이름을 거부한 까닭. 거부마다 새 값이고, 보낸 뒤에 이름을 고쳤으면 null이다. */
  readonly nameRejection: NameRejection | null
  readonly open: () => void
  readonly close: () => void
  readonly change: (changed: Partial<CharacterDraft>) => void
  readonly submit: () => void
}

/** send는 보냈는지를 돌려준다. */
export function useCharacterDraft(
  { phase, characterList, nameRejection }: SessionState,
  send: (request: CreateCharacterRequest) => boolean,
): CharacterCreation {
  const [creating, setCreating] = useState(false)
  const [draft, setDraft] = useState(INITIAL_DRAFT)
  const [renamed, setRenamed] = useState(false)

  const entered = phase === 'entered' || phase === 'resumed'
  if (entered && (creating || draft !== INITIAL_DRAFT)) {
    setCreating(false)
    setDraft(INITIAL_DRAFT)
  }
  // 목록이 낡아 자리가 있는 줄 알았다. 선택 화면에서 자리를 비워야 한다.
  if (creating && characterList.length >= MAX_CHARACTERS_PER_ACCOUNT) setCreating(false)

  return {
    creating,
    draft,
    nameRejection: renamed ? null : nameRejection,
    open: () => setCreating(true),
    close: () => setCreating(false),
    change: (changed) => {
      setDraft((current) => ({ ...current, ...changed }))
      if (changed.name !== undefined) setRenamed(true)
    },
    submit: () => {
      const request = requestOf(draft)
      if (request !== null && send(request)) setRenamed(false)
    },
  }
}
