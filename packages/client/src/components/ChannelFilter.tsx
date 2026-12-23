// 로그에 보일 채팅 채널을 고르는 체크박스 묶음(chat-channel-stream-filter 스펙 §3.6). props 주입만으로
// 동작하는 순수 컴포넌트다 — 끈 채널의 상태와 저장은 useChannelFilter가 맡는다.
// - 체크 = 보임이다. 순서와 라벨은 CHAT_STREAM_CHANNELS를 따른다.
// - 여러 채널을 함께 켜는 다중 선택이라 네이티브 체크박스를 쓴다. 이름·키보드(Tab·Space)를 그대로 얻는다(D9).
// - 연결 상태와 무관한 로컬 표시 설정이라 미연결이어도 조작을 막지 않는다.
import styles from './forms.module.css'
import { CHAT_STREAM_CHANNELS } from './streamChannel'
import type { ChatStreamChannel } from './streamChannel'

export interface ChannelFilterProps {
  /** 끈(숨긴) 채널. */
  readonly hidden: ReadonlySet<ChatStreamChannel>
  /** 채널 하나의 표시를 뒤집는 콜백. */
  readonly onToggle: (id: ChatStreamChannel) => void
}

// 렌더마다 새 객체를 만들지 않게 모듈 상수로 둔다.
const CHECKBOXES_STYLE = { display: 'flex', flexWrap: 'wrap', gap: '0.75em' } as const

export function ChannelFilter({ hidden, onToggle }: ChannelFilterProps) {
  return (
    <fieldset>
      <legend className={styles.legend}>채널 표시</legend>
      {/* legend는 fieldset의 특별한 자식이라 fieldset에 flex를 주면 배치가 브라우저마다 다를 수 있다. */}
      <div className={styles.channels} style={CHECKBOXES_STYLE}>
        {CHAT_STREAM_CHANNELS.map(({ id, label }) => (
          <label key={id}>
            <input type="checkbox" checked={!hidden.has(id)} onChange={() => onToggle(id)} />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
