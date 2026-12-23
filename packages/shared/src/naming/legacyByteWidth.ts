/**
 * 원본 EUC-KR 바이트 폭(command-aliases D7) — 상한 판정과 화면 칸 맞춤의 단일 출처.
 *
 * 원본은 이름 14바이트(`alias.c:200`), "이름 본문" 70바이트(`alias.c:211-212`), 펼친 결과 255바이트
 * (`alias.c:295`)를 EUC-KR 바이트로 잰다. 코드 포인트마다 ASCII(< 0x80)는 1, 그 밖은 2로 세어
 * 한글 7자·ASCII 14자 같은 원본 체감 상한을 지킨다. 화면의 원본 printf 칸 맞춤(`%-Ns`·`%-N.Ns`)도
 * 같은 폭으로 센다.
 */

/** 코드 포인트마다 ASCII는 1, 그 밖(한글·이모지 등)은 2로 센 폭. */
export function legacyByteWidth(text: string): number {
  let width = 0
  for (const char of text) width += char.charCodeAt(0) < 0x80 ? 1 : 2
  return width
}

/** 폭 maxBytes까지만 남긴다. 폭을 넘기는 글자는 반쪽으로 자르지 않고 통째로 버린다. */
export function truncateLegacyBytes(text: string, maxBytes: number): string {
  let result = ''
  let used = 0
  for (const char of text) {
    const width = legacyByteWidth(char)
    if (used + width > maxBytes) break
    result += char
    used += width
  }
  return result
}
