// 자주 쓰는 명령의 브라우저 저장(favorite-command-buttons 스펙 §3.2).
// 저장은 편의 기능이라 읽기와 쓰기의 실패를 모두 조용히 삼킨다.
import { FAVORITES_MAX, favoriteText } from '../commandLine/favoriteCommands'

const storageKey = (characterId: string): string => `muhan:favoriteCommands:${characterId}:v1`

interface StoredFavoriteCommands {
  readonly commands: readonly unknown[]
}

function isStoredFavoriteCommands(value: unknown): value is StoredFavoriteCommands {
  return (
    typeof value === 'object' &&
    value !== null &&
    'commands' in value &&
    Array.isArray(value.commands)
  )
}

/** 저장된 목록을 읽는다. 맞지 않는 항목은 그것만 버리고, 남은 것에서 앞의 것만 쓴다. */
export function loadFavoriteCommands(
  storage: Pick<Storage, 'getItem'>,
  characterId: string,
): readonly string[] {
  try {
    const raw = storage.getItem(storageKey(characterId))
    const parsed: unknown = raw === null ? null : JSON.parse(raw)
    if (!isStoredFavoriteCommands(parsed)) return []
    const texts = parsed.commands
      .map((item) => (typeof item === 'string' ? favoriteText(item) : null))
      .filter((text) => text !== null)
    return [...new Set(texts)].slice(0, FAVORITES_MAX)
  } catch {
    // 저장소 접근 거부나 깨진 JSON
    return []
  }
}

/** 목록을 저장한다. 실패해도 화면의 목록은 호출자의 메모리에 남는다. */
export function saveFavoriteCommands(
  storage: Pick<Storage, 'setItem'>,
  characterId: string,
  commands: readonly string[],
): void {
  try {
    storage.setItem(storageKey(characterId), JSON.stringify({ commands }))
  } catch {
    // 용량 초과나 보안 정책
  }
}
