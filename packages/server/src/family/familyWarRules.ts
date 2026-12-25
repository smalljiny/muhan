import { FAMILY_DISSOLVED_BOSS, stripForbiddenNameChars } from 'shared'
import type { Family } from '../repo/familyRepository.js'
import { foldAscii } from '../util/foldAscii.js'
import { familyEntry } from './familyRules.js'
import type { WarStatus } from './familyWar.js'

/**
 * 선전포고의 순수 판정(family-war 스펙 §3.2, 원본 `call_war` special1.c:178-256). 표시 W 번호는 스펙의 표다.
 * 거부 `kind`는 shared 패거리 문구 표의 키와 같다. 표 읽기, 두목의 접속 확인, 상태 변경, 공지는 핸들러가 한다.
 */

const looseName = (name: string): string => foldAscii(stripForbiddenNameChars(name))

/**
 * 이름으로 상대 패거리를 찾는다. 저장된 이름이 정확히 같은 패거리가 먼저이고, 없으면 금지 문자를 지우고 ASCII
 * 대소문자를 무시해 같은 첫 패거리다. `families`는 번호 순서다. 지운 이름이 비면 느슨하게 찾지 않는다.
 */
export function findWarTarget(families: readonly Family[], name: string): Family | null {
  const exact = families.find((family) => family.name === name)
  if (exact !== undefined) return exact
  const wanted = looseName(name)
  if (wanted === '') return null
  return families.find((family) => looseName(family.name) === wanted) ?? null
}

export interface WarInput {
  /** 행위자가 두목인 패거리. 두목이 아니면 null. */
  readonly own: Family | null
  /** 이름 인자가 있었는가. */
  readonly hasTarget: boolean
  /** 이름으로 찾은 패거리. 없으면 null. */
  readonly target: Family | null
  /** `target`의 두목이 접속 중인가. 가시성은 보지 않는다. */
  readonly bossOnline: boolean
  readonly status: WarStatus
}

export type WarDecision =
  | {
      readonly kind:
        | 'warNotBoss'
        | 'warNoTarget'
        | 'warNoSuchFamily'
        | 'warSelf'
        | 'warOngoing'
        | 'warOtherApplied'
        | 'warOthersPreparing'
    }
  /** `bossName`은 보내는 이름이다. */
  | { readonly kind: 'warBossOffline'; readonly bossName: string }
  | { readonly kind: 'declare'; readonly family: Family; readonly target: Family }
  | { readonly kind: 'cancel'; readonly family: Family }
  | { readonly kind: 'accept'; readonly family: Family; readonly challenger: Family }

/** 선전포고 판정(W1~W11). 위에서부터 처음 맞는 조건의 결과다. */
export function judgeWar({ own, hasTarget, target, bossOnline, status }: WarInput): WarDecision {
  if (own === null) return { kind: 'warNotBoss' }
  if (!hasTarget) return { kind: 'warNoTarget' }
  if (target === null) return { kind: 'warNoSuchFamily' }
  // 원본은 해체한 패거리의 두목 이름을 `*해체*`로 바꿔 두어 그 이름의 접속자가 없다.
  if (target.dissolved || !bossOnline) {
    return { kind: 'warBossOffline', bossName: familyEntry(target).boss ?? FAMILY_DISSOLVED_BOSS }
  }
  if (target.id === own.id) return { kind: 'warSelf' }
  if (status.kind === 'war') return { kind: 'warOngoing' }
  if (status.kind === 'none') return { kind: 'declare', family: own, target }
  if (status.challenger.id === own.id) return { kind: 'cancel', family: own }
  if (status.target.id !== own.id) return { kind: 'warOthersPreparing' }
  if (status.challenger.id !== target.id) return { kind: 'warOtherApplied' }
  return { kind: 'accept', family: own, challenger: target }
}
