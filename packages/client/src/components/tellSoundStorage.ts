// 이야기 소리를 켰는지의 브라우저 저장(tell-sound 스펙 §3.3). 저장은 편의 기능이라 읽기·쓰기 실패를 모두 조용히
// 삼킨다. 없거나, 읽지 못했거나, 모르는 값은 끔이다.

const STORAGE_KEY = 'muhan:tellSound:v1'

export function loadTellSound(storage: Pick<Storage, 'getItem'>): boolean {
  try {
    return storage.getItem(STORAGE_KEY) === 'on'
  } catch {
    // 저장소 접근 거부 — 기본값으로 시작한다.
    return false
  }
}

/** 켰는지를 저장한다. 실패해도 화면 상태는 호출자의 메모리에 남는다. */
export function saveTellSound(storage: Pick<Storage, 'setItem'>, on: boolean): void {
  try {
    storage.setItem(STORAGE_KEY, on ? 'on' : 'off')
  } catch {
    // 용량 초과나 보안 정책 — 새로 고칠 때까지만 메모리 상태로 동작한다.
  }
}
