import {
  FAMILY_DISSOLVED_BOSS,
  FAMILY_ID_MAX,
  FAMILY_ID_MIN,
  FAMILY_NAME_MAX_BYTES,
  FAMILY_SUBSIDY_UNITS_MAX,
  familyNameSchema,
} from 'shared'

/**
 * `ops:family`의 사용법과 인자 검증. DB 없이 알 수 있는 것만 보므로 연결하기 전에 부른다
 * (ops-check-before-connect 스펙 §3.2).
 */
export const CONFIRM_FLAG = '--yes'

export const USAGE = [
  '사용법: ops:family <하위 명령> [인자]',
  '  list                                          패거리 표를 본다(번호·이름·두목·보조금·해체·인원·신청)',
  '  show <번호>                                   한 패거리와 명부·신청자를 본다',
  '  create <번호> <이름> <두목> <보조금> [--yes]   패거리를 만든다. 보조금은 만 냥 단위(원본 표와 같다)',
  '  boss <번호> <두목> [--yes]                     두목을 바꾼다. 옛 두목은 패거리원으로 남는다',
  '  subsidy <번호> <보조금> [--yes]                가입보조금을 바꾼다',
  '  dissolve <번호> [--yes]                        해체한다. 소속·신청 행을 모두 지운다',
  '--yes가 없으면 미리 보기만 한다(종료 코드 1).',
] as const

/** 입력이나 현재 상태 때문에 명령을 거부한다. `familyCli.ts`가 줄을 stderr에 찍고 1로 끝낸다. */
export class Rejection extends Error {
  constructor(readonly lines: readonly string[]) {
    super(lines.join('\n'))
  }
}

export function reject(...lines: readonly string[]): never {
  throw new Rejection(lines)
}

function parseInteger(raw: string, subject: string, min: number, max: number): number {
  const value = /^\d+$/.test(raw) ? Number(raw) : NaN
  if (value >= min && value <= max) return value
  return reject(`${subject} ${String(min)}~${String(max)} 정수여야 합니다`)
}

export const parseFamilyId = (raw: string): number =>
  parseInteger(raw, '번호는', FAMILY_ID_MIN, FAMILY_ID_MAX)

export const parseSubsidy = (raw: string): number =>
  parseInteger(raw, '보조금은', 0, FAMILY_SUBSIDY_UNITS_MAX)

export function parseFamilyName(raw: string): string {
  if (familyNameSchema.safeParse(raw).success) return raw
  return reject(
    `이름은 공백·금지 문자가 없는 ${String(FAMILY_NAME_MAX_BYTES)}바이트 이하여야 하고 ${FAMILY_DISSOLVED_BOSS}는 쓸 수 없습니다`,
  )
}
