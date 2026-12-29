// 로그 안의 버튼까지 Tab으로 갈 수 있는지 내려보내는 컨텍스트. 표의 줄은 메모하므로 props 대신 쓴다.
import { createContext, useContext } from 'react'

/** 거짓이면 이 안의 버튼을 Tab 순서에서 뺀다. 스크린 리더에는 그대로 남는다. */
export const TabbableContext = createContext(true)

/** 버튼에 걸 tabindex. tabbable이 참이어도 바깥에서 막았으면 -1이다. */
export function useTabIndex(tabbable = true): -1 | undefined {
  return useContext(TabbableContext) && tabbable ? undefined : -1
}
