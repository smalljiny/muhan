import { z } from 'zod'

/**
 * 감정표현 동사 표(social-actions-and-world-notices 스펙 D1).
 *
 * 원본 `action` 명령의 40개 항목(global.c:251의 `보아`, global.c:390-428의 39개)을 원본 순서의
 * 정규 동사로 두고, 별칭 다섯 쌍을 35갈래로 묶는다. 갈래별 동작은 action.c:43-276을 따른다.
 * 서버는 허용 목록·대상 갈래 여부·부사 규칙만 쓰므로 여기에는 데이터만 둔다.
 * 시점별 문구는 client `socialActionPhrases.ts`에 둔다.
 */

/** 원본 순서의 정규 동사 40개(클라이언트 oracleVerbTable.ts와 같은 순서). */
export const SOCIAL_ACTION_VERBS = [
  '보아',
  '감정표현',
  '노려봐',
  '끄덕',
  '응',
  '아니',
  '감',
  '감사',
  '미소',
  '청혼',
  '떨어',
  '해',
  '하품',
  '웃어',
  '미안',
  '악수',
  '하이파이브',
  '박수',
  '흡연',
  '담배',
  '절',
  '찔러',
  '춤',
  '노래',
  '울어',
  '달래',
  '당황',
  '생각',
  '부끄러',
  '놀려',
  '설레',
  '잘가',
  '바이',
  '안녕',
  '뽀뽀',
  '윙크',
  '구걸',
  '구박',
  '안아',
  '껴안아',
] as const

export type SocialActionVerb = (typeof SOCIAL_ACTION_VERBS)[number]

/** 감정표현 동사 허용 목록. 목록 밖 값은 와이어에서 거부한다. */
export const socialActionSchema = z.enum(SOCIAL_ACTION_VERBS)

/** 별칭 다섯 개를 뺀 35개 갈래. */
export type SocialActionGroup = Exclude<
  SocialActionVerb,
  '응' | '감사' | '담배' | '잘가' | '껴안아'
>

/** 동사 → 갈래. 별칭 다섯 쌍만 다른 갈래로 묶이고 나머지는 자기 자신이 갈래다. */
export const SOCIAL_ACTION_GROUP: Readonly<Record<SocialActionVerb, SocialActionGroup>> =
  Object.freeze({
    보아: '보아',
    감정표현: '감정표현',
    노려봐: '노려봐',
    끄덕: '끄덕',
    응: '끄덕',
    아니: '아니',
    감: '감',
    감사: '감',
    미소: '미소',
    청혼: '청혼',
    떨어: '떨어',
    해: '해',
    하품: '하품',
    웃어: '웃어',
    미안: '미안',
    악수: '악수',
    하이파이브: '하이파이브',
    박수: '박수',
    흡연: '흡연',
    담배: '흡연',
    절: '절',
    찔러: '찔러',
    춤: '춤',
    노래: '노래',
    울어: '울어',
    달래: '달래',
    당황: '당황',
    생각: '생각',
    부끄러: '부끄러',
    놀려: '놀려',
    설레: '설레',
    잘가: '바이',
    바이: '바이',
    안녕: '안녕',
    뽀뽀: '뽀뽀',
    윙크: '윙크',
    구걸: '구걸',
    구박: '구박',
    안아: '안아',
    껴안아: '안아',
  })

/**
 * 대상 갈래 문구가 있는 32갈래. `감정표현`·`생각`·`부끄러`는 대상 갈래가 없다
 * (`부끄러`는 대상을 찾아도 무대상 문구로 낸다).
 */
export const TARGETED_GROUPS: ReadonlySet<SocialActionGroup> = new Set<SocialActionGroup>([
  '보아',
  '노려봐',
  '끄덕',
  '아니',
  '감',
  '미소',
  '청혼',
  '떨어',
  '해',
  '하품',
  '웃어',
  '미안',
  '악수',
  '하이파이브',
  '박수',
  '흡연',
  '절',
  '찔러',
  '춤',
  '노래',
  '울어',
  '달래',
  '당황',
  '놀려',
  '설레',
  '바이',
  '안녕',
  '뽀뽀',
  '윙크',
  '구걸',
  '구박',
  '안아',
])

/** 부사(부가 텍스트)를 쓰지 않는 갈래. */
export const NO_MODIFIER_GROUPS: ReadonlySet<SocialActionGroup> = new Set<SocialActionGroup>([
  '감정표현',
])

/** 대상을 해석하지 않는 갈래. */
export const NEVER_TARGET_GROUPS: ReadonlySet<SocialActionGroup> = new Set<SocialActionGroup>([
  '생각',
])
