/**
 * marriage/marriageRules — 결혼·이혼·사랑말 순수 판정. 문구 없이 결과만 돌려준다.
 *
 * 원본 위치: 결혼 command11.c:1112-1228, 사랑말 :1235-1274, 이혼 :1279-1339.
 * 판정 순서는 원본 그대로다(marriage-commands 스펙 §1.1의 M·V·S 번호).
 *
 * - 거부 이유 이름은 문구 표 `MARRIAGE_TEXT`의 키와 같다.
 * - 나머지 결과 이름은 와이어 `marriage:result`의 kind와 같다. `lookup`과 `said`만 서버 안에서 쓴다.
 * - 원장과 캐릭터를 바꾸지 않는다. 적용은 호출자가 한다.
 */
import { MARRIAGE_AGE } from 'shared'
import { isFoundByWhois } from '../info/whoList.js'
import { hasFlag } from '../world/door.js'
import { RMARRI } from '../world/roomFlags.js'

interface Rejected<Reason extends string> {
  readonly kind: 'rejected'
  readonly reason: Reason
}

const reject = <Reason extends string>(reason: Reason): Rejected<Reason> => ({
  kind: 'rejected',
  reason,
})

/** 기혼(PMARRI) 여부 — 배우자 이름이 문자열이면 기혼이다. 키 부재와 null은 미혼이다. */
export function isMarried(character: {
  readonly spouseName?: string | null | undefined
}): character is { readonly spouseName: string } {
  return typeof character.spouseName === 'string'
}

/** 결혼 판정이 보는 한 사람. `male`은 `gender === MALE`(미설정은 여성), `flags`는 합성 P-flag다. */
export interface MarriagePerson {
  readonly id: string
  readonly age: number
  readonly male: boolean
  readonly married: boolean
  readonly flags: string
}

/**
 * 결혼 대상 — 빈 인자(`empty`, M5), 이름으로 찾지 못함(`missing`, M6), 찾음(`found`).
 * 찾은 대상의 가시성은 `judgeMarry`가 본다.
 */
export type MarryTarget =
  | { readonly kind: 'empty' }
  | { readonly kind: 'missing' }
  | {
      readonly kind: 'found'
      readonly person: MarriagePerson
      /** 대상이 청혼한 상대의 id. 청혼 대기가 없으면 undefined. */
      readonly proposalTo: string | undefined
    }

export interface MarryInput {
  readonly roomFlags: number[]
  readonly actor: MarriagePerson
  /** 행위자가 청혼한 상대의 id. 청혼 대기가 없으면 undefined. */
  readonly actorProposalTo: string | undefined
  readonly target: MarryTarget
}

export type MarryRejection =
  | 'notWeddingHall'
  | 'tooYoung'
  | 'alreadyMarried'
  | 'noTarget'
  | 'notFound'
  | 'bothMale'
  | 'bothFemale'
  | 'targetTooYoung'
  | 'targetMarried'
  | 'targetEngaged'

export type MarryVerdict =
  Rejected<MarryRejection> | { readonly kind: 'proposalCancelled' | 'proposed' | 'accepted' }

/** 결혼 — 청혼·성혼·청혼 취소를 가른다(command11.c:1129-1226, M1~M13). */
export function judgeMarry(input: MarryInput): MarryVerdict {
  const { roomFlags, actor, actorProposalTo, target } = input
  if (!hasFlag(roomFlags, RMARRI)) return reject('notWeddingHall') // M1 :1129
  if (actor.age < MARRIAGE_AGE) return reject('tooYoung') // M2 :1134
  if (actorProposalTo !== undefined) return { kind: 'proposalCancelled' } // M3 :1138
  if (actor.married) return reject('alreadyMarried') // M4 :1143
  if (target.kind === 'empty') return reject('noTarget') // M5 :1148
  // M6 :1153
  if (target.kind === 'missing' || !isFoundByWhois(actor.flags, target.person.flags)) {
    return reject('notFound')
  }
  const { person, proposalTo } = target
  // M7 :1160, M8 :1164 — 자기 자신도 여기서 걸린다.
  if (actor.male === person.male) return reject(actor.male ? 'bothMale' : 'bothFemale')
  if (person.age < MARRIAGE_AGE) return reject('targetTooYoung') // M9 :1169
  if (person.married) return reject('targetMarried') // M10 :1173
  if (proposalTo === undefined) return { kind: 'proposed' } // M11 :1178
  if (proposalTo === actor.id) return { kind: 'accepted' } // M12 :1201
  return reject('targetEngaged') // M13 :1221
}

/**
 * 이혼 판정이 보는 배우자.
 *
 * - `live`: 라이브에 있다. `mutual`은 배우자의 `spouseName`이 내 이름인지다.
 * - `absent`: 라이브에 없다. `lookup`은 이름 조회 결과이고, 아직 조회하지 않았으면 `unknown`이다.
 */
export type DivorceSpouse =
  | { readonly kind: 'live'; readonly mutual: boolean; readonly divorceRequested: boolean }
  | { readonly kind: 'absent'; readonly lookup: 'unknown' | 'exists' | 'gone' }

/** 미혼이면 청혼 대기만, 기혼이면 본인의 이혼 신청과 배우자만 본다(V1은 PMARRI가 없을 때만 걸린다). */
export type DivorceInput =
  | { readonly married: false; readonly proposing: boolean }
  | {
      readonly married: true
      readonly divorceRequested: boolean
      readonly spouse: DivorceSpouse
    }

export type DivorceRejection = 'notMarried' | 'spouseOffline'

/** `lookup`은 배우자 이름을 조회한 뒤 처음부터 다시 판정하라는 뜻이다. */
export type DivorceVerdict =
  | Rejected<DivorceRejection>
  | {
      readonly kind:
        | 'proposalCancelled'
        | 'divorceCancelled'
        | 'spouseGone'
        | 'divorceRequested'
        | 'divorced'
        | 'lookup'
    }

/** 이혼 — 신청·수락·취소와 배우자 부재 해제를 가른다(command11.c:1289-1337, V1~V7). */
export function judgeDivorce(input: DivorceInput): DivorceVerdict {
  if (!input.married) {
    // V1 :1289, V2 :1294
    return input.proposing ? { kind: 'proposalCancelled' } : reject('notMarried')
  }
  if (input.divorceRequested) return { kind: 'divorceCancelled' } // V3 :1298
  const { spouse } = input
  if (spouse.kind === 'absent') {
    if (spouse.lookup === 'unknown') return { kind: 'lookup' }
    // V4 :1304, V5 :1313
    return spouse.lookup === 'gone' ? { kind: 'spouseGone' } : reject('spouseOffline')
  }
  if (!spouse.mutual) return { kind: 'spouseGone' } // 원본에 없는 불일치 복구(D6)
  // V6 :1318, V7 :1325
  return { kind: spouse.divorceRequested ? 'divorced' : 'divorceRequested' }
}

export interface MarriageSayInput {
  readonly married: boolean
  /** 배우자를 라이브에서 이름으로 찾았는지. 가시성은 보지 않는다. */
  readonly spouseLive: boolean
  /** `normalizeChatText`를 거친 본문. */
  readonly text: string
}

export type MarriageSayRejection = 'notMarried' | 'spouseAway' | 'sayEmpty'

export type MarriageSayVerdict = Rejected<MarriageSayRejection> | { readonly kind: 'said' }

/** 사랑말(command11.c:1246-1263, S1~S3). 침묵·실명·듣기 거부는 원본도 보지 않는다. */
export function judgeMarriageSay(input: MarriageSayInput): MarriageSayVerdict {
  if (!input.married) return reject('notMarried') // S1 :1246
  if (!input.spouseLive) return reject('spouseAway') // S2 :1251
  if (input.text === '') return reject('sayEmpty') // S3 :1258
  return { kind: 'said' }
}
