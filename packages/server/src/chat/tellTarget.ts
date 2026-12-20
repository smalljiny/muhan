import { DM } from '../combat/constants.js'
import { foldAscii } from '../info/whoList.js'

/**
 * chat/tellTarget — 이야기(얘기·이야기) 대상 찾기. 원본 `sendman`(command4.c:409-420)을 옮긴다.
 *
 * - 접속자 표를 fd 순서로 돌며 이름 접두 일치면 후보를 갈아 끼우고(마지막 접두 일치가 남는다), 완전 일치면 즉시
 *   멈춘다. 포트는 fd 순서를 라이브 레지스트리 등록 순서(`liveRegistry.list()`)로 옮긴다(OQ1).
 * - class < DM 발신자에게서 DM 투명(PDMINV) 대상을 건너뛴다.
 * - 이름 비교는 누구·사용자검색 `find_who`와 같은 ASCII 대소문자 접기(`foldAscii`)를 쓴다. 원본은 첫 글자만
 *   대문자로 올리지만(`up`) 한글 이름에는 영향이 없고, 영문 이름은 대소문자를 무시하는 편이 같은 판정을 낸다.
 *
 * D16: 이 규칙(완전 일치 우선 + 마지막 접두 일치)은 대상 지목(`matchTarget`, 순수 접두)·주문명 규칙과 다른 세 번째
 * 규칙이라 통합하지 않는다(name-matching.md의 비통합 원칙). 연결 없는 항목(link-dead) 제외는 호출자가 후보를
 * 거를 때 한다(OQ2).
 */

/** 후보 하나의 판정 재료 — 표시 이름과 DM 투명 여부. */
export interface TellCandidateView {
  readonly name: string
  readonly dmInvisible: boolean
}

/** 이야기 대상을 찾는다. 빈 질의·일치 없음이면 undefined. 입력 배열은 바꾸지 않는다. */
export function findTellTarget<T>(
  entries: readonly T[],
  query: string,
  senderClass: number,
  view: (entry: T) => TellCandidateView,
): T | undefined {
  const wanted = foldAscii(query)
  if (wanted === '') return undefined
  let found: T | undefined
  for (const entry of entries) {
    const { name, dmInvisible } = view(entry)
    if (dmInvisible && senderClass < DM) continue
    const folded = foldAscii(name)
    if (folded === wanted) return entry
    if (folded.startsWith(wanted)) found = entry
  }
  return found
}
