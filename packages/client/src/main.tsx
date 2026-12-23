import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

// 구성 요소의 스타일이 기본 스타일을 덮어쓰도록 App보다 먼저 불러온다.
import './styles/tokens.css'
import './styles/base.css'
import { App } from './App'

// 앱 엔트리 — #app에 React 루트를 마운트한다.
const container = document.querySelector<HTMLDivElement>('#app')
if (container) {
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
