// 보인 안내의 종류의 브라우저 저장(docs/specs/transport-shell.md 「처음 생긴 일의 안내」).
// - 모르는 종류는 버리고, 깨진 값은 아무것도 보이지 않은 것으로 본다.
// - 저장은 편의 기능이라 읽기·쓰기 실패를 모두 조용히 삼킨다.
// - playwright.config.ts가 Node에서 읽으므로 다른 모듈에서는 타입만 import한다.
import type { TipKind } from '../transport/wsClient'
import type { BrowserStorage } from './browserStorage'

const STORAGE_KEY = 'muhan:firstTimeTips:seen:v1'

/** 아는 종류. TipKind가 늘면 빠진 키가 컴파일 오류로 드러난다. */
const KNOWN_KINDS: Readonly<Record<TipKind, true>> = {
  fight: true,
  tell: true,
  mail: true,
  item: true,
  train: true,
}

/** 안내를 모두 본 상태의 항목. 다른 테스트의 로그에 줄을 더하지 않게 테스트의 준비가 쓴다. */
export const FIRST_TIME_TIPS_SEEN = {
  name: STORAGE_KEY,
  value: JSON.stringify(Object.keys(KNOWN_KINDS)),
} as const

const isTipKind = (value: unknown): value is TipKind =>
  typeof value === 'string' && Object.hasOwn(KNOWN_KINDS, value)

export function loadSeenTips(storage: Pick<BrowserStorage, 'getItem'>): readonly TipKind[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter(isTipKind) : []
  } catch {
    // 저장소 접근 거부나 깨진 값 — 보인 것이 없는 것으로 시작한다.
    return []
  }
}

/** 보인 종류를 더한다. 그 사이 다른 창이 적은 종류를 지우지 않게 저장소의 지금 값과 합친다. */
export function saveSeenTips(storage: BrowserStorage, kinds: readonly TipKind[]): void {
  const merged = new Set([...loadSeenTips(storage), ...kinds])
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify([...merged]))
  } catch {
    // 용량 초과나 보안 정책 — 새로 고칠 때까지만 기억한다.
  }
}
