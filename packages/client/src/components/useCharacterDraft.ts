// 만들기 화면을 열었는지와 만들던 내용. 재연결하면 다시 만들어지는 화면이 아니라 App이 갖는다.
import { useState } from 'react'
import { MAX_CHARACTERS_PER_ACCOUNT } from 'shared/protocol'

import {
  isInGame,
  type CreateCharacterRequest,
  type NameRejection,
  type SessionState,
  type WsClientSnapshot,
} from '../transport/wsClient'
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

/** 마지막으로 보낸 만들기의 이름과 그때의 목록. */
interface SentCreation {
  readonly name: string
  readonly before: SessionState['characterList']
}

/** 보낼 때 없던 그 이름의 캐릭터가 목록에 생겼는지. */
function wasCreated({ name, before }: SentCreation, now: SessionState['characterList']): boolean {
  return now.some(
    (character) =>
      character.name === name &&
      !before.some(({ characterId }) => characterId === character.characterId),
  )
}

/** 고르거나 만들 수 있는 연결인지. 끊긴 뒤에도 새 소켓이 hello를 받을 때까지 phase가 남아 status도 본다. */
export function canChooseCharacter({
  status,
  session,
}: Pick<WsClientSnapshot, 'status' | 'session'>): boolean {
  return status === 'negotiating' && session.phase === 'selecting'
}

/** send는 보냈는지를 돌려준다. */
export function useCharacterDraft(
  snapshot: Pick<WsClientSnapshot, 'status' | 'session'>,
  send: (request: CreateCharacterRequest) => boolean,
): CharacterCreation {
  const { phase, characterList, nameRejection, awaitingReply } = snapshot.session
  const [creating, setCreating] = useState(false)
  const [draft, setDraft] = useState(INITIAL_DRAFT)
  const [renamed, setRenamed] = useState(false)
  const [sent, setSent] = useState<SentCreation | null>(null)

  // 들어갔거나, 들어가지는 못했어도 만들어졌으면 만들던 내용을 버린다.
  const created = sent !== null && wasCreated(sent, characterList)
  if (created || (isInGame(phase) && (creating || sent !== null || draft !== INITIAL_DRAFT))) {
    setCreating(false)
    setDraft(INITIAL_DRAFT)
    setSent(null)
  } else if (sent !== null && renamed && canChooseCharacter(snapshot) && !awaitingReply) {
    // 만들어지지 않았고 이름도 고쳤다. 답을 받기 전에 끊겼으면 아직 모르므로, 다시 연결해 목록을 볼 때까지 남긴다.
    setSent(null)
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
      if (request === null || !send(request)) return
      setRenamed(false)
      setSent({ name: request.name, before: characterList })
    },
  }
}
