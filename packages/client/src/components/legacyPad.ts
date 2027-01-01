// 원본 printf `%-Ns` 이름 칸 채우기 — 원본은 EUC-KR 바이트로 폭을 세므로 ASCII 밖 글자를 2칸으로 센다.
// 몬스터 상점 선택 목록(describeMerchantEvent)처럼 원작의 칸을 지키는 문구가 함께 쓴다.
// 폭 계산과 `.N` 자르기는 shared `legacyByteWidth`·`truncateLegacyBytes`가 맡는다.
import { legacyByteWidth, truncateLegacyBytes } from 'shared/protocol'

/** 원문 `%-Ns`처럼 오른쪽을 공백으로 채운다. 넘치면 자르지 않는다. */
export function padLegacy(text: string, width: number): string {
  return text + ' '.repeat(Math.max(0, width - legacyByteWidth(text)))
}

/** 원문 `%Ns`처럼 왼쪽을 공백으로 채워 오른쪽에 맞춘다. 넘치면 자르지 않는다. */
export function padLegacyStart(text: string, width: number): string {
  return ' '.repeat(Math.max(0, width - legacyByteWidth(text))) + text
}

/** 원문 `%-N.Ns`처럼 폭에 맞춘다. 넘치면 자른다. */
export function fixedWidth(text: string, width: number): string {
  return padLegacy(truncateLegacyBytes(text, width), width)
}
