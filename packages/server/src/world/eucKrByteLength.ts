/**
 * 공격 대상 질의의 EUC-KR 바이트 길이.
 *
 * 원본 근거: legacy/muhan/src/command5.c:79 의 `strlen(cmnd->str[1]) < 2`.
 * 원본은 EUC-KR 바이트열에 strlen 을 썼으므로 ASCII 한 글자는 1바이트로 거부되고
 * 한글 한 글자는 2바이트라 통과한다. 이 함수는 그 바이트 의미를 재현한다.
 *
 * 근접 공격과 공격 주문(magic1.c:1035, `ws/castGates.ts`) 대상 질의의 짧은 질의 판정에 쓴다.
 *
 * 코드 포인트 단위로 세며, 0x7F 이하는 1바이트, 그 밖은 KS X 1001 완성형 기준
 * 2바이트로 본다. EUC-KR로 표현할 수 없는 문자(서로게이트 쌍 등)도 코드 포인트
 * 하나를 2바이트로 센다.
 */
export function eucKrByteLength(query: string): number {
  let bytes = 0
  for (const ch of query) {
    bytes += (ch.codePointAt(0) ?? 0) <= 0x7f ? 1 : 2
  }
  return bytes
}
