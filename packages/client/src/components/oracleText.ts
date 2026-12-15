// 원본 print 문구 변환 공용 헬퍼 — buffMessages·itemUseMessages가 함께 쓴다.
//
// 원문 변환 규칙(구현 공통 규칙·D6 선례): print 인자에서 앞뒤 `\n`만 빼고, 안쪽 `\n` 조각은 앞뒤 공백을 다듬어
// 공백 하나로 잇는다.

/** 원문 `\n` 조각을 공백 하나로 잇는다(조각 앞뒤 공백은 표에 넣을 때 이미 다듬었다). */
export function oracle(...pieces: readonly string[]): string {
  return pieces.join(' ')
}
