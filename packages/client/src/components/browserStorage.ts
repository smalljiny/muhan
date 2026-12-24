// 화면 설정을 이 브라우저에 기억하는 훅들이 함께 쓰는 저장소.

export type BrowserStorage = Pick<Storage, 'getItem' | 'setItem'>

/**
 * 보안 정책으로 막힌 브라우저는 localStorage 속성 접근부터 던지고, 저장소가 없는 환경은 undefined를 준다.
 * 둘 다 저장 없이 동작한다.
 */
export function browserStorage(): BrowserStorage | null {
  try {
    // lib.dom은 늘 Storage라고 선언하므로 없을 수 있는 값으로 받는다.
    const host: { readonly localStorage?: BrowserStorage } = window
    return host.localStorage ?? null
  } catch {
    return null
  }
}
