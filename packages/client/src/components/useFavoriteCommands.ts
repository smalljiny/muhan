// 캐릭터마다 둔 자주 쓰는 명령을 저장소에서 복원하고, 넣고 뺄 때마다 저장한다
// (favorite-command-buttons 스펙 §3.2).
import { useCallback, useMemo, useRef, useState } from 'react'

import { FAVORITES_MAX, favoriteText } from '../commandLine/favoriteCommands'
import { browserStorage, type BrowserStorage } from './browserStorage'
import { loadFavoriteCommands, saveFavoriteCommands } from './favoriteCommandsStorage'

export interface FavoriteCommandsState {
  /** 넣은 차례. */
  readonly commands: readonly string[]
  readonly add: (text: string) => void
  readonly remove: (text: string) => void
}

/** 캐릭터를 모르면(null) 빈 목록이고 넣을 수 없다. 저장소는 마운트할 때 한 번 정한다. */
export function useFavoriteCommands(
  characterId: string | null,
  injected?: BrowserStorage,
): FavoriteCommandsState {
  const [storage] = useState(() => injected ?? browserStorage())
  // 이번 접속에서 바꾼 목록. 캐릭터 id로 나눠 들어 캐릭터가 바뀌어도 섞이지 않는다.
  const [edited, setEdited] = useState<ReadonlyMap<string, readonly string[]>>(() => new Map())
  // add와 remove 안에서만 읽고 써서, 한 번에 이어 불러도 앞의 것을 잃지 않는다.
  const latest = useRef(edited)
  const loaded = useMemo(
    () =>
      storage === null || characterId === null ? [] : loadFavoriteCommands(storage, characterId),
    [storage, characterId],
  )

  const update = useCallback(
    (change: (commands: readonly string[]) => readonly string[]) => {
      if (characterId === null) return
      const before = latest.current.get(characterId) ?? loaded
      const after = change(before)
      if (after === before) return
      latest.current = new Map(latest.current).set(characterId, after)
      setEdited(latest.current)
      if (storage !== null) saveFavoriteCommands(storage, characterId, after)
    },
    [storage, characterId, loaded],
  )

  const add = useCallback(
    (value: string) => {
      const text = favoriteText(value)
      if (text === null) return
      update((commands) =>
        commands.length >= FAVORITES_MAX || commands.includes(text)
          ? commands
          : [...commands, text],
      )
    },
    [update],
  )

  const remove = useCallback(
    (text: string) => {
      update((commands) =>
        commands.includes(text) ? commands.filter((command) => command !== text) : commands,
      )
    },
    [update],
  )

  const commands = (characterId === null ? undefined : edited.get(characterId)) ?? loaded
  return { commands, add, remove }
}
