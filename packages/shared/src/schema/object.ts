import { z } from 'zod'

/**
 * 아이템 소유자 — 단일 소유권의 출처.
 *
 * 판별 유니온으로 소유 주체를 구조적으로 못박는다. 캐릭터 인벤토리·은행 보관은
 * 이 owner를 역참조해 파생하며, 별도의 권한 배열을 두지 않는다.
 */
export const objectOwnerSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('character'), id: z.string().min(1) }),
  z.strictObject({ type: z.literal('bank'), id: z.string().min(1) }),
])

// v1·v2 소유 문서가 공유하는 필드 정의.
const objectIdSchema = z.string().min(1)
// 오라클 type: int8 0..14.
const objectTypeSchema = z.int().min(0).max(14)
// 착용/보관 슬롯 번호. 슬롯에 없으면 null.
const slotSchema = z.int().nullable()
const valueSchema = z.int().min(0)

/**
 * 영속 아이템 인스턴스 문서 v1 — 템플릿(objmon)이 아니라 개별 인스턴스.
 *
 * objnum은 템플릿 참조, owner는 단일 소유권. 런타임에 변하는 값(shotscur=현재 사용/충전
 * 횟수)만 인스턴스에 담고, 변하지 않는 템플릿 스탯(ndice·armor 등)은 objnum으로 조회한다.
 */
export const objectSchemaV1 = z.strictObject({
  _id: objectIdSchema,
  objnum: z.int(),
  type: objectTypeSchema,
  owner: objectOwnerSchema,
  slot: slotSchema,
  equipped: z.boolean(),
  value: valueSchema,
  // 런타임 가변 필드 — 현재 남은 사용/충전 횟수.
  shotscur: z.int(),
  schemaVersion: z.int(),
})

/**
 * 오라클 `struct object`의 게임 속성 전부 — `ObjectProperties`와 같은 형태(출력 기준).
 * `flags`는 변환기 출력과 같은 8바이트 소문자 hex 문자열이다.
 *
 * `use_output`은 기본값이 빈 문자열이다. 이 필드가 생기기 전에 저장된 개발 DB 문서는 필드가
 * 없으므로 읽을 때 빈 문자열로 채운다(마이그레이션 없음, door-commands 스펙 §3.5).
 */
export const objectPropertiesSchema = z.strictObject({
  name: z.string(),
  description: z.string(),
  keys: z.array(z.string()),
  type: objectTypeSchema,
  value: valueSchema,
  weight: z.int(),
  adjustment: z.int(),
  shotsmax: z.int(),
  shotscur: z.int(),
  ndice: z.int(),
  sdice: z.int(),
  pdice: z.int(),
  armor: z.int(),
  wearflag: z.int(),
  magicpower: z.int(),
  magicrealm: z.int(),
  special: z.int(),
  questnum: z.int(),
  flags: z.string().regex(/^[0-9a-f]{16}$/),
  use_output: z.string().default(''),
})

/** 소유 문서 안에 내장되는 내용물 — 별도 문서가 아니며 소유 필드가 없다. */
export type ContainedObject = z.infer<typeof objectPropertiesSchema> & {
  contains: ContainedObject[]
}

export const containedObjectSchema: z.ZodType<ContainedObject> = objectPropertiesSchema.extend({
  contains: z.array(z.lazy(() => containedObjectSchema)),
})

/**
 * 자기기술 소유 문서 v2 — 템플릿 참조 없이 속성 전부를 싣는다. `objnum`은 출처 기록용(선택).
 */
export const objectSchemaV2 = objectPropertiesSchema.extend({
  _id: objectIdSchema,
  owner: objectOwnerSchema,
  slot: slotSchema,
  equipped: z.boolean(),
  objnum: z.int().optional(),
  schemaVersion: z.literal(2),
  contains: z.array(containedObjectSchema),
})

/**
 * 현행 저장 스키마 별칭 — 자기기술 v2. v1 문서는 저장소 읽기 경계(`ObjectRepository`)에서
 * 템플릿으로 승격되어 이 형태로만 라이브 상태에 들어온다.
 */
export const objectSchema = objectSchemaV2

/** objects 저장 라우트의 삭제 표현 — 문서가 없어도 성공하는 멱등 삭제. */
export const objectTombstoneSchema = z.strictObject({
  _id: objectIdSchema,
  deleted: z.literal(true),
})

// UTF-8 인코더는 모듈 스코프에 하나만 둔다(Node·브라우저 공통 — shared는 브라우저 번들에도 들어간다).
const utf8 = new TextEncoder()

/**
 * `_id`를 UTF-8 바이트 사전순으로 비교한다 — Mongo 기본(simple) 콜레이션 문자열 정렬과 같은 기준.
 * 짝 없는 서로게이트는 인코더 동작대로 U+FFFD로 바뀐 바이트로 비교한다. JS 기본 비교(UTF-16
 * 코드 단위)는 보충 평면 문자에서 어긋나므로 쓰지 않는다.
 */
export function compareIdBytes(a: string, b: string): number {
  const ab = utf8.encode(a)
  const bb = utf8.encode(b)
  for (const [i, byte] of ab.entries()) {
    const other = bb[i]
    // b가 a의 접두사면 a가 뒤다.
    if (other === undefined) return 1
    if (byte !== other) return byte - other
  }
  // a가 b의 접두사이거나 같다.
  return ab.length - bb.length
}

export type ObjectOwner = z.infer<typeof objectOwnerSchema>
export type ObjectInstanceV1 = z.infer<typeof objectSchemaV1>
export type OwnedObject = z.infer<typeof objectSchemaV2>
/** 현행 아이템 인스턴스 타입 — v2 소유 문서(`OwnedObject`)와 같다. */
export type ObjectInstance = OwnedObject
export type ObjectTombstone = z.infer<typeof objectTombstoneSchema>
