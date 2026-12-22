// 원본 printf `%-Ns` 이름 칸 채우기 — 원본은 EUC-KR 바이트로 폭을 세므로 ASCII 밖 글자를 2칸으로 센다.
// 방 상점 품목(describeShopEvent)·몬스터 상점 선택 목록(describeMerchantEvent)이 함께 쓴다.

/** 원문 EUC-KR 바이트 폭 — ASCII는 1칸, 그 밖(한글 등)은 2칸으로 센다. */
export function legacyWidth(text: string): number {
  let width = 0
  for (const char of text) width += char.charCodeAt(0) < 0x80 ? 1 : 2
  return width
}

/** 원문 `%-Ns`처럼 오른쪽을 공백으로 채운다. 넘치면 자르지 않는다. */
export function padLegacy(text: string, width: number): string {
  return text + ' '.repeat(Math.max(0, width - legacyWidth(text)))
}

/**
 * 원문 `%-N.Ns`의 `.N`처럼 폭 N 바이트까지만 남긴다. 폭을 넘기는 글자는 반쪽으로 자르지 않고 통째로 버린다
 * (info-who-list 계획 P6) — 모자란 폭은 뒤이은 padLegacy가 공백으로 채운다.
 */
export function truncLegacy(text: string, width: number): string {
  let result = ''
  let used = 0
  for (const char of text) {
    const charWidth = legacyWidth(char)
    if (used + charWidth > width) break
    result += char
    used += charWidth
  }
  return result
}

/** 원문 `%Ns`처럼 왼쪽을 공백으로 채워 오른쪽에 맞춘다. 넘치면 자르지 않는다. */
export function padLegacyStart(text: string, width: number): string {
  return ' '.repeat(Math.max(0, width - legacyWidth(text))) + text
}
