// 처음 들어온 사람의 안내를 닫았는지의 브라우저 저장(docs/specs/transport-shell.md 「처음 들어온 사람의 안내」).
// - 닫았다는 것만 저장한다. 모르는 값은 닫지 않은 것으로 본다.
// - 저장은 편의 기능이라 읽기·쓰기 실패를 모두 조용히 삼킨다.
import type { BrowserStorage } from './browserStorage'

/** 닫았을 때 저장하는 항목. 브라우저 테스트의 설정도 쓴다. */
export const FIRST_STEPS_DISMISSED = {
  name: 'muhan:firstSteps:dismissed:v1',
  value: 'true',
} as const

export function loadFirstStepsDismissed(storage: Pick<BrowserStorage, 'getItem'>): boolean {
  try {
    return storage.getItem(FIRST_STEPS_DISMISSED.name) === FIRST_STEPS_DISMISSED.value
  } catch {
    // 저장소 접근 거부 — 닫지 않은 것으로 시작한다.
    return false
  }
}

/** 닫았다고 저장한다. 실패해도 화면 상태는 호출자의 메모리에 남는다. */
export function saveFirstStepsDismissed(storage: Pick<BrowserStorage, 'setItem'>): void {
  try {
    storage.setItem(FIRST_STEPS_DISMISSED.name, FIRST_STEPS_DISMISSED.value)
  } catch {
    // 용량 초과나 보안 정책 — 새로 고칠 때까지만 닫혀 있다.
  }
}
