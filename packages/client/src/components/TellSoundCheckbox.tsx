// 안 보는 사이에 이야기가 오면 소리를 낼지 고르는 체크박스(tell-sound 스펙 §3.3). props 주입만으로 동작하는 순수
// 컴포넌트다 — 켰는지의 상태와 저장, 소리는 useTellSound가 맡는다.
// - 연결 상태와 무관한 로컬 설정이라 미연결이어도 조작을 막지 않는다.
import styles from './forms.module.css'

interface TellSoundCheckboxProps {
  readonly on: boolean
  /** 누른 조작을 다루는 핸들러 안에서 바로 부른다. 브라우저가 그때만 소리를 풀어 준다. */
  readonly onChoose: (on: boolean) => void
}

export function TellSoundCheckbox({ on, onChoose }: TellSoundCheckboxProps) {
  return (
    <label className={styles.toggle}>
      <input
        type="checkbox"
        checked={on}
        onChange={(event) => onChoose(event.currentTarget.checked)}
      />
      이야기가 오면 소리 내기
    </label>
  )
}
