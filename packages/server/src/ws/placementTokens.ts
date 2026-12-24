/**
 * 접속 표시 — 캐릭터마다 지금 진행 중인 접속의 토큰을 하나씩 든다. 기다리던 일이 풀렸을 때 그 사이 나갔다
 * 다시 들어왔는지를 가린다(`mailNoticeWiring.ts`, `familyEntryWiring.ts`).
 *
 * 토큰은 접속마다 새로 만들어 다시 쓰이지 않는다. 그래서 항목을 지운 뒤 새 접속이 와도 앞 접속의 토큰과 같아지지 않는다.
 */
export interface PlacementTokens {
  /** 새 토큰을 만들어 캐릭터의 항목에 적고 돌려준다. 앞 접속의 토큰이 있으면 덮는다. */
  readonly begin: (characterId: string) => symbol
  /** 캐릭터의 항목이 이 토큰인가. */
  readonly isCurrent: (characterId: string, token: symbol) => boolean
  /** 항목이 이 토큰일 때만 지운다. 새 접속이 덮었으면 그대로 둔다. */
  readonly finish: (characterId: string, token: symbol) => void
  /** 남은 항목의 수. */
  readonly size: () => number
}

export function createPlacementTokens(): PlacementTokens {
  const tokens = new Map<string, symbol>()
  const isCurrent = (characterId: string, token: symbol): boolean =>
    tokens.get(characterId) === token
  return {
    begin: (characterId) => {
      const token = Symbol()
      tokens.set(characterId, token)
      return token
    },
    isCurrent,
    finish: (characterId, token) => {
      if (isCurrent(characterId, token)) tokens.delete(characterId)
    },
    size: () => tokens.size,
  }
}
