// 글자 크기의 종류와 브라우저 저장(web-client-text-size 스펙 §3.2). 저장은 편의 기능이라 읽기·쓰기 실패를 모두
// 조용히 삼킨다. 읽지 못했거나 모르는 값은 보통이다.

const STORAGE_KEY = 'muhan:textSize:v1'

/** 고를 수 있는 크기. 화면에 놓는 순서다. 크기마다의 px 값은 styles/tokens.css에 있다. */
export const TEXT_SIZES = [
  { id: 'normal', label: '보통' },
  { id: 'large', label: '크게' },
  { id: 'larger', label: '더 크게' },
] as const

export type TextSize = (typeof TEXT_SIZES)[number]['id']

export function loadTextSize(storage: Pick<Storage, 'getItem'>): TextSize {
  try {
    const raw = storage.getItem(STORAGE_KEY)
    return TEXT_SIZES.find(({ id }) => id === raw)?.id ?? 'normal'
  } catch {
    // 저장소 접근 거부 — 기본값으로 시작한다.
    return 'normal'
  }
}

/** 고른 크기를 저장한다. 실패해도 화면 상태는 호출자의 메모리에 남는다. */
export function saveTextSize(storage: Pick<Storage, 'setItem'>, size: TextSize): void {
  try {
    storage.setItem(STORAGE_KEY, size)
  } catch {
    // 용량 초과나 보안 정책 — 새로 고칠 때까지만 메모리 상태로 동작한다.
  }
}
