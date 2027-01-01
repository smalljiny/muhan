// 누르면 보내지 않고 다음 선택으로 넘어가는 버튼의 끝에 붙이는 표시. 접근 이름에는 들지 않는다.
// 처음 들어온 사람의 안내가 그 버튼을 글로 보일 때도 쓴다.
import styles from './SuggestionBar.module.css'

export function NextMark() {
  return (
    <span aria-hidden="true" className={styles.next}>
      ›
    </span>
  )
}
