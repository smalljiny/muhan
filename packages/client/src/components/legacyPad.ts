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
