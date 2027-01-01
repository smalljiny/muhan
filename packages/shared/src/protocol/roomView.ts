import { z } from 'zod'
import { occupantRefShape } from './occupantRef.js'

/**
 * 방 표시 필드 묶음 — world:room 스냅샷과 봐 결과(info:result{action:'look', kind:'room'})가 같은 모양을
 * 쓰도록 한 곳에서 정의한다(info-look-target 스펙 §3.3). 필드 의미·빈 값 규칙은 worldEvents.ts의 world:room
 * 주석을 따른다.
 */
export const roomViewShape = {
  roomId: z.int().min(0),
  name: z.string(),
  longDesc: z.string(),
  exits: z.array(z.string()),
  /**
   * 출구마다 가는 곳의 이름. `exits`와 길이와 순서가 같다. 받는 사람이 아는 방이면 이름(이름이 빈 방은 빈
   * 문자열), 모르면 `null`이다. 그래서 같은 방의 두 사람도 값이 다를 수 있다. 방 번호는 싣지 않는다.
   */
  exitPlaces: z.array(z.string().nullable()),
  occupants: z.array(z.strictObject(occupantRefShape)),
  items: z.array(z.strictObject({ instanceId: z.string().min(1), name: z.string() })),
  creatures: z.array(
    z.strictObject({
      instanceId: z.string().min(1),
      name: z.string(),
      level: z.int().min(0),
      /** 해칠 수 없는 대상인지. 원본 MUNKIL 비트이며 관찰자와 상관없다. */
      unkillable: z.boolean(),
    }),
  ),
  /** 수련장이면 그 수련장의 직업(1~8), 아니면 `null`이다. 관찰자와 상관없지만 가려진 방에서는 `null`이다. */
  trainingClass: z.int().min(1).max(8).nullable(),
  /**
   * 방에서 쓸 수 있는 시설 — 상점, 은행, 우체국, 게시판, 전당포, 수리점. 이 차례로 싣고 거듭 싣지 않으며, 없으면 빈
   * 배열이다(서버가 지키고 스키마로 검사하지 않는다). 게시판은 `게시판` 명령이 통하는 관찰자에게만 있어, 투명한
   * 게시판이면 같은 방의 두 사람도 값이 다를 수 있다. 나머지는 관찰자와 상관없다. 가려진 방에서는 빈 배열이다.
   */
  services: z.array(z.enum(['shop', 'bank', 'post', 'board', 'pawn', 'repair'])),
  /**
   * 가림 표지 — 어둠('dark')이나 관찰자 실명('blind')으로 방을 볼 수 없을 때만 싣는다. 있으면 서버가
   * 내용 필드(name·longDesc·exits·exitPlaces·occupants·items·creatures·trainingClass·services)를
   * 비운다(trainingClass는 `null`이다. 이 가림 불변식은 서버 생성 함수가 보장하며 스키마로 검사하지 않는다).
   * 생략하면 일반 방 표시다.
   */
  obscured: z.enum(['dark', 'blind']).optional(),
}

/** `roomViewShape`를 펼친 스키마가 모두 다는 검사 — `exitPlaces`는 `exits`와 길이가 같다. */
export const hasPairedExitPlaces = (view: {
  readonly exits: readonly string[]
  readonly exitPlaces: readonly (string | null)[]
}): boolean => view.exits.length === view.exitPlaces.length

export const roomViewSchema = z.strictObject(roomViewShape).refine(hasPairedExitPlaces)

export type RoomView = z.infer<typeof roomViewSchema>
