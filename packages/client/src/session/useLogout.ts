// 로그아웃 요청의 상태 훅 — 한 번에 하나만 요청하고, 실패했는지를 다시 누르거나 닫을 때까지 기억한다.
import { useRef, useState } from 'react'

/** onLogout은 로그아웃했으면 참으로 끝난다. */
export function useLogout(onLogout?: () => Promise<boolean>) {
  const [failed, setFailed] = useState(false)
  const pending = useRef(false)

  const logOut = async () => {
    if (onLogout === undefined || pending.current) return
    pending.current = true
    // 다시 실패하면 문구가 새로 나타나 스크린 리더가 또 읽는다.
    setFailed(false)
    const done = await onLogout()
    pending.current = false
    setFailed(!done)
  }
  const dismiss = () => setFailed(false)

  return { failed, logOut, dismiss }
}
