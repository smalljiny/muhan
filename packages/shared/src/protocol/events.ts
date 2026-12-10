import { z } from 'zod'
import { freeTextPayloadSchema, CHAT_TEXT_MAX, CHAT_TARGET_MAX } from './payloads.js'
import { characterSummarySchema, promptKindSchema, promptOptionSchema } from './session.js'
import { optionKeySchema } from './commands.js'

/**
 * 주문 지식 비트마스크의 바이트 폭 — `progress:studied`의 `spells` 길이와 `spellNo` 상한이 함께 파생한다.
 *
 * 값 자체는 `magic/spellStore.ts`의 `SPELL_STORE_BYTES`·`schema/character.ts`의 `spells`와 같지만
 * **import하지 않고 여기 따로 선언한다** — 프로토콜은 도메인·영속 모듈과 별개이고, 와이어 계약은
 * 도메인 상수가 움직였다고 따라 움직이면 안 된다(움직이면 version bump 대상이다). 대신 형태가
 * 어긋나면 교차 테스트(events.test.ts)가 잡는다.
 */
const SPELL_MASK_BYTES = 16

/**
 * 오류 코드 열거 — error 이벤트가 싣는 기계가 읽는 사유의 단일 출처.
 *
 * handshake_required(핸드셰이크 전 명령 수신), unknown_type(미지 discriminator),
 * bad_payload(payload 형식 위반), internal(서버 내부 오류),
 * unauthorized(인증되지 않은 세션의 명령 수신), session_state(현재 세션 단계에서 허용되지 않는 명령).
 *
 * unauthorized와 forbidden은 client-visible 의미가 다르다:
 * - unauthorized = **미인증** 세션이 명령을 보냈다(신원 자체가 없다 — 핸드셰이크·로그인 필요).
 * - forbidden = **인증된** 세션이나 RBAC 권한이 부족해 거부됐다(신원은 있으나 자격이 없다 — Open Q3).
 * 클라이언트는 unauthorized에는 재인증을, forbidden에는 권한 없음 안내를 띄우도록 두 코드를 구분한다.
 */
export const errorCodeSchema = z.enum([
  'handshake_required',
  'unknown_type',
  'bad_payload',
  'internal',
  'unauthorized',
  'session_state',
  'forbidden',
  // rate_limited = 인바운드 프레임이 연결·계정 속도 상한을 초과해 파싱 전 drop됐다(1회 경고 통지).
  'rate_limited',
  // rule_rejected = 게임 규칙에 의한 거부(잠긴 문·막힌 길). forbidden(RBAC 자격 없음)·bad_payload(형식
  // 위반)·session_state(현재 단계에서 불허)·internal(서버 오류)와 구분한다 — 형식·권한·단계는 옳으나
  // 게임 세계의 규칙이 명령을 막은 경우다(D-D).
  'rule_rejected',
])

/**
 * 방 점유자 참조 필드 — world:room `occupants[]`와 world:presence `subject`가 같은 형태를 쓰도록
 * 한 곳에서 정의한다(입·퇴장 델타로 목록에 넣는 값과 스냅샷 값이 어긋나지 않게).
 */
const occupantRefShape = {
  characterId: z.string().min(1),
  name: z.string().min(1),
}

/**
 * 지원 주문(회복·치유) 효과 — magic:cast restored와 magic:received가 같은 형태를 싣도록 한 곳에서 정의한다.
 * kind로 효과를 가른다(표시는 클라 describeEvent가 효과별 공통 한 줄로 담당).
 * - heal: 회복·원기회복·전회복. amount는 최대 HP 상한을 적용하기 전의 굴림값이다.
 * - fullHeal: 완치. HP를 최대로 채운다.
 * - restore: 도력반. amount는 HP 회복 굴림값, manaRestored는 도력이 모두 찼는지다(오라클의 "아무 반응 없음" 분기는 false).
 * - cure: 해독·치료·개안술. status는 해제한 상태 이상이다.
 */
const supportEffectSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('heal'), amount: z.int().min(0) }),
  z.strictObject({ kind: z.literal('fullHeal') }),
  z.strictObject({
    kind: z.literal('restore'),
    amount: z.int().min(0),
    manaRestored: z.boolean(),
  }),
  z.strictObject({ kind: z.literal('cure'), status: z.enum(['poison', 'disease', 'blind']) }),
])

/**
 * 디버프 효과 종류 — magic:cast debuffed와 magic:debuffObserved가 같이 쓴다. 혼동(befuddle)·실명(blind)·
 * 이혼대법(charm)·백치술(drainExp)·공포(fear)·봉합구(silence) 여섯 가지다.
 */
export const debuffEffectKindSchema = z.enum([
  'befuddle',
  'blind',
  'charm',
  'drainExp',
  'fear',
  'silence',
])

/** 자기 대상 — magic:cast restored와 magic:observed가 같이 쓴다. */
const selfTargetSchema = z.strictObject({ kind: z.literal('self') })

/** 같은 방 플레이어 대상(이름) — magic:cast restored와 magic:observed가 같이 쓴다. */
const playerTargetSchema = z.strictObject({ kind: z.literal('player'), name: z.string().min(1) })

/**
 * 지원 주문 시전 대상 — magic:cast restored의 target. self는 자기 시전, player는 같은 방 플레이어(이름),
 * room은 방 안 전원(전회복)이다. 몬스터 대상은 지원 주문에 없다.
 */
const supportTargetSchema = z.discriminatedUnion('kind', [
  selfTargetSchema,
  playerTargetSchema,
  z.strictObject({ kind: z.literal('room') }),
])

/**
 * 한 번의 타격 결과 필드 — combat:round의 근접 피격(`received` melee)과 반격(`counter`)이 같은 형태를
 * 쓰도록 한 곳에서 정의한다(occupantRefShape 관용구). 필드 의미·damage 하한 미설정은 combat:attacked의
 * 같은 이름 필드를 따른다.
 */
const strikeResultShape = {
  hit: z.boolean(),
  damage: z.int(),
  critical: z.boolean(),
  fumble: z.boolean(),
}

/**
 * 능력치 5-튜플(strength·dexterity·constitution·intelligence·piety)의 와이어 형태 — progress:trained와
 * character:stats가 이 상수 하나를 참조한다. `characterSchema.stats`와 같은 형태를 따로 선언하고
 * (SPELL_MASK_BYTES와 같은 이유), 형태 일치는 교차 테스트(events.test.ts)가 강제한다.
 */
const wireStatsSchema = z.tuple([z.int(), z.int(), z.int(), z.int(), z.int()])

/**
 * 단일 타격 서술자의 와이어 형태 — combat:attacked와 combat:observed의 `attacks` 원소가 이 상수 하나를
 * 직접 참조한다(두 variant 사이의 드리프트 방지). 필드 의미와 서버 AttackDescriptor와의 대응(D11 —
 * specialAttack 제외 6필드)은 combat:attacked variant 주석을 따른다.
 */
const wireAttackSchema = z.strictObject({
  hit: z.boolean(),
  damage: z.int(),
  critical: z.boolean(),
  fumble: z.boolean(),
  durabilityHit: z.boolean(),
  weaponDropped: z.boolean(),
})

/**
 * 소지품 한 항목의 와이어 형태 — inventory:snapshot `items[]`와 inventory:added `item`이 이 상수 하나를
 * 직접 참조한다(wireAttackSchema 관용구 — 스냅샷과 델타가 어긋나지 않게).
 * - id: 아이템 인스턴스 id. 학습 소비(progress:studied.consumedObjectId)·후속 제거 델타가 같은 id로 짝짓는다.
 * - name: 표시 이름. 실명·OINVIS와 무관하게 그대로 싣는다(spec D12·D14).
 * - equipped·slot: 착용 여부와 착용 슬롯. 착용하지 않았으면 slot은 null이다 — 누락이 아니라 null로 명시한다.
 * adjustment는 싣지 않는다(spec D8 — PDMAGI 관찰자 전용 정보라 상태 이벤트에 섞지 않는다).
 */
export const inventoryItemViewSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string(),
  equipped: z.boolean(),
  slot: z.int().nullable(),
})

/**
 * server→client 이벤트 봉투 — 판별 유니온의 단일 출처.
 *
 * top-level `type` 리터럴로 이벤트를 판별한다(objectOwnerSchema 관용구와 동일). 각 variant는
 * 리터럴 discriminator를 둔 strictObject다. debug:echo:result는 자유 텍스트 payload building block의
 * shape를 새 strictObject에 spread해 재사용하되, 리터럴 discriminator·strict를 확실히 보존한다.
 */
export const serverEventSchema = z.discriminatedUnion('type', [
  // 핸드셰이크 응답 — server가 자신의 프로토콜 버전을 실어 되돌린다.
  z.strictObject({
    type: z.literal('system:hello'),
    protocolVersion: z.int(),
  }),
  // 월드/세션 리로드 통지 — client에게 재연결·재동기를 지시한다. reason은 사람용 사유.
  z.strictObject({
    type: z.literal('system:reload'),
    reason: z.string().min(1),
  }),
  // 진단용 echo 응답 — 요청 text를 되돌린다. correlationId는 요청 id와 짝짓는 상관 키.
  z.strictObject({
    type: z.literal('debug:echo:result'),
    ...freeTextPayloadSchema.shape,
    correlationId: z.string().optional(),
  }),
  // 오류 통지 — code는 기계가 읽는 값, message는 사람용. correlationId는 유발 명령과의 상관 키.
  z.strictObject({
    type: z.literal('error'),
    code: errorCodeSchema,
    message: z.string().min(1),
    correlationId: z.string().optional(),
  }),
  // 세션 prompt 제시 — promptId로 질문을 식별하고, kind로 단계를, options로 선택지를 싣는다.
  z.strictObject({
    type: z.literal('session:prompt'),
    promptId: z.string().min(1),
    kind: promptKindSchema,
    options: z.array(promptOptionSchema).optional(),
  }),
  // 캐릭터 목록 통지 — 선택 화면이 실을 와이어 전용 요약 배열.
  z.strictObject({
    type: z.literal('session:characterList'),
    characters: z.array(characterSummarySchema),
  }),
  // 세션 입장 확정 — characterId가 지목한 캐릭터로 월드에 진입했음을 통지한다.
  z.strictObject({
    type: z.literal('session:entered'),
    characterId: z.string().min(1),
  }),
  // 세션 재개 확정 — 재연결 시 characterId가 지목한 기존 세션으로 복귀했음을 통지한다.
  z.strictObject({
    type: z.literal('session:resumed'),
    characterId: z.string().min(1),
  }),
  // 방 통지 — 이동/입장 성공 시 본인에게 1회 발생하는 방 스냅샷. 몬스터가 죽으면 같은 방의 다른
  // 점유자에게도 방 스냅샷이 간다 — 공격 명령 경로에서는 공격자를 제외하고(핸들러 반환으로 받는다),
  // tick 경로에서는 점유자 전원에게 간다(#186 D5). 방 id·이름·설명·출구 이름 목록에
  // 더해 눈에 보이는 점유자·바닥 아이템·몬스터를 싣는다(서버 `projectRoomView`가 오라클 방 표시 규칙으로
  // 숨김 개체·비밀 출구를 이미 걸러 낸다). 스냅샷이지 실시간 델타가 아니다 — 다른 사람의 입·퇴장 델타는
  // world:presence가 담당하고, 점유자 목록은 다음 world:room 스냅샷에서 다시 수렴한다.
  //
  // `name`·`longDesc`는 빈 문자열이 유효하다 — 기준 월드 데이터에 빈 name 97방·빈 longDesc 433방이
  // 실재하며, 대체 문구('이름 없는 곳'·'설명이 없다.') 선택은 표시 계층의 관심사다.
  // `exits`는 이름 문자열 배열을 유지한다 — 문 잠김·닫힘 상태를 노출하지 않고, 버튼을 눌러 막히면
  // 서버가 error{rule_rejected}로 답한다(OQ3). `shortDesc`는 2341방 중 2327방이 빈 문자열이라 싣지 않는다.
  // `occupants`는 본인을 포함한다 — 본인 제외는 클라이언트가 수행한다.
  //
  // `refresh`는 플레이어 조작 없이 같은 방 표시만 다시 보낸 스냅샷의 표지다 — 틱 처리(배회 몬스터 등장·
  // 퇴장, scavenge)가 바꾼 방을 점유자에게 다시 보낼 때만 `true`를 싣고, 이동·진입·처치 경로 스냅샷은
  // 싣지 않는다. 클라이언트는 이 표지가 있으면 방 목록은 교체하되 직전 조작의 일시 오류는 지우지 않는다.
  z.strictObject({
    type: z.literal('world:room'),
    roomId: z.int().min(0),
    name: z.string(),
    longDesc: z.string(),
    exits: z.array(z.string()),
    occupants: z.array(z.strictObject(occupantRefShape)),
    items: z.array(z.strictObject({ instanceId: z.string().min(1), name: z.string() })),
    creatures: z.array(
      z.strictObject({
        instanceId: z.string().min(1),
        name: z.string(),
        level: z.int().min(0),
      }),
    ),
    refresh: z.literal(true).optional(),
  }),
  // 방 입·퇴장 통지 — 같은 방의 다른 사람이 들어오거나 나갈 때 그 방에 있는 수신자에게 발생하는 델타.
  // roomId는 통지가 일어난 방(수신자가 지금 있는 방)이다.
  //
  // change는 여섯 변화의 판별 유니온이다:
  // - moved-out(이동 퇴장): 걸어서 또는 도망으로(`fled`) 이 방을 떠났다. direction은 원본 `%s`에 들어가는 출구 이름(ExitEdge.name)
  //   그대로이며 moved-out에만 있고 비어 있을 수 없다. fled는 도망(combat:flee)으로 떠났는지다 — 표시 문구만
  //   가르고 점유자 목록 갱신은 같다. 생산자가 빠뜨리지 않도록 필수이며 moved-out에만 있다(v19).
  // - moved-in(이동 도착): 다른 방에서 걸어서 이 방에 도착했다.
  // - entered(접속 진입): 접속하며 이 방에 나타났다.
  // - exited(세션 종료): 세션이 끝나 이 방에서 사라졌다. 원본이 알리지 않으므로 announce는 항상 false다.
  // - concealed(은신 시작): 같은 방에서 숨어에 성공해 관찰자에게 보이지 않게 됐다(v20, #247). 수신자의
  //   점유자 목록에서 뺀다. 원본은 목록 변화를 따로 알리지 않으므로 문장이 없고 announce는 항상 false다.
  // - revealed(은신 해제): 같은 방의 숨은 사람이 숨어 실패·해제 지점 명령·이동 은신 실패로 다시 보이게
  //   됐다(v20, #247). 목록에 없으면 추가한다. 문장이 없고 announce는 항상 false다.
  // arrived 성격(점유자 목록에 추가)은 moved-in·entered·revealed, departed 성격(목록에서 제거)은
  // moved-out·exited·concealed다.
  //
  // announce는 원본 문장을 출력할지 여부다. DM 투명 등의 억제는 이벤트를 막지 않고 announce만 false로
  // 만든다(목록 갱신은 일어난다). 단 은신(PHIDDN) 주체의 moved-in·entered·exited는 subject 이름이 새지 않도록
  // 다른 관찰자에게 이벤트 자체를 보내지 않는다(v20, #247). 출발(moved-out)은 원본대로 은신과 무관하게
  // 방송한다. 조합 규칙(방향 필수·exited·concealed·revealed 무음 — announce 리터럴 false)은 refine 없이
  // strictObject 판별 유니온이 파싱 단계에서 강제한다 — 다른 변화에 direction이 붙으면 strict가 거부한다.
  //
  // subject.kind는 G5 확장 판별자다 — 지금은 'player'뿐이고, 이후 'creature'를 추가할 수 있다.
  // subject.name은 world:room의 occupants[].name과 같은 출처를 쓴다.
  z.strictObject({
    type: z.literal('world:presence'),
    roomId: z.int().min(0),
    subject: z.strictObject({ kind: z.literal('player'), ...occupantRefShape }),
    change: z.discriminatedUnion('change', [
      z.strictObject({
        change: z.literal('moved-out'),
        direction: z.string().min(1),
        announce: z.boolean(),
        fled: z.boolean(),
      }),
      z.strictObject({ change: z.literal('moved-in'), announce: z.boolean() }),
      z.strictObject({ change: z.literal('entered'), announce: z.boolean() }),
      z.strictObject({ change: z.literal('exited'), announce: z.literal(false) }),
      z.strictObject({ change: z.literal('concealed'), announce: z.literal(false) }),
      z.strictObject({ change: z.literal('revealed'), announce: z.literal(false) }),
    ]),
  }),
  // 채팅 발화 통지 — ChannelDeliveryContext와 1:1 매핑(speaker→speakerCharacterId로 평탄화, speakerName은
  // 그대로). 인바운드 chat:message와 이름을 달리해(said vs message) 방향을 판별한다(D-E). channel은 채널 전달
  // 컨텍스트와 동일 열거, text·target 상한은 인바운드 chat 명령과 같은 값을 아웃바운드에도 적용한다.
  // speakerName은 서버가 전달 전에 해석한 발화 시점의 표시 이름이다 — 미해석 화자의 발화는 서버가 전달하지
  // 않으므로 빈 값은 프로토콜 위반으로 거부한다.
  z.strictObject({
    type: z.literal('chat:said'),
    channel: z.enum(['say', 'yell', 'broadcast', 'emote']),
    speakerCharacterId: z.string().min(1),
    speakerName: z.string().min(1),
    text: z.string().min(1).max(CHAT_TEXT_MAX),
    target: z.string().min(1).max(CHAT_TARGET_MAX).optional(),
  }),
  // 연마 성공 통지 — train()이 확정한 성장 결과 스냅샷을 본인에게 1회 발생시킨다(D-C 최소 상태 통지).
  // world:room 선례를 따라 correlationId를 싣지 않는다(상태 이벤트 — 거부만 error로 상관 키를 반향한다).
  // stats는 characterSchema.stats와 동일한 5-튜플이다 — 와이어 계약이라 길이 드리프트를 타입으로 막는다.
  // 나머지 numeric 필드도 characterSchema의 하한을 그대로 미러한다 — 클라(wsClient)가 인바운드
  // 프레임을 이 스키마로 safeParse하므로 형식적 일치가 아니라 실 입력 검증 접점이다.
  // prestige는 이번 연마의 승급 결과(무적·초인 전이 또는 일반 상승)다.
  z.strictObject({
    type: z.literal('progress:trained'),
    level: z.int().min(1),
    // 승급(무적·초인) 경로는 레벨을 올리지 않고 전이만 하므로 0이 유효하다.
    levelsGained: z.int().min(0),
    experience: z.int().min(0),
    gold: z.int().min(0),
    hpCurrent: z.int().min(0),
    mpCurrent: z.int().min(0),
    stats: wireStatsSchema,
    prestige: z.enum(['invincible', 'caretaker', 'none']),
  }),
  // 학습 성공 통지 — study()가 확정한 주문 습득 결과를 본인에게 1회 발생시킨다. progress:trained 선례대로
  // correlationId를 싣지 않는다(상태 이벤트 — 거부만 error로 상관 키를 반향한다).
  //
  // spells는 characterSchema.spells와 **같은 형태를 따로 선언한 것**이다 — 프로토콜은 schema/(영속·도메인)와
  // 별개 모듈이라 파생하지 않는다(transport-protocol.md). 그래서 형태 일치는 이 파일이 아니라 두 스키마를
  // 함께 import하는 교차 테스트(events.test.ts)가 보장한다. 이 주석만으로는 아무것도 강제되지 않는다.
  //
  // consumedObjectId는 study가 바꾸는 **두 번째 상태**다. progress:trained가 세운 원칙("그 연산이 실제로
  // 바꾸는 필드를 싣는다")을 따르면, 주문 비트만 싣고 사라진 비법서를 빼는 것은 자기 연산을 절반만
  // 보고하는 것이다. 특정 클라 소비자를 전제하지 않는다 — 인벤 패널(E12/E13)이 어떤 모양으로 오든
  // 이 근거는 유효하다. 다만 그 토픽이 인벤 변경 신호를 따로 세우면 경로가 둘이 되므로, 그때 어느 쪽을
  // 기준으로 삼을지 정해야 한다.
  //
  // spellName은 표시용 주문 이름이다. spellNo로 카탈로그를 찾으면 대개 파생되지만(spellByNo), 카탈로그는
  // 0~55만 담고 spellNo 값 범위는 [0,127]이라 카탈로그 밖 주문에서는 파생이 불가능하다. 서버가 실어 보낸다.
  z.strictObject({
    type: z.literal('progress:studied'),
    // 상한은 16바이트 = 128비트에서 파생한다(비트 f = 주문번호 f). 손으로 계산한 127을 적지 않는다.
    spellNo: z
      .int()
      .min(0)
      .max(SPELL_MASK_BYTES * 8 - 1),
    spellName: z.string().min(1),
    spells: z.array(z.int().min(0).max(255)).length(SPELL_MASK_BYTES),
    consumedObjectId: z.string().min(1),
  }),
  // 전투 라운드 결과 통지 — 한 번의 공격 라운드가 확정한 결과를 본인에게 1회 발생시킨다.
  // progress:trained 선례대로 correlationId를 싣지 않는다(상태 이벤트 — 거부만 error로 상관 키를 반향한다).
  //
  // 대상은 instanceId와 표시 이름을 함께 싣는다 — world:room의 items·creatures가 쓰는 것과 같은
  // 관용구다. 이름만으로는 짝지을 수 없다: 방에 같은 이름 몬스터가 여럿일 수 있고(명령이 ordinal을
  // 두는 이유가 그것이다), 그러면 클라이언트가 world:room 목록에서 어느 개체를 때렸는지 알 수 없다.
  // instanceId는 방별 monotonic 발급기(world/spawn.ts의 createInstanceIdAllocator)가 내주므로 사망·
  // 리스폰 뒤에도 재사용되지 않는다 — 프로세스 수명 동안 개체를 유일하게 가리킨다.
  // died가 true면 그 인스턴스는 **이미 방에서 제거된 뒤**다. 조회용 키가 아니라 "방금 지목했던 그
  // 개체" 식별자이므로, 클라이언트는 이것으로 자기 방 모델에서 정확히 그 개체를 지운다.
  //
  // top-level hit·damage·critical·fumble은 라운드 전체의 집계이고(다중공격 타격들의 합·OR),
  // attacks는 그 집계를 만든 개별 타격의 목록이다. 표시 계층이 타격별 문장을 쓰려면 목록이 필요하고,
  // 요약만 쓰려면 집계 필드로 충분하다 — 둘 다 싣는 이유다.
  // damage에 하한을 두지 않는다 — 서버 집계 결과를 그대로 싣고, 값 범위 해석은 전투 규칙이 담당한다.
  //
  // attacks 원소 6필드는 server/src/combat/resolveAttack.ts의 AttackDescriptor 7필드에서
  // specialAttack을 뺀 것이다(D11). 몬스터 특수공격 마커는 이슈 #99 담당이라 이 토픽의 와이어 계약에
  // 넣지 않는다 — 그때 필드를 추가하면 version bump 대상이다. strict라서 지금 실어 보내면 거부된다.
  //
  // progress:studied의 spells와 같은 상황이다 — 저쪽 형태를 **따로 선언한 것**이지 파생한 것이 아니다.
  // shared는 server를 import할 수 없어(의존 방향이 server → shared) 그 대응을 여기서 강제할 수 없다.
  // 강제는 반대편이 한다 — server/src/combat/attackDescriptorWire.test.ts가 두 타입을 함께 놓고
  // 컴파일 타임에 대조한다. 이 주석만으로는 아무것도 강제되지 않는다.
  z.strictObject({
    type: z.literal('combat:attacked'),
    targetInstanceId: z.string().min(1),
    targetName: z.string().min(1),
    hit: z.boolean(),
    damage: z.int(),
    critical: z.boolean(),
    fumble: z.boolean(),
    died: z.boolean(),
    attacks: z.array(wireAttackSchema),
  }),
  // 공격 관찰자 통지 — 플레이어 공격 명령이 게이트를 통과할 때마다 **공격자를 뺀** 같은 방 점유자
  // 전원에게 1건씩 발생시킨다. 공격자 본인은 combat:attacked(핸들러 반환)로 받으므로 타입으로 본인/
  // 관찰을 나눈다(D2 — combat:round 선례). 클라이언트가 매번 자기 id와 비교할 필요가 없다.
  // 빗맞음 공격도 보낸다(D4) — 포트 와이어에 "첫 교전" 판정이 없어, 매 공격을 알려 관찰자가 교전
  // 사실을 놓치지 않게 한다. 오라클(첫 교전만 알림)과의 의도된 divergence다.
  //
  // 대상 식별(targetInstanceId·targetName)과 top-level 집계(hit·damage·critical·died)·attacks는
  // combat:attacked와 같은 의미·같은 값이다. 다만 top-level fumble은 싣지 않는다 — 공격자 본인
  // 정보라서다. 타격별 fumble은 attacks[]에 그대로 남는다(원소 스키마를 combat:attacked와 공유한다).
  // 관찰자 문장 "무기를 떨어뜨렸습니다"는 원소의 weaponDropped가 대응한다. durabilityHit은 내구도를
  // 1 깎는 굴림 결과일 뿐 파손 신호가 아니다 — 오라클도 이 굴림을 방에 알리지 않는다.
  //
  // correlationId는 싣지 않는다 — 다른 사람이 일으킨 상태 통지라 수신자의 요청과 짝지을 것이 없다.
  // 공격자 이름은 방 뷰와 같은 이름 리졸버로 해석하며, 해석되지 않으면 서버가 이 통지를 생략한다.
  z.strictObject({
    type: z.literal('combat:observed'),
    attacker: z.strictObject({ characterId: z.string().min(1), name: z.string().min(1) }),
    targetInstanceId: z.string().min(1),
    targetName: z.string().min(1),
    hit: z.boolean(),
    damage: z.int(),
    critical: z.boolean(),
    died: z.boolean(),
    attacks: z.array(wireAttackSchema),
  }),
  // 선공 시작 통지 — 공격형 몬스터가 몬스터 tick에서 방의 플레이어 하나를 선공 표적으로 골라 적대를
  // 걸 때마다 1건 발생시킨다. 방 점유자 전원(표적 포함)에게 **같은 페이로드**를 보낸다 — combat:observed
  // 처럼 본인/관찰을 타입으로 나누지 않고, 클라이언트가 target.characterId를 자기 id와 비교해 문구
  // (당신을 공격 / 다른 이를 공격)를 고른다. 선공 tick에는 타격이 없으므로 결과 필드를 싣지 않는다 —
  // 실제 타격은 다음 행동 시각의 combat:round가 알린다.
  //
  // correlationId는 싣지 않는다 — 조작 응답이 아닌 tick 통지(상태 이벤트)다. 몬스터 식별은
  // instanceId·표시 이름, 표적 식별은 characterId·이름이다. 표적·몬스터 이름이 해석되지 않으면(빈
  // 문자열 포함) 서버가 이 통지를 생략한다.
  z.strictObject({
    type: z.literal('combat:aggro'),
    creature: z.strictObject({ instanceId: z.string().min(1), name: z.string().min(1) }),
    target: z.strictObject({ characterId: z.string().min(1), name: z.string().min(1) }),
  }),
  // 몬스터 tick 라운드 결과 통지 — 몬스터가 행동한 라운드마다 라운드 수신자(표적·반격자) 각자에게
  // 1건씩 발생시킨다. correlationId는 싣지 않는다(조작 응답이 아닌 tick 통지 — 상태 이벤트).
  //
  // 와이어 계약은 **수신자별 투영**이다 — 같은 라운드라도 수신자마다 값이 다르다. 서버 통지기가
  // 라운드 보고서의 표적 id·반격 목록으로 수신자마다 received·counter·youDied를 만든다.
  // - received: 수신자가 표적이 아니면(반격만 한 플레이어) null. 표적이면 몬스터 행동 — 근접은
  //   kind 'melee'(빗맞음은 hit false·damage 0, 사망 취소 상태 표적도 damage 0), 시전은 kind 'cast'에
  //   표적이 실제로 잃은 HP(피해 없는 시전은 0)만 싣는다.
  // - counter: 수신자가 이번 라운드에 반격을 굴리지 않았으면 null.
  // - monsterDied: 이번 라운드에 몬스터가 죽었는지. youDied: 수신자가 이번 라운드에 사망 seam을 거쳤는지.
  //
  // combat:attacked(플레이어 공격 명령에 대한 오프너 응답)와는 별개 이벤트다(D2) — 몬스터 쪽 라운드를
  // 한 메시지로 묶어 순서와 사망 표시를 맞춘다. 몬스터 식별은 combat:attacked와 같은 instanceId·표시
  // 이름 관용구이고, damage에 하한을 두지 않는 것도 combat:attacked 선례다(값 범위 해석은 전투 규칙).
  z.strictObject({
    type: z.literal('combat:round'),
    creatureInstanceId: z.string().min(1),
    creatureName: z.string().min(1),
    received: z.union([
      z.null(),
      z.strictObject({ kind: z.literal('melee'), ...strikeResultShape }),
      z.strictObject({ kind: z.literal('cast'), damage: z.int() }),
    ]),
    counter: z.strictObject(strikeResultShape).nullable(),
    monsterDied: z.boolean(),
    youDied: z.boolean(),
  }),
  // 금화 줍기 성공 통지 — item:get이 방 바닥의 금화를 주웠을 때 **본인에게만** 1회 발생시킨다(핸들러
  // 반환). name은 주운 금화의 표시 이름, amount는 더한 금액, gold는 더한 뒤 소지금 스냅샷이다 —
  // progress:trained의 "그 연산이 바꾼 필드를 싣는다" 원칙을 따른다(#196 D10). gold 하한은
  // characterSchema.gold(z.int().min(0))를 미러한다.
  // correlationId는 싣지 않는다 — 상태 이벤트라 거부만 error로 상관 키를 반향한다(spec §3.4).
  z.strictObject({
    type: z.literal('item:gotGold'),
    name: z.string(),
    amount: z.int().min(0),
    gold: z.int().min(0),
  }),
  // 줍기 관찰자 통지 — 같은 방의 **본인을 뺀** 점유자 전원에게 1건씩 발생시킨다(sendToRoom 본인 제외).
  // 본인은 item:gotGold로 받으므로 타입으로 본인/관찰을 나눈다(combat:observed 선례). actor는
  // world:presence·world:room과 같은 occupantRefShape다. 방 목록 변화는 함께 오는 world:room이 알린다.
  // correlationId는 싣지 않는다 — 다른 사람이 일으킨 상태 통지라 수신자의 요청과 짝지을 것이 없다.
  // 행위자 이름이 해석되지 않으면 서버가 이 통지를 생략한다.
  z.strictObject({
    type: z.literal('item:observed'),
    actor: z.strictObject(occupantRefShape),
    itemName: z.string(),
  }),
  // 숨어 결과 통지 — world:hide 명령의 결과로 **본인에게만** 1회 발생한다(핸들러 반환). succeeded는 은신
  // 굴림 성공 여부다(원본 command5.c hide 자기 은신 분기). 상태 이벤트라 correlationId를 싣지 않는다 —
  // 대기 중 거부는 이 이벤트가 아니라 error{rule_rejected}다. 관찰자 목록 변화는 world:presence
  // concealed·revealed가 따로 알린다.
  z.strictObject({
    type: z.literal('world:hid'),
    succeeded: z.boolean(),
  }),
  // 숨어 관찰자 통지 — 같은 방의 **본인을 뺀** 점유자 전원에게 1건씩 발생한다(item:observed 선례). 원본은
  // 성공해도 방에 알린다(D3). actor는 occupantRefShape이고 succeeded는 world:hid와 같다. 문장 전용이라
  // 점유자 목록은 건드리지 않는다(목록 델타는 world:presence가 단일 출처). correlationId는 싣지 않는다.
  z.strictObject({
    type: z.literal('world:hideObserved'),
    actor: z.strictObject(occupantRefShape),
    succeeded: z.boolean(),
  }),
  // 이동 은신 실패 통지 — 숨은 채 이동하다 은신 유지 굴림에 실패해(lost-roll) 은신이 풀렸을 때만 **이동하는
  // 본인에게** 발생한다(원본 command2.c move 은신 분기의 실패 문구). 은신 이동 자격이 없어 굴림 없이 풀리는
  // 경우(lost-ineligible)는 원본에 문구가 없어 보내지 않는다. 원본 문구에 인자가 없어 필드가 없다. 이동
  // 결과(world:room)나 거부(error)보다 먼저 반환 배열에 실린다.
  z.strictObject({
    type: z.literal('world:stealthFailed'),
  }),
  // 일반 아이템 줍기 성공 통지 — item:get이 방 바닥의 일반 아이템(금화 밖)을 주웠을 때 **본인에게만**
  // 1회 발생시킨다. 본인 문구 전용이라 itemName만 싣는다 — 인벤 상태 변화는 뒤이어 오는 inventory:added가,
  // 방 바닥 변화는 world:room이 알린다(spec §3.5 G7 순서: item:got → inventory:added → world:room).
  // 관찰자는 기존 item:observed를 받는다. correlationId는 싣지 않는다(item:gotGold 선례 — 상태 이벤트).
  z.strictObject({
    type: z.literal('item:got'),
    itemName: z.string(),
  }),
  // 소지품 스냅샷 — 착용품을 포함한 본인 인벤 전체(spec §3.5). reason으로 발생 경로를 가른다.
  // - entry: 신규 진입·재연결 때 world:room 다음에 1회 보내는 상태 동기화. 이벤트 로그에 쓰지 않는다(D12).
  // - list: inventory:list 명령 응답. 클라가 "소지품: …" 문구를 쓴다.
  // 델타가 아니라 스냅샷이라 놓친 inventory:added가 있어도 다음 스냅샷에서 수렴한다(world:room 선례).
  // correlationId는 싣지 않는다 — 상태 이벤트라 거부만 error로 상관 키를 반향한다.
  z.strictObject({
    type: z.literal('inventory:snapshot'),
    reason: z.enum(['entry', 'list']),
    items: z.array(inventoryItemViewSchema),
  }),
  // 소지품 추가 델타 — 본인 인벤에 아이템 하나가 들어왔을 때 발생시킨다(줍기, 후속 B의 꺼내기 등).
  // 제거 델타(inventory:removed)는 B에서 추가한다(spec D11). correlationId는 싣지 않는다(상태 이벤트).
  // index는 삽입한 뒤 라이브 인벤 배열에서 그 아이템의 위치다 — inventory:snapshot.items[]와 같은 좌표계라
  // 클라가 같은 위치에 끼워 넣으면 서버 배열과 같은 순서가 된다.
  z.strictObject({
    type: z.literal('inventory:added'),
    item: inventoryItemViewSchema,
    index: z.int().min(0),
  }),
  // 도망 결과 — combat:flee 명령이 출구 판정까지 간 경우 **본인에게만** 1회 발생시킨다(핸들러 반환).
  // 비전투 등 명령 전제가 틀린 거부는 이 이벤트가 아니라 error{rule_rejected}다.
  // 자동 도주 경로(#198)도 같은 이벤트를 낸다 — 몬스터 근접 명중 뒤 도망수치·공포 판정이 도망하면 연결 계층이
  // 명령과 같은 실행 코어의 결과를 아래 응답 순서 그대로 본인에게 push한다(D3). 자동임을 표시하는 필드는 두지
  // 않는다(D11 — 클라이언트 분류도 명령 경로와 같다). 자동 경로의 실행 실패는 이벤트 없이 서버 로그로만 남는다.
  // outcome은 kind 판별 유니언이다(오라클 command7.c flee() 문구에 대응 — 표시는 클라 describeEvent 담당).
  // - fled: 도망 성공. direction은 떠난 출구 이름(ExitEdge.name)이다.
  // - failed: 후보 출구가 없거나 모든 굴림이 실패해 그 자리에 남았다("겁에 질려 다리가 떨어지지 않습니다").
  // - bounced: 출구는 정했지만 대상 방(지도 없음·레벨 제한·정원)에 막혀 되돌아왔다. reason은 표시 문구다.
  // expLost는 이번 도망으로 잃은 경험치(팔라딘 level>20)다. bounced여도 손실은 유지된다.
  // 응답 순서: fled는 combat:flee → (잃었으면) character:stats → 도착 방 world:room,
  // failed·bounced는 combat:flee → (잃었으면) character:stats다.
  // correlationId는 싣지 않는다 — 상태 이벤트라 거부만 error로 상관 키를 반향한다(combat:attacked 선례).
  z.strictObject({
    type: z.literal('combat:flee'),
    outcome: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('fled'), direction: z.string().min(1) }),
      z.strictObject({ kind: z.literal('failed') }),
      z.strictObject({ kind: z.literal('bounced'), reason: z.string().min(1) }),
    ]),
    expLost: z.int().min(0),
  }),
  // 잠력격발 본인 결과 — combat:upDmg 명령이 성공 굴림까지 간 경우 **본인에게만** 1회 발생시킨다(핸들러
  // 반환). succeeded는 굴림 성공 여부다(오라클 command9.c up_dmg). 자격·사용 중·대기 거부는 이 이벤트가
  // 아니라 error{rule_rejected}다. 성공 시 늘어난 최대치·회복된 현재치는 뒤이어 오는 character:stats가
  // 알린다. 상태 이벤트라 correlationId를 싣지 않는다(world:hid 선례).
  z.strictObject({
    type: z.literal('combat:upDmgResult'),
    succeeded: z.boolean(),
  }),
  // 잠력격발 관찰자 통지 — 같은 방의 **본인을 뺀** 점유자 전원에게 1건씩 발생한다(world:hideObserved 선례).
  // actor는 occupantRefShape이고 succeeded는 combat:upDmgResult와 같다. 문장 전용이며 correlationId는 싣지
  // 않는다.
  z.strictObject({
    type: z.literal('combat:upDmgObserved'),
    actor: z.strictObject(occupantRefShape),
    succeeded: z.boolean(),
  }),
  // 잠력격발 만료 통지 — 만료 정리 루틴이 효과를 정리했을 때 **본인에게만** 1회 발생한다(오라클 "당신의
  // 기가 빠져나갑니다."). 원본 문구에 인자가 없어 필드가 없다. 기본 최대치로 돌아간 값은 뒤이어 오는
  // character:stats가 알린다. 상태 이벤트라 correlationId를 싣지 않는다.
  z.strictObject({
    type: z.literal('combat:upDmgExpired'),
  }),
  // 주문 시전 본인 결과 — progress:cast가 시전 판정까지 간 경우 **본인에게만** 1회 발생시킨다(핸들러 반환).
  // outcome으로 결과 형태를 가른다(오라클 magic1.c 문구에 대응 — 표시는 클라 describeEvent 담당).
  // - hit: 몬스터 대상 시전. targetName은 대상 표시 이름, damage는 준 피해, killed는 이번 시전으로 처치했는지.
  // - self: 자기대상 시전. damage는 준 피해, clampedToOne은 HP가 1에서 멈췄는지(자기대상은 사망이 없다).
  // - failed: 주문 실패(magic8.c spell_fail). mage-only: 도술사 전용 주문(tier5)을 다른 클래스가 시전.
  // - restored: 지원 주문(회복·치유) 성공. target은 자기·플레이어·방 전체, effect는 supportEffectSchema다.
  //   지원 주문의 spell_fail도 failed를 그대로 쓴다.
  // damage에 하한을 두지 않는 것은 combat:attacked 선례다(값 범위 해석은 주문 규칙).
  // 같은 type 리터럴을 공유하는 outcome별 strictObject를 outcome 판별 유니언으로 묶어 바깥 type 유니언에
  // 중첩한다 — outcome에 속하지 않는 필드는 strict가 거부한다.
  // correlationId는 싣지 않는다 — 상태 이벤트라 거부만 error로 상관 키를 반향한다(combat:attacked 선례).
  z.discriminatedUnion('outcome', [
    z.strictObject({
      type: z.literal('magic:cast'),
      outcome: z.literal('hit'),
      spellName: z.string().min(1),
      targetName: z.string().min(1),
      damage: z.int(),
      killed: z.boolean(),
    }),
    z.strictObject({
      type: z.literal('magic:cast'),
      outcome: z.literal('self'),
      spellName: z.string().min(1),
      damage: z.int(),
      clampedToOne: z.boolean(),
    }),
    z.strictObject({
      type: z.literal('magic:cast'),
      outcome: z.literal('failed'),
      spellName: z.string().min(1),
    }),
    z.strictObject({
      type: z.literal('magic:cast'),
      outcome: z.literal('mage-only'),
      spellName: z.string().min(1),
    }),
    z.strictObject({
      type: z.literal('magic:cast'),
      outcome: z.literal('restored'),
      spellName: z.string().min(1),
      target: supportTargetSchema,
      effect: supportEffectSchema,
    }),
    // - debuffed: 디버프 주문이 몬스터 대상에 걸렸거나(resisted:false) 대상이 반탄했다(resisted:true).
    //   반탄은 공포(MPERMT 면역)·이혼대법(레벨·MNOCHA)에만 있어 그 밖 effect의 resisted:true는 거부한다.
    //   백치술 손실량은 싣지 않는다 — 오라클은 손실량을 대상에게만 출력한다(magic7.c:508-517).
    //   디버프의 spell_fail은 기존 failed를 그대로 쓴다.
    z
      .strictObject({
        type: z.literal('magic:cast'),
        outcome: z.literal('debuffed'),
        spellName: z.string().min(1),
        targetName: z.string().min(1),
        effect: debuffEffectKindSchema,
        resisted: z.boolean(),
      })
      .refine((e) => !e.resisted || e.effect === 'fear' || e.effect === 'charm', {
        path: ['resisted'],
        message: 'resisted:true는 effect가 fear·charm일 때만 허용한다',
      }),
  ]),
  // 지원 주문 대상 통지 — 타인 시전의 대상, 그리고 전회복에서 시전자를 뺀 방 안 플레이어 각자에게 1건씩
  // 발생시킨다. actor는 시전자(occupantRefShape), effect는 magic:cast restored와 같은 supportEffectSchema다.
  // correlationId는 싣지 않는다 — 다른 사람이 일으킨 상태 통지라 수신자의 요청과 짝지을 것이 없다.
  z.strictObject({
    type: z.literal('magic:received'),
    actor: z.strictObject(occupantRefShape),
    spellName: z.string().min(1),
    effect: supportEffectSchema,
  }),
  // 주문 시전 관찰자 통지 — 같은 방의 **본인을 뺀** 점유자 전원에게 1건씩 발생시킨다(item:observed 선례).
  // hit·self 결과에만 보낸다 — failed·mage-only는 오라클도 시전자에게만 출력한다. actor는 occupantRefShape다.
  // 지원 주문은 restored 결과 중 자기 시전·타인 시전에만 보낸다(전회복은 magic:received가 대신한다).
  // target은 세 형태만 허용한다.
  // - {kind:'self'}: 자기대상. killed를 싣지 않는다(HP 1에서 멈춰 사망이 없다).
  // - {kind:'creature', name}: 몬스터 대상. killed 필수.
  // - {kind:'player', name}: 지원 주문의 타인 시전 대상. killed를 싣지 않는다(회복·치유라 사망이 없다).
  // killed의 유무가 바깥 객체 필드라 target.kind만으로는 판별 유니언을 만들 수 없다 — Zod 4의 바깥 type
  // discriminatedUnion은 같은 type 리터럴을 가진 두 strictObject(또는 plain union)를 멤버로 받지 않는다.
  // 그래서 target만 kind 판별 유니언으로 두고, "creature이면 killed 필수, self·player이면 killed 금지"는 refine으로
  // 강제한다. 추론 타입은 killed?: boolean으로 느슨하므로, 정확한 판별 타입 MagicObservedEvent와 같은 판정을
  // 쓰는 타입 가드 isWellFormedMagicObserved를 함께 export한다(파일 끝).
  // correlationId는 싣지 않는다 — 다른 사람이 일으킨 상태 통지라 수신자의 요청과 짝지을 것이 없다.
  z
    .strictObject({
      type: z.literal('magic:observed'),
      actor: z.strictObject(occupantRefShape),
      spellName: z.string().min(1),
      target: z.discriminatedUnion('kind', [
        selfTargetSchema,
        z.strictObject({ kind: z.literal('creature'), name: z.string().min(1) }),
        playerTargetSchema,
      ]),
      killed: z.boolean().optional(),
    })
    .refine(hasConsistentKilled, {
      path: ['killed'],
      message: 'killed는 target.kind가 creature일 때만 필수이고 self·player일 때는 금지한다',
    }),
  // 디버프 시전 관찰자 통지 — 같은 방의 본인을 뺀 점유자 전원에게 1건씩 발생시킨다. 디버프 적용 전부와
  // 이혼대법 반탄에만 보낸다(D11 — 공포 반탄·spell_fail은 오라클도 시전자에게만 출력한다). 그래서 resisted:true는
  // charm만 허용한다. magic:observed의 creature·killed refine을 건드리지 않으려고 별도 이벤트로 둔다(D11).
  // correlationId는 싣지 않는다 — 다른 사람이 일으킨 상태 통지라 수신자의 요청과 짝지을 것이 없다.
  z
    .strictObject({
      type: z.literal('magic:debuffObserved'),
      actor: z.strictObject(occupantRefShape),
      spellName: z.string().min(1),
      effect: debuffEffectKindSchema,
      targetName: z.string().min(1),
      resisted: z.boolean(),
    })
    .refine((e) => !e.resisted || e.effect === 'charm', {
      path: ['resisted'],
      message: 'resisted:true는 effect가 charm일 때만 허용한다',
    }),
  // 스탯 스냅샷 통지 — 전투·회복으로 바뀐 자원과 성장 수치를 본인에게 발생시킨다. 델타가 아니라 스냅샷이라
  // 놓친 이벤트가 있어도 다음 통지에서 상태가 수렴한다(world:room 선례).
  // progress:trained 선례대로 correlationId를 싣지 않는다(상태 이벤트).
  //
  // hpCurrent·mpCurrent·experience·level은 characterSchema에 대응 필드가 있어 그 하한을 미러한다 —
  // 클라(wsClient)가 인바운드 프레임을 이 스키마로 safeParse하므로 형식적 일치가 아니라 실 입력 검증
  // 접점이다. level 하한 1은 progress:trained와 같다.
  //
  // hpMax·mpMax는 characterSchema에 없다 — 저장하지 않고 stats/derived.ts의 computeHpMax·computeMpMax로
  // 매번 파생하는 값이라(compute-on-read), 미러할 대응 필드가 없어 자원 하한 0만 둔다. 그래서 hpMax 0이
  // 형식상 통과한다 — 살아 있는 캐릭터에서는 나타나지 않는 값이고, 값 범위 해석은 성장 규칙이 담당한다.
  // hpCurrent ≤ hpMax 같은 교차 필드 불변식도 두지 않는다(progress:trained와 같은 결).
  //
  // 능력치(stats 5-튜플)·금화(gold)는 characterSchema.stats·gold를 그대로 미러한다(v17). 클라 스탯 패널이
  // 이 이벤트 하나만 보고 수렴하도록 출처를 모은 것이다 — progress:trained·item:gotGold에서 따로 조립하면
  // 출처가 여럿으로 갈리고 진입 직후 값이 없다.
  z.strictObject({
    type: z.literal('character:stats'),
    hpCurrent: z.int().min(0),
    hpMax: z.int().min(0),
    mpCurrent: z.int().min(0),
    mpMax: z.int().min(0),
    experience: z.int().min(0),
    level: z.int().min(1),
    stats: wireStatsSchema,
    gold: z.int().min(0),
  }),
  // 설정 목록 — character:setOption 성공 시 **본인에게만** 1회 발생시킨다(핸들러 반환). 원본 flag_list()의
  // 투영이고 지금은 도망수치만 싣는다(D8). wimpy는 해석된 임계값(2 이상 정수), 꺼짐은 null이다.
  // 상태 이벤트라 correlationId를 싣지 않는다(도망 결과 이벤트 선례).
  z.strictObject({
    type: z.literal('character:options'),
    wimpy: z.int().min(2).nullable(),
  }),
  // 해제 결과 — character:clearOption이 본인에게만 1회 발생시킨다. 원본 clear()는 이전 상태를 보지 않아
  // 이미 꺼진 키를 해제해도 같은 결과다. 상태 이벤트라 correlationId를 싣지 않는다.
  z.strictObject({
    type: z.literal('character:optionCleared'),
    option: optionKeySchema,
  }),
])

export type ErrorCode = z.infer<typeof errorCodeSchema>
export type ServerEvent = z.infer<typeof serverEventSchema>
export type InventoryItemView = z.infer<typeof inventoryItemViewSchema>
export type SupportEffect = z.infer<typeof supportEffectSchema>
export type SupportTarget = z.infer<typeof supportTargetSchema>
export type DebuffEffectKind = z.infer<typeof debuffEffectKindSchema>

/**
 * 서버 이벤트에서 판별자 `type`만 뺀 페이로드 타입.
 *
 * `T`에 대해 분배 조건부 타입이다. 단일 리터럴이면 그 이벤트의 페이로드가 되고, 복수 리터럴 유니온이면
 * 각 이벤트 페이로드의 유니온이 된다(공통 필드만 가진 타입으로 뭉개지지 않아 각 멤버의 필수 필드가 보존된다).
 * 판별자를 유지하는 `Extract<ServerEvent, { type: T }>` 형태는 이 별칭의 대상이 아니다.
 */
export type ServerEventPayload<T extends ServerEvent['type']> = T extends ServerEvent['type']
  ? Omit<Extract<ServerEvent, { type: T }>, 'type'>
  : never

type WireMagicObserved = Extract<ServerEvent, { type: 'magic:observed' }>

/**
 * magic:observed의 정확한 판별 타입 — 스키마 추론 타입(killed?: boolean)을 target.kind별로 좁힌 형태다.
 * self·player 분기는 killed가 없고(never), creature 분기는 killed가 필수다. 스키마 refine이 이 불변식을 강제하므로
 * 와이어를 통과한 값은 isWellFormedMagicObserved로 이 타입으로 좁힐 수 있다.
 */
export type MagicObservedEvent = Omit<WireMagicObserved, 'target' | 'killed'> &
  (
    | { target: { kind: 'self' }; killed?: never }
    | { target: { kind: 'creature'; name: string }; killed: boolean }
    | { target: { kind: 'player'; name: string }; killed?: never }
  )

/** magic:observed 스키마 refine과 타입 가드가 공유하는 판정 — killed는 creature일 때만, 그리고 반드시 있다. */
function hasConsistentKilled(event: {
  readonly target: { readonly kind: 'self' | 'creature' | 'player' }
  readonly killed?: boolean | undefined
}): boolean {
  return (event.target.kind === 'creature') === (event.killed !== undefined)
}

/** 스키마 추론 magic:observed 값을 정확한 판별 타입 MagicObservedEvent로 좁힌다(스키마 refine과 같은 판정). */
export function isWellFormedMagicObserved(event: WireMagicObserved): event is MagicObservedEvent {
  return hasConsistentKilled(event)
}
