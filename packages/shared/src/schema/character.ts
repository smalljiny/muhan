import { z } from 'zod'
import { SPELL_CATALOG } from '../magic/catalog.js'
import { aliasEntrySchema, ALIAS_MAX_COUNT } from '../protocol/aliasCommands.js'
import { CHARACTER_NAME_MAX } from '../protocol/payloads.js'
import { storedDescriptionSchema, storedTitleSchema } from '../protocol/titleDescriptionCommands.js'
import { PLAYED_SECONDS_MAX } from '../progression/playTime.js'

/**
 * buffs 엔트리 하나의 형태 — 주문번호별 만료 타이머. until은 statusEffects와 동일한 절대-틱
 * 만료 관례다(잔여-틱 아님). strictObject라 interval 등 미정의 키를 거부한다 — 버프는 주기 효과가
 * 아니므로 interval을 갖지 않는다(D2 — statusEffects DoT와 결합 접점 분리).
 */
const buffEntrySchema = z.strictObject({ until: z.int().min(0) })

/**
 * buffs 필드의 키 형태 — 카탈로그 주문번호(0-55)를 키로 하는 strictObject 셰이프를 SPELL_CATALOG에서
 * 파생한다. 수기 56키 열거 대신 카탈로그를 단일 출처로 삼아 드리프트를 차단한다. .partial()이 각 키를
 * 선택으로 만들되 strictObject의 미정의 키 거부는 보존되므로, 카탈로그 밖 주문번호 키는 에러가 된다.
 */
const buffsShape = Object.fromEntries(
  SPELL_CATALOG.map((entry) => [String(entry.spellNo), buffEntrySchema]),
)

/**
 * 간격 없는 만료-only 상태이상 엔트리 — blind·silence·fear 공용. 셋 다 주기 피해가 아니라
 * 시야 차단·발화 불가·공포라 interval을 갖지 않는다. buffEntrySchema와 셰이프가 같지만 D2 결정
 * (buffs와 statusEffects의 결합 접점 분리)에 따라 상수를 공유하지 않는다 — 두 계약은 독립적으로
 * 진화할 수 있다.
 */
const untilOnlyEffectSchema = z.strictObject({ until: z.int().min(0) })

/**
 * 일일 횟수 제한 카운터 하나 — 오라클 `struct daily`(mstruct.h:47-51)의 `cur`·`ltime` 대응.
 * 오라클의 `max`는 저장하지 않는다(D3) — 리셋 시점에 그때의 level로 계산하므로 레벨 변화가
 * 다음 리셋에 반영되고, 저장 값과 식이 어긋나는 드리프트가 생기지 않는다. strictObject라 `max` 등
 * 미정의 키를 거부한다.
 */
const dailyCounterSchema = z.strictObject({
  // 남은 횟수. 0이면 그날은 더 쓸 수 없다.
  cur: z.int().min(0),
  /** 마지막 리셋 시각(epoch 초). 오라클 daily.ltime과 같은 의미 — 리셋 때만 갱신한다. */
  lastReset: z.int().min(0),
})

/**
 * 직업 자기 강화 기술 엔트리 하나 — 잠력격발 `upDmg`와 같은 모양(효과 만료·재사용 대기 한 쌍).
 * strictObject라 미정의 키를 거부한다.
 */
const selfBuffEntrySchema = z.strictObject({
  until: z.int().min(0).nullable(), // 효과 만료 틱. null = 꺼짐(만료 정리·해제 후)
  readyAt: z.int().min(0), // 다음 시도 가능 틱
})

/**
 * 캐릭터 이름 상한 — 정의는 protocol/payloads.ts 하나다. 생성 이름 검증(server sessionFsm)과 영속 name이
 * 함께 쓰므로 같은 이름으로 다시 내보낸다. 두 배럴이 같은 정의를 가리켜 이름이 충돌하지 않는다.
 */
export { CHARACTER_NAME_MAX }

/**
 * 성향(alignment) 값 범위 — 원본 몬스터 처치 적립이 ±1000으로 클램프한다(creature.c:305-309).
 * 스키마 제약·적립 클램프가 공유하는 단일 출처다.
 */
export const ALIGNMENT_MIN = -1000
export const ALIGNMENT_MAX = 1000

/** 월드에서 가장 큰 방 번호. 가 본 방 기록의 최대 길이, 기록의 읽기·쓰기, 지역 배치의 검증이 함께 쓴다. */
export const ROOM_ID_MAX = 9000

/** 가 본 방 기록의 최대 글자 수 — 9,001비트 = 1,126바이트 = base64 1,504자. */
const EXPLORED_ROOMS_MAX_LENGTH = Math.ceil(Math.ceil((ROOM_ID_MAX + 1) / 8) / 3) * 4

/**
 * 캐릭터 영속 문서 — 저장의 단일 출처.
 *
 * accountId로 소유 계정(account 문서)을 역참조한다(다대일 FK). 자격증명·권한 인벤토리
 * 배열은 담지 않는다 — 인벤토리는 object.owner(단일 소유권)로부터 파생되므로 여기에 별도
 * 배열을 두지 않고, 인증 자격증명은 account/Firebase가 담당한다.
 * status·deletedAt은 soft-delete 상태를 담는다(하드 삭제 없이 'deleted'로 표시).
 */
export const characterSchema = z.strictObject({
  _id: z.string().min(1),
  name: z.string().min(1).max(CHARACTER_NAME_MAX),
  class: z.int(),
  race: z.int(),
  // 능력치 5종 고정 튜플 (오라클 순서 유지).
  stats: z.tuple([z.int(), z.int(), z.int(), z.int(), z.int()]),
  gold: z.int().min(0),
  // 현재 방 번호(자연키). data/world 방 로드 경로 번호와 동일 체계.
  currentRoom: z.int().min(0),
  // 전투 필수 영속 필드 3종. gender/weapon은 .optional()이지만(생성 인터뷰 선택),
  // 이 3필드는 전투 resolver가 매 라운드 값을 요구하므로 required다(D3 차이). v1 문서는
  // load 직전 backfillCharacterV2가 올리고, 신규 문서는 생성 경로에서 시딩한다.
  hpCurrent: z.int().min(0),
  mpCurrent: z.int().min(0),
  level: z.int().min(1),
  // 누적 경험치. level과 동렬의 레벨링 필수 영속 필드(D3 차이)로, progression resolver·train이
  // 값을 요구하므로 required다. v1/v2 문서는 load 직전 backfillCharacterV3가 level에 들어맞는 값으로
  // 시딩(level<=1이면 0, 아니면 neededExp(level-1))하고, 신규 문서는 생성 경로에서 0으로 시딩한다.
  experience: z.int().min(0),
  // 주문 지식 비트마스크 — uint8[16]=128비트(A6 §8 spells[16]). 비트 f = 주문번호 f의 습득 여부.
  // hpCurrent/experience와 동렬의 영속 필수 필드(D1)로, 학습(study/teach)·시전 게이트가 값을
  // 요구하므로 required다. v4 이하 문서는 load 직전 backfillCharacterV5가 빈 비트마스크(16바이트 0)로
  // 시딩하고, 신규 문서는 생성 경로에서 동일 시드로 연결한다. 비트 read/write 헬퍼는 후속 Story 담당.
  spells: z.array(z.int().min(0).max(255)).length(16),
  // realm[4] 누적경험치 — 흙/바람/불/물 계열 숙련(mstruct.h:195, A6 §5). spells와 동렬의 영속 필수
  // 필드(D1)로, 공격 주문 피해 시 성장 write가 값을 요구하므로 required다. backfillCharacterV5가
  // [0,0,0,0]으로 시딩하고, 신규 문서는 생성 경로에서 동일 시드로 연결한다.
  realm: z.tuple([z.int().min(0), z.int().min(0), z.int().min(0), z.int().min(0)]),
  // 버프/디버프 만료 영속(선택). 주문번호별 {until} 엔트리로, until은 statusEffects와 동일한 절대-틱
  // 만료 관례다(interval 없음 — 버프는 주기 효과가 아니다, D2). strictObject라 카탈로그 밖 키·미정의
  // 키를 거부하고, .partial()로 개별 선택, .optional()로 buffs 자체를 선택으로 둔다(.default 금지 —
  // 추론 타입에서 필수가 돼 기존 픽스처를 깬다. backfillCharacterV5는 statusEffects 선례대로 무시딩).
  buffs: z.strictObject(buffsShape).partial().optional(),
  // 일일 횟수 제한 주문 카운터 — 오라클 `daily[]` 배열(mstruct.h:47-51) 중 포트가 쓰는 항목만 이름 키로
  // 둔다(현재 완치 DL_FHEAL 하나). hpCurrent·spells와 동렬의 required 필드다(.default 금지) — 판정
  // 경로마다 필드 부재 분기를 두지 않기 위해서다. 카운터의 `max`는 저장하지 않는다(D3). v6 이하 문서는
  // load 직전 backfillCharacterV7이 level 기준 최대치·lastReset 0으로 시딩하고, 신규 문서는 생성
  // 경로에서 같은 시드로 연결한다. strictObject라 fullHeal 밖 키를 거부한다.
  dailyUses: z.strictObject({ fullHeal: dailyCounterSchema }),
  schemaVersion: z.int(),
  // 소유 계정 id(account._id = Firebase UID)로의 필수 FK.
  accountId: z.string().min(1),
  // soft-delete 상태. 삭제 시 'deleted'로 표시하고 문서는 보존한다.
  status: z.enum(['active', 'deleted']).default('active'),
  // soft-delete 시각. active 문서에는 없다(선택).
  deletedAt: z.coerce.date().optional(),
  // 생성 인터뷰(create_ply)가 고른 성별 — 1=남/2=여. 최소 스칼라 저장(선택; .default 아님 —
  // default는 추론 타입에서 필수가 돼 기존 픽스처를 깨므로 deletedAt처럼 .optional로 둔다).
  gender: z.int().optional(),
  // 성향 — 원본 `short alignment`(mstruct.h:176), 생성 시 0(command1.c:217), 몬스터 처치 적립이
  // ±1000으로 클램프(creature.c:305-309). gender·weapon과 달리 required다(D3 차이): 학습 게이트
  // (study의 OGOODO/OEVILO 판정)와 전투 상태(PlayerCombatState.alignment)가 매 판정마다 값을 요구하므로
  // 값이 빠지는 것을 허용하면 소비 지점마다 폴백이 흩어진다. alignment 없는 v5 이하 문서는
  // backfillCharacterV6가 0으로 시딩하고, v7 이하 문서는 backfillCharacterV8이 0으로 되돌린다.
  alignment: z.int().min(ALIGNMENT_MIN).max(ALIGNMENT_MAX),
  // 생성 시 고른 주력 무기 — 1~5(도/검/봉/창/궁). 숙련 누적값은 weaponProficiency에 둔다.
  weapon: z.int().optional(),
  // 상태이상 영속 표현(선택). until은 befuddledUntil/charmedUntil과 동일한 절대-틱 만료
  // 관례다(잔여-틱 아님) — 만료 시점의 절대 틱 값을 저장한다. interval은 주기 피해(poison/
  // disease)의 틱 간격이다. blind는 시야 차단이라 간격이 없어 until만 갖는다. 각 효과는 strictObject라
  // 미정의 키를 거부하고, .partial()로 개별 선택, .optional()로 statusEffects 자체를 선택으로 둔다
  // (.default 금지 — 추론 타입에서 필수가 돼 기존 픽스처를 깬다).
  // silence·fear도 오라클에서 둘 다 dur를 보유하므로(silence는 CAST=3600 고정, fear는 표준 디버프
  // 공식) {until}이 정확한 표현이다. blind와 마찬가지로 주기 피해가 아니라 간격이 없어 interval을
  // 갖지 않는다(blind 선례).
  statusEffects: z
    .strictObject({
      poison: z.strictObject({ until: z.int().min(0), interval: z.int().min(0) }),
      disease: z.strictObject({ until: z.int().min(0), interval: z.int().min(0) }),
      blind: untilOnlyEffectSchema,
      silence: untilOnlyEffectSchema,
      fear: untilOnlyEffectSchema,
    })
    .partial()
    .optional(),
  // 성격 플래그 5종(선택) — 오라클 PHIDDN·PDMINV·PCHAOS·PWIMPY·PFAMIL 비트의 명명 필드 표현이다.
  // 필드가 없거나 null/false면 꺼짐이다. .default 금지(buffs 선례 — 추론 타입에서 필수가 돼 기존
  // 픽스처를 깬다). backfill·schemaVersion bump 없이 기존 문서는 꺼짐으로 읽힌다(D2). 끄기는 키 삭제가
  // 아니라 null/false 명시 대입이다(D3 — flush는 $set만 쓰고 $unset 경로가 없어 키를 지우면 저장 값이 남는다).
  // PHIDDN(1) 은신 — until은 buffs·statusEffects와 같은 절대-틱 만료 관례다(D4).
  hidden: z
    .strictObject({ until: z.int().min(0) })
    .nullable()
    .optional(),
  // PUPDMG(59) 잠력격발 — 오라클 LT_UPDMG 한 슬롯의 두 의미(효과 만료·재사용 대기)를 한 엔트리에 담는다.
  // 끄기는 키 삭제가 아니라 `until: null` 대입이다(hidden D3 선례). 키 부재·null = 사용 이력 없음.
  upDmg: z
    .strictObject({
      until: z.int().min(0).nullable(), // 효과 만료 틱. null = 꺼짐(만료 정리·해제 후)
      readyAt: z.int().min(0), // 다음 시도 가능 틱
    })
    .nullable()
    .optional(),
  // 직업 자기 강화 기술(PHASTE·PPRAYD·PPOWER·PSLAYE·PMEDIT) — 기술마다 upDmg와 같은 엔트리 한 개.
  // 끄기는 키 삭제가 아니라 `until: null` 대입이다. 키·엔트리 부재 = 사용 이력 없음.
  selfBuffs: z
    .strictObject({
      haste: selfBuffEntrySchema,
      pray: selfBuffEntrySchema,
      power: selfBuffEntrySchema,
      accurate: selfBuffEntrySchema,
      meditate: selfBuffEntrySchema,
    })
    .partial()
    .optional(),
  // PPREPA 경계 — 함정 주의 상태(active)와 다음 경계 가능 시각(readyAt, 오라클 LT_PREPA)을 한 엔트리에 담는다.
  // 끄기는 키 삭제가 아니라 `active: false` 대입이다. 키 부재·null = 꺼짐·대기 없음(hidden D2·D3 선례).
  trapPrepare: z
    .strictObject({
      active: z.boolean(), // 함정 주의 중
      readyAt: z.int().min(0), // 다음 경계 가능 틱
    })
    .nullable()
    .optional(),
  // PDMINV(10) DM 투명.
  dmInvisible: z.boolean().optional(),
  // PCHAOS(28) 혼돈.
  chaos: z.boolean().optional(),
  // PWIMPY(14) 자동 도주 — threshold는 오라클 MAX(WIMPYVALUE, 2)라 2 이상이다(D8).
  wimpy: z
    .strictObject({ threshold: z.int().min(2) })
    .nullable()
    .optional(),
  // PFAMIL(55) 패거리 소속 — id 0("패거리 없음")은 null로 표현하므로 1 이상이다(D9).
  family: z
    .strictObject({ id: z.int().min(1) })
    .nullable()
    .optional(),
  // PFRTUN(58) 패거리 귀환 — 키 부재 = 꺼짐, 끄기는 false 대입(D7). 귀환 목적지만 읽는다.
  familyRecall: z.boolean().optional(),
  // 수신 거부(선택) — PIGNOR/PNOBRD/PNOBR2 — 키 부재 = 꺼짐(듣는다), D11. 이야기·잡담·환호 순이다.
  noTells: z.boolean().optional(),
  noBroadcast: z.boolean().optional(),
  noCheer: z.boolean().optional(),
  // 줄임말(선택) — 원본 `alias/<이름>` 별도 파일 대신 캐릭터 문서의 순서 있는 필드. 키 부재 = 빈 목록,
  // 모두 지우면 키 삭제가 아니라 `[]` 대입이다(hidden D3 선례).
  aliases: z.array(aliasEntrySchema).max(ALIAS_MAX_COUNT).optional(),
  // 칭호(선택) — 원본 `alias/<이름>` 파일의 칭호 구획. 키 부재·'' = 직업·레벨 칭호, 지우기는 키 삭제가 아니라 '' 대입이다.
  // 묘사(선택) — 원본 `creature.description[80]`. 끝 공백까지 원본 저장값 그대로다. 키 부재·'' = 없음.
  title: storedTitleSchema.optional(),
  description: storedDescriptionSchema.optional(),
  // 최대 체력·도력 영구 가산분(선택) — 원본 향상(buy_states)이 저장 hpmax·mpmax에 더한 양. 초인 기본 최대치(800·600)에 더한다.
  // 키 부재 = 0. 줄어드는 경로가 없어 $set만으로 충분하다. backfill·스키마 버전 변경 없음.
  hpMaxBonus: z.int().min(0).optional(),
  mpMaxBonus: z.int().min(0).optional(),
  // 마지막 접속 틱(선택) — 오라클 lasttime[LT_HOURS].ltime. 스냅샷마다 찍고 hydrate 보정에 쓴다.
  lastSeenTick: z.int().min(0).optional(),
  // 마지막 접속 벽시계(선택, epoch ms) — 원본 사용자정보가 읽은 플레이어 파일 st_ctime(마지막 save_ply 시각) 대응.
  // 스냅샷마다 찍는다(lastSeenTick과 같은 소유 규칙). 키 부재 = 기록 없음. backfill·스키마 버전 변경 없음.
  lastSeenAtMs: z.int().min(0).optional(),
  // 누적 접속 시간(선택, 초) — 오라클 lasttime[LT_HOURS].interval. 접속 중 벽시계 초를 20초마다 더하고 세션 종료에서
  // 정산한다. 나이 = 18 + floor(값/86400). 키 부재 = 0. backfill·스키마 버전 변경 없음.
  playedSeconds: z.int().min(0).max(PLAYED_SECONDS_MAX).optional(),
  // 배우자 이름(선택) — 원본 key[2]의 "m"+이름에서 이름만 둔다. 문자열이면 기혼(PMARRI)이다.
  // null·키 부재 = 미혼. backfill·스키마 버전 변경 없음.
  spouseName: z.string().min(1).max(CHARACTER_NAME_MAX).nullable().optional(),
  // 완료한 임무 번호(선택) — 원본 `char quests[16]` 비트 128개(mstruct.h:198). 키 부재 = 완료한 임무 없음.
  // 쓰는 쪽이 오름차순·중복 없음을 지키고 여기서는 순서를 검사하지 않는다. backfill·스키마 버전 변경 없음.
  completedQuests: z.array(z.int().min(1).max(128)).max(128).optional(),
  // 무기 숙련 누적값(선택) — 원본 `long proficiency[5]`. 칸 순서는 도·검·봉·창·궁이다. 키 부재 = 아직 오른 적 없음이고,
  // 시작값은 server `weaponProficiencyOf`가 `weapon`으로 계산한다. backfill·스키마 버전 변경 없음.
  weaponProficiency: z
    .tuple([z.int().min(0), z.int().min(0), z.int().min(0), z.int().min(0), z.int().min(0)])
    .optional(),
  // 가 본 방(선택) — 방 번호를 자리로 쓰는 비트열의 base64. 키 부재·'' = 가 본 방 없음. 처음부터 보이는 방은 담지 않는다.
  // 읽기·쓰기는 server `exploration/exploredRooms.ts`가 한다. backfill·스키마 버전 변경 없음.
  exploredRooms: z.base64().max(EXPLORED_ROOMS_MAX_LENGTH).optional(),
})

export type Character = z.infer<typeof characterSchema>
