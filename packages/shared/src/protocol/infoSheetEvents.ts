import { z } from 'zod'
import { PLAYED_SECONDS_MAX } from '../progression/playTime.js'
import { playerTitleTextSchema } from './titleDescriptionCommands.js'

/**
 * 건강(health)·정보(info) 결과 이벤트(status-health-info-commands 스펙 §3.2). 원본 `health`(command4.c:30)와
 * `info`·`info_2`(command4.c:234)의 자기 상태 화면이다.
 *
 * - 두 스키마는 `info:result`의 action 판별 결과이며, 유니온 등록은 `infoEvents.ts`가 한다.
 * - 행위자 본인에게만 1건 가는 상태 이벤트라 상관 키(correlationId)를 싣지 않는다. 거부만 error가 반향한다.
 * - 서버는 값만 싣는다. 칭호·직업·종족 문자열, 상태 표지·효과 라벨, 성향 문구, 줄 배치는 클라이언트가
 *   원본 printf 형식으로 그린다. `spells`만 서버가 정렬한 이름 배열로 싣는다(D3).
 */

/** 현재 걸린 주문 효과 — command4.c:355-368 순서 그대로다. */
export const activeEffectSchema = z.enum([
  'bless',
  'light',
  'protect',
  'invisible',
  'detectInvisible',
  'detectMagic',
  'levitate',
  'resistFire',
  'fly',
  'resistMagic',
  'knowAlignment',
  'resistCold',
  'breatheWater',
  'earthShield',
])

/** 건강(점수) 결과 — 묘사(description)는 캐릭터 저장값(끝 공백 포함)이고 없으면 빈 문자열이다. */
export const healthResultSchema = z.strictObject({
  type: z.literal('info:result'),
  action: z.literal('health'),
  name: z.string().min(1),
  level: z.int().min(1),
  class: z.int(),
  markers: z.strictObject({
    hidden: z.boolean(),
    poisoned: z.boolean(),
    charmed: z.boolean(),
    silenced: z.boolean(),
    diseased: z.boolean(),
  }),
  hpCurrent: z.int().min(0),
  hpMax: z.int().min(0),
  mpCurrent: z.int().min(0),
  mpMax: z.int().min(0),
  defense: z.int(), // 100 - armor
  expLabel: z.enum(['goal', 'advance']), // 목표치 | 향상치(초인)
  expValue: z.int().min(0),
  gold: z.int().min(0),
  description: z.string(),
  // 고른 칭호 원문. 고르지 않았으면 키가 없다. 그리기는 displayTitle이 한다.
  title: playerTitleTextSchema.optional(),
})

/** 정보 결과 — 원본 info·info_2 두 쪽을 한 결과로 싣는다(페이지 넘김 없음, D4). */
export const infoSheetResultSchema = z.strictObject({
  type: z.literal('info:result'),
  action: z.literal('info'),
  name: z.string().min(1),
  level: z.int().min(1),
  class: z.int(),
  race: z.int(),
  chaos: z.boolean(),
  alignmentBand: z.enum(['evil', 'neutral', 'good']),
  stats: z.tuple([z.int(), z.int(), z.int(), z.int(), z.int()]), // 힘·민첩·맷집·지식·신앙심(유효값)
  hpCurrent: z.int().min(0),
  hpMax: z.int().min(0),
  mpCurrent: z.int().min(0),
  mpMax: z.int().min(0),
  experience: z.int().min(0),
  expRemaining: z.int().min(0),
  gold: z.int().min(0),
  defense: z.int(),
  weight: z.int().min(0),
  itemCount: z.int().min(0),
  // 도·검·봉·창·궁
  weaponProficiency: z.tuple([
    z.int().min(0),
    z.int().min(0),
    z.int().min(0),
    z.int().min(0),
    z.int().min(0),
  ]),
  // 땅·바람·불·물
  realmProficiency: z.tuple([z.int().min(0), z.int().min(0), z.int().min(0), z.int().min(0)]),
  spells: z.array(z.string().min(1)).max(56), // 서버가 정렬한 이름
  effects: z.array(activeEffectSchema).max(14), // 원본 순서, 중복 없음
  questProgress: z.int().min(0).max(128), // 1번부터 이어서 완료한 임무 수(command4.c:377-380)
  playedSeconds: z.int().min(0).max(PLAYED_SECONDS_MAX), // 누적 접속 시간(초, command4.c:270-276)
  // 고른 칭호 원문. 고르지 않았으면 키가 없다. 그리기는 displayTitle이 한다.
  title: playerTitleTextSchema.optional(),
})

export type ActiveEffect = z.infer<typeof activeEffectSchema>
export type HealthResult = z.infer<typeof healthResultSchema>
export type InfoSheetResult = z.infer<typeof infoSheetResultSchema>
