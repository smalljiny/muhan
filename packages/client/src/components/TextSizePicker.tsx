// 화면의 글자 크기를 고르는 라디오 묶음(web-client-text-size 스펙 §3.2). props 주입만으로 동작하는 순수 컴포넌트다 —
// 고른 크기의 상태와 저장은 useTextSize가 맡는다.
// - 네이티브 라디오라 이름과 키보드(Tab·방향키)를 그대로 얻는다.
// - 연결 상태와 무관한 로컬 표시 설정이라 미연결이어도 조작을 막지 않는다.
import styles from './forms.module.css'
import { TEXT_SIZES, type TextSize } from './textSizeStorage'

interface TextSizePickerProps {
  readonly size: TextSize
  readonly onChoose: (size: TextSize) => void
}

export function TextSizePicker({ size, onChoose }: TextSizePickerProps) {
  return (
    <fieldset>
      <legend className={styles.legend}>글자 크기</legend>
      {/* legend는 fieldset의 특별한 자식이라 fieldset에 flex를 주면 배치가 브라우저마다 다를 수 있다. */}
      <div className={styles.sizes}>
        {TEXT_SIZES.map(({ id, label }) => (
          <label key={id}>
            <input
              type="radio"
              name="text-size"
              checked={id === size}
              onChange={() => onChoose(id)}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
