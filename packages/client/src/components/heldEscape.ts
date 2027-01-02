// Esc를 누르고 있으면 keydown이 거듭 난다. 첫 번째로 맨 위의 것을 닫은 뒤, 나머지가 그 아래의 것까지 닫거나 지우지 않게 막는다.

/** 지금 누른 Esc를 뗄 때까지 거듭 난 Esc를 캡처 단계에서 막는다. 떼거나, 새로 누르거나, 창이 초점을 잃으면 그만둔다. */
export function swallowHeldEscape(): void {
  const listening = new AbortController()
  const options = { capture: true, signal: listening.signal }
  const swallow = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    if (!event.repeat) return listening.abort()
    event.stopPropagation()
    event.preventDefault()
  }
  const release = (event: KeyboardEvent) => {
    if (event.key === 'Escape') listening.abort()
  }
  document.addEventListener('keydown', swallow, options)
  document.addEventListener('keyup', release, options)
  // 다른 창에서 떼면 keyup이 오지 않는다.
  window.addEventListener('blur', () => listening.abort(), { signal: listening.signal })
}
