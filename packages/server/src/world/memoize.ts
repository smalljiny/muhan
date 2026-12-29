/** 성공한 결과만 기억하는 키별 캐시 — 던지면 기억하지 않아 다음 호출이 다시 계산한다. */
export function memoize<V>(compute: (key: string) => V): (key: string) => V {
  // 값이 undefined일 수 있어(미해석 이름) 상자로 감싸 "없음"과 구분한다.
  const cache = new Map<string, { readonly value: V }>()
  return (key) => {
    const hit = cache.get(key)
    if (hit !== undefined) return hit.value
    const value = compute(key)
    cache.set(key, { value })
    return value
  }
}
