// 한 단 배치로 바뀌는 폭인지 알린다. 좁은 화면에만 있는 버튼은 숨기지 않고 아예 그리지 않아, 같은 이름의 버튼이
// 접근성 트리에 두 벌 생기지 않게 한다. 폭은 각 CSS 파일의 미디어 쿼리와 같다.
import { useSyncExternalStore } from 'react'

const NARROW_QUERY = '(max-width: 1080px)'

const canMatch = () => typeof window.matchMedia === 'function'

function subscribe(listener: () => void): () => void {
  if (!canMatch()) return () => {}
  const query = window.matchMedia(NARROW_QUERY)
  query.addEventListener('change', listener)
  return () => query.removeEventListener('change', listener)
}

const getSnapshot = () => canMatch() && window.matchMedia(NARROW_QUERY).matches

/** matchMedia가 없으면 넓은 화면으로 본다. */
export function useNarrowViewport(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot)
}
