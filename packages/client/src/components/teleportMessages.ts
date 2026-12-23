// 축지법 저항 문구(recall-and-uncurse-spells 스펙 §3.6). 이름 뒤 조사는 받침에 맞춰 `이/가`·`을/를`에서 고른다.
import { withJosa } from 'shared/naming'

/** 저항, 시전자(magic4.c:341). `target`은 대상 이름이다. */
export function teleportResistedCastText(target: string): string {
  return `${withJosa(target, '을/를')} 공간이동 시키기엔 당신의 주문이 너무 약합니다.`
}

/** 저항, 대상(magic4.c:342). `subject`는 조사까지 붙은 시전자 주어다. */
export function teleportResistedReceivedText(subject: string): string {
  return `${subject} 공간이동술을 사용하여 당신을 이동 시키려 합니다.`
}
