/**
 * property 테스트가 fast-check에 넘길 seed를 정한다(docs/specs/property-testing.md "CI 비-vacuity 카운터").
 *
 * 로컬 재현용 `FC_SEED`가 정수 문자열(`/^-?\d+$/`, 안전 정수)이면 그 값을 쓰고,
 * 정수 문자열이 아니면(미설정·빈 문자열 포함) 32비트 부호 있는 정수 범위의 무작위 seed를 만든다.
 */
export function resolvePropertySeed(
  raw: string | undefined = process.env.FC_SEED,
  random: () => number = Math.random,
): number {
  if (raw !== undefined && /^-?\d+$/.test(raw)) {
    const parsed = Number(raw)
    if (Number.isSafeInteger(parsed)) return parsed
  }
  return Math.floor(random() * 2 ** 32) - 2 ** 31
}
