// 전수·연마 결과 이벤트의 로그 한 행 문구를 만드는 순수 함수(teach-command T3.5, command-line-core-verbs T4.2).
// describeEvent.ts가 800줄 상한에 가까워 이 모듈로 뺐다(describeShopEvent·describeDoorEvent 선례).
// describeEvent는 위임만 한다. 원문 줄 번호는 legacy/muhan/src/magic1.c다. 거부(인자 부족·실명·대상 없음 등)는
// 이 이벤트가 아니라 로컬 거부나 error{rule_rejected, 원문}로 온다.
//
// 변환 규칙: 원문 `\n` 조각은 앞뒤 공백을 다듬어 공백 하나로 잇는다. `%M`은 이름, `%s`는 주문명으로 바꾼다.
// 이름 뒤 고정 조사 `이`는 이름의 받침에 맞춰 `이/가`에서 고른다. 그 밖의 낱말·띄어쓰기·마침표는 원문이다.
// - progress:taught(시전자, :241) `<spell> 주술을 <target>에게 시범을 보이며 주문 전수를 시킵니다. 오옷~~~ …`
// - progress:learned(대상, :238-239) `<teacher>이/가 <spell> 주술의 시범을 보이며 …` — 원문 `것이 그 \n그 사람에게`의
//   `그` 중복을 그대로 둔다. spells는 읽지 않는다(스펙 §5, 클라에 주문 목록 상태가 없다).
//   teacherName이 null(시전자가 투명)이면 주어를 `누군가가`로 쓴다(#229 D20 선례).
// - progress:teachObserved(관찰자, :244-245) `<teacher>이/가 <target>에게 <spell> 주술의 시범을 보이며 …`
// - progress:studied(연마 성공, :330) `당신은 <spell>의 내용을 알아내고 연마하기 시작합니다. …` 첫 문장만 그린다.
//   둘째 문장(:332)은 비법서 이름(%I)이 이벤트에 없어 그리지 않는다 — 실으려면 와이어 변경이 필요하다(D15).
//   spells·consumedObjectId는 읽지 않는다.
import { withJosa } from 'shared/naming'
import type { ServerEvent } from 'shared/protocol'

const TEACH_DEMO = '시범을 보이며 주문 전수를 시킵니다.'
const AURA_HEAD = '오옷~~~ 이 주문을 외우자 주위에 이상한 기운이 모이는 것이'
const AURA_TAIL = '그 사람에게 상당한 도움이 될 것 같습니다.'
const STUDY_TAIL =
  '연마를 해 나감에 따라 몸안에서 이상한 기운이 퍼져 나가는 것이 느껴집니다. ' +
  '이야야~~~~~얍 그 기운이 안정되면서 완전히 당신의 것이 되었습니다.'

/** 대상 통지의 주어 — null이면 시전자가 투명하다는 뜻이라 `누군가가`(받침 없는 고정 낱말이라 조사 확정). */
const teacherSubject = (name: string | null): string =>
  name === null ? '누군가가' : withJosa(name, '이/가')

/** 이벤트 한 행의 표시 문자열. undefined면 전수 이벤트가 아니다(호출자가 다른 규칙으로 그린다). */
export function describeTeachEvent(event: ServerEvent): string | undefined {
  switch (event.type) {
    case 'progress:taught':
      return `${event.spellName} 주술을 ${event.targetName}에게 ${TEACH_DEMO} ${AURA_HEAD} ${AURA_TAIL}`
    case 'progress:learned':
      return `${teacherSubject(event.teacherName)} ${event.spellName} 주술의 ${TEACH_DEMO} ${AURA_HEAD} 그 ${AURA_TAIL}`
    case 'progress:teachObserved':
      return `${withJosa(event.teacherName, '이/가')} ${event.targetName}에게 ${event.spellName} 주술의 ${TEACH_DEMO} ${AURA_HEAD} ${AURA_TAIL}`
    case 'progress:studied':
      return `당신은 ${event.spellName}의 내용을 알아내고 연마하기 시작합니다. ${STUDY_TAIL}`
    default:
      return undefined
  }
}
