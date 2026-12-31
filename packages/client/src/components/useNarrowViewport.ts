// 한 단 배치로 바뀌는 폭인지, 그 폭을 손가락으로 쓰는지 알린다. 좁은 화면에만 있는 버튼은 숨기지 않고 아예 그리지 않아,
// 같은 이름의 버튼이 접근성 트리에 두 벌 생기지 않게 한다. 폭은 각 CSS 파일의 미디어 쿼리와 같다.
import { useSyncExternalStore } from 'react'

const NARROW_QUERY = '(max-width: 1080px)'

const canMatch = () => typeof window.matchMedia === 'function'

/** 미디어 쿼리 하나의 구독과 지금 값. matchMedia가 없으면 거짓이다. */
function mediaStore(queryText: string) {
  return {
    subscribe: (listener: () => void): (() => void) => {
      if (!canMatch()) return () => {}
      const query = window.matchMedia(queryText)
      query.addEventListener('change', listener)
      return () => query.removeEventListener('change', listener)
    },
    getSnapshot: () => canMatch() && window.matchMedia(queryText).matches,
  }
}

const NARROW = mediaStore(NARROW_QUERY)
const TOUCH = mediaStore(`${NARROW_QUERY} and (pointer: coarse)`)

/** matchMedia가 없으면 넓은 화면으로 본다. */
export function useNarrowViewport(): boolean {
  return useSyncExternalStore(NARROW.subscribe, NARROW.getSnapshot)
}

/** 입력줄을 감추고 `입력`으로 여는 배치인지. 폭만 좁힌 PC 창에는 화면 키보드가 없어 거짓이다. */
export function useTouchLayout(): boolean {
  return useSyncExternalStore(TOUCH.subscribe, TOUCH.getSnapshot)
}
