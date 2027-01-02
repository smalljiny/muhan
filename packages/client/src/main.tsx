// shared의 스키마가 만들어지기 전에 불려야 하므로 react보다도 앞에 둔다.
import './zodConfig'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

// 구성 요소의 스타일이 기본 스타일을 덮어쓰도록 SessionGate보다 먼저 불러온다.
import './styles/tokens.css'
import './styles/base.css'
import { SessionGate } from './session/SessionGate'

// 앱 엔트리 — #app에 React 루트를 마운트한다.
const container = document.querySelector<HTMLDivElement>('#app')
if (container) {
  createRoot(container).render(
    <StrictMode>
      <SessionGate />
    </StrictMode>,
  )
}
