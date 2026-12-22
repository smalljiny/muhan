import { z } from 'zod'
import { freeTextPayloadSchema } from './payloads.js'
import * as chatEvents from './chatEvents.js'
import { characterSummarySchema, promptKindSchema, promptOptionSchema } from './session.js'
import { occupantRefShape } from './occupantRef.js'
import {
  buffEffectKindSchema,
  debuffEffectKindSchema,
  isWellFormedMagicObserved,
  magicBuffObservedEventSchema,
  magicBuffReceivedEventSchema,
  magicCastEventSchema,
  magicDebuffObservedEventSchema,
  magicObservedEventSchema,
  magicReceivedEventSchema,
  type BuffEffectKind,
  type DebuffEffectKind,
  type MagicObservedEvent,
  type SupportEffect,
  type SupportTarget,
} from './magicEvents.js'
import {
  inventoryRemovedEventSchema,
  itemDroppedEventSchema,
  itemDroppedGoldEventSchema,
  itemGotAllEventSchema,
  itemObservedEventSchema,
  itemPutEventSchema,
  itemTakenEventSchema,
} from './itemEvents.js'
import { inventoryItemViewSchema } from './inventoryItemView.js'
import * as giveEvents from './giveEvents.js'
import {
  inventoryUpdatedEventSchema,
  itemBouncedEventSchema,
  itemBurnedEventSchema,
  itemEquippedEventSchema,
  itemUnequippedEventSchema,
} from './equipEvents.js'
import * as incinerateEvents from './incinerateEvents.js'
import * as tradeEvents from './tradeEvents.js'
import * as talkEvents from './talkEvents.js'
import { itemConsumedEventSchema } from './itemUseEvents.js'
import { doorObservedEventSchema, doorResultEventSchema } from './doorEvents.js'
import { fellEventSchema, fellObservedEventSchema } from './fallEvents.js'
import * as searchTrackEvents from './searchTrackEvents.js'
import * as peekStealEvents from './peekStealEvents.js'
import {
  preparedEventSchema,
  prepareObservedEventSchema,
  recalledEventSchema,
  recallObservedEventSchema,
} from './movementEvents.js'
import * as accountEvents from './accountEvents.js'
import * as skillEvents from './skillEvents.js'
import * as classChangeEvents from './classChangeEvents.js'
import * as titleDescriptionEvents from './titleDescriptionEvents.js'
import * as aliasEvents from './aliasEvents.js'
import * as mailEvents from './mailEvents.js'
import * as groupEvents from './groupEvents.js'
import * as familyEvents from './familyEvents.js'
import * as marriageEvents from './marriageEvents.js'
import * as questEvents from './questEvents.js'
import * as boardEvents from './boardEvents.js'
import * as forgeEvents from './forgeEvents.js'
import * as renameRememberEvents from './renameRememberEvents.js'
import * as memoEvents from './memoEvents.js'
import * as statUpgradeEvents from './statUpgradeEvents.js'
import * as fingerEvents from './fingerEvents.js'
import * as voteEvents from './voteEvents.js'
import {
  pvpAttackedEventSchema,
  pvpObservedEventSchema,
  pvpReceivedEventSchema,
} from './pvpEvents.js'
import {
  magicDebuffReceivedEventSchema,
  magicPvpObservedEventSchema,
  magicPvpReceivedEventSchema,
} from './pvpMagicEvents.js'
// 타격 원소 스키마는 순환 import를 피하려 wireAttack.ts에 두고 여기서 다시 export한다(pvp-gate-opening P1).
import { wireAttackSchema } from './wireAttack.js'
import {
  shopListEventSchema,
  shopObservedEventSchema,
  shopResultEventSchema,
} from './shopEvents.js'
import {
  bankListEventSchema,
  bankObservedEventSchema,
  bankResultEventSchema,
} from './bankEvents.js'
import {
  merchantListEventSchema,
  merchantObservedEventSchema,
  merchantResultEventSchema,
} from './merchantEvents.js'
import { infoObservedEventSchema, infoResultEventSchema } from './infoEvents.js'
import { roomViewShape } from './roomView.js'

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
 * 투명 해제 원인(#229) — world:unveiled의 cause. 오라클 해제 지점(공격 주문 offensive_spell, 디버프 4종, 근접 공격)
 * 마다 방·본인 원문이 달라 클라이언트가 이 값으로 문구를 고른다. 지원·이혼대법·백치술·버프는 해제하지 않는다.
 */
export const unveilCauseSchema = z.enum([
  'offensive',
  'befuddle',
  'blind',
  'fear',
  'silence',
  'attack',
  // 직업 전투 기술(기습·교란·맹공·차기)·훔쳐 — 근접 공격과 달리 "드러납니다" 시제다(melee-attack-skills D9).
  'skill',
  // 직업 대기 공유 기술(혈도봉쇄·독살포·방혼술·흡성대법) — "나타나기 시작합니다" 문구다(turn-cooldown-skills D11).
  'turnCooldown',
])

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
  //
  // `obscured`('dark'|'blind')는 어둠·실명으로 방을 볼 수 없다는 표지다 — 있으면 서버가 내용 필드를
  // 비우고 클라이언트는 원문 문구만 그린다.
  z.strictObject({
    type: z.literal('world:room'),
    ...roomViewShape,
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
  // 채팅 발화·외침 전파·이야기·듣기거부 통지 — 규칙은 chatEvents.ts 머리말이 담당한다.
  chatEvents.chatSaidEventSchema,
  chatEvents.chatYellEchoedEventSchema,
  chatEvents.chatTellSentEventSchema,
  chatEvents.chatToldEventSchema,
  chatEvents.chatIgnoreListEventSchema,
  chatEvents.chatIgnoreChangedEventSchema,
  chatEvents.chatActedEventSchema,
  chatEvents.chatNoticeEventSchema,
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
  // 전수 결과 통지 세 종 — 원본 teach(magic1.c:236-245)는 성공 시 세 수신자에게 서로 다른 문장을 보낸다.
  // 수신자별로 variant를 나눈다(teach-command D2): 한 variant에 역할 필드를 두면 수신자마다 필요한 필드
  // (대상의 spells)가 달라 strict 스키마가 느슨해진다. 셋 다 상태 이벤트라 correlationId를 싣지 않는다
  // (progress:studied 선례 — 거부만 error가 상관 키를 반향한다). spellNo 상한은 progress:studied와 같이
  // SPELL_MASK_BYTES에서 파생한다. 이 파일 안에 인라인으로 두는 이유는 SPELL_MASK_BYTES가 비공개 상수라
  // 별도 모듈로 빼면 순환 import가 생기기 때문이다.
  //
  // 시전자 통지 — 원본 magic1.c:241 `print(fd, …)`. 누구에게 어떤 주문을 전수했는지 싣는다.
  z.strictObject({
    type: z.literal('progress:taught'),
    targetName: z.string().min(1),
    spellNo: z
      .int()
      .min(0)
      .max(SPELL_MASK_BYTES * 8 - 1),
    spellName: z.string().min(1),
  }),
  // 대상 통지 — 원본 magic1.c:238 `print(crt_ptr->fd, …)`. spells는 전수 후 대상 주문 지식 비트마스크
  // 전체다(teach-command D7, progress:studied 선례). 형태는 characterSchema.spells와 같은 형태를 따로
  // 선언한 것이고, 일치는 교차 테스트(events.test.ts)가 강제한다. 현재 클라는 이 필드를 읽지 않는다.
  // teacherName이 null이면 시전자가 대상에게 투명하다(PINVIS, 대상 PDINVI 없음)는 뜻이다 — 원본 `%M`이
  // "누군가"로 가리는 규칙(io.c print)이고, 클라는 주어를 `누군가가`로 쓴다(magic:received actor null 선례, #229 D20).
  z.strictObject({
    type: z.literal('progress:learned'),
    teacherName: z.string().min(1).nullable(),
    spellNo: z
      .int()
      .min(0)
      .max(SPELL_MASK_BYTES * 8 - 1),
    spellName: z.string().min(1),
    spells: z.array(z.int().min(0).max(255)).length(SPELL_MASK_BYTES),
  }),
  // 관찰자 통지 — 원본 magic1.c:244 `broadcast_rom2`. 같은 방에서 시전자·대상을 뺀 사람이 받는다.
  // 관찰 문장에 주문 번호가 필요 없어 spellNo를 싣지 않는다.
  z.strictObject({
    type: z.literal('progress:teachObserved'),
    teacherName: z.string().min(1),
    targetName: z.string().min(1),
    spellName: z.string().min(1),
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
  itemObservedEventSchema,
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
  // 검색·추적 본인 결과·관찰자 통지(#344) — 수신 범위·투명 행위자 생략 규칙은 searchTrackEvents.ts 머리말이 담당한다.
  searchTrackEvents.worldSearchedEventSchema,
  searchTrackEvents.worldSearchObservedEventSchema,
  searchTrackEvents.worldTrackedEventSchema,
  searchTrackEvents.worldTrackObservedEventSchema,
  // 엿봐·훔쳐 본인 결과·대상 통지·관찰자 통지(#344) — 수신 범위·투명 행위자 생략 규칙은 peekStealEvents.ts 머리말이 담당한다.
  peekStealEvents.worldPeekedEventSchema,
  peekStealEvents.worldPeekNoticedEventSchema,
  peekStealEvents.worldPeekObservedEventSchema,
  peekStealEvents.worldStoleEventSchema,
  peekStealEvents.worldStealNoticedEventSchema,
  peekStealEvents.worldStealObservedEventSchema,
  // 문 명령 결과(본인)·관찰자 통지(v31, #272) — 수신 범위·투명 행위자 생략 규칙은 doorEvents.ts 머리말이 담당한다.
  doorResultEventSchema,
  doorObservedEventSchema,
  // 등반 낙상 본인·관찰자 통지(v40) — 수신 범위·투명 행위자 생략 규칙은 fallEvents.ts 머리말이 담당한다.
  fellEventSchema,
  fellObservedEventSchema,
  // PvP 공격자 본인·피해자·관찰자 통지(v41) — 수신 범위·투명 공격자 처리는 pvpEvents.ts 머리말이 담당한다.
  pvpAttackedEventSchema,
  pvpReceivedEventSchema,
  pvpObservedEventSchema,
  // 공격 주문 피해자·관찰자, 디버프 피해자 통지(v44) — 수신 범위·투명 시전자 처리는 pvpMagicEvents.ts 머리말이 담당한다.
  magicPvpReceivedEventSchema,
  magicPvpObservedEventSchema,
  magicDebuffReceivedEventSchema,
  // 상점 품목·본인 결과·관찰자 통지(v32, shop-commands D2) — 수신 범위·refine 규칙은 shopEvents.ts 머리말이 담당한다.
  shopListEventSchema,
  shopResultEventSchema,
  shopObservedEventSchema,
  // 은행 보관물·본인 결과·관찰자 통지(v42, bank-command-wiring D2) — 수신 범위는 bankEvents.ts 머리말이 담당한다.
  bankListEventSchema,
  bankResultEventSchema,
  bankObservedEventSchema,
  // 귀환·경계 본인·관찰자 통지(v45, movement-command-extensions D10) — 수신 범위는 movementEvents.ts 머리말이 담당한다.
  recalledEventSchema,
  recallObservedEventSchema,
  preparedEventSchema,
  prepareObservedEventSchema,
  // 설정 목록·해제·설정 결과, 작별, 저장 완료(v46) — 규칙은 accountEvents.ts 머리말이 담당한다.
  accountEvents.characterOptionsEventSchema,
  accountEvents.characterOptionClearedEventSchema,
  accountEvents.characterOptionSetEventSchema,
  accountEvents.sessionFarewellEventSchema,
  accountEvents.characterSavedEventSchema,
  // 줄임말 표(command-aliases D4) — 규칙은 aliasEvents.ts 머리말이 담당한다.
  aliasEvents.aliasTableEventSchema,
  // 자기 강화 기술 본인 결과·관찰자·만료 통지(v48, class-self-buff-skills D14) — 규칙은 skillEvents.ts 머리말이 담당한다.
  skillEvents.selfBuffResultEventSchema,
  skillEvents.selfBuffObservedEventSchema,
  skillEvents.selfBuffExpiredEventSchema,
  // 직업 전투 기술 본인 결과·사람 피해자·관찰자 통지(v51, melee-attack-skills D15) — 규칙은 skillEvents.ts 머리말.
  skillEvents.meleeSkillResultEventSchema,
  skillEvents.meleeSkillReceivedEventSchema,
  skillEvents.meleeSkillObservedEventSchema,
  skillEvents.turnCooldownSkillResultEventSchema,
  skillEvents.turnCooldownSkillObservedEventSchema,
  // 몬스터 상점 선택 목록·본인 구입 결과·관찰자 통지(v34, monster-shop-purchase D3) — 수신 범위는
  // merchantEvents.ts 머리말이 담당한다.
  merchantListEventSchema,
  merchantResultEventSchema,
  merchantObservedEventSchema,
  // 정보 명령 결과(info-compare-status-time §3.3) — action 판별 유니온, 수신 범위는 infoEvents.ts 머리말이 담당한다.
  infoResultEventSchema,
  infoObservedEventSchema,
  // 투명 해제 통지(#229) — 투명(PINVIS)한 플레이어가 공격 주문·디버프 4종·근접 공격으로 투명이 풀린 순간 그
  // 방 점유자 전원(본인 포함)에게 1건씩 발생한다. 본인 몫은 시전·공격 핸들러 응답 배열의 첫 이벤트로 가고, 방
  // 송신은 본인을 제외한 점유자에게 간다(중복 수신 없음). 해제 지점별 원문이 달라 cause로 가른다(offensive는 공격 주문,
  // befuddle·blind·fear·silence는 디버프, attack은 근접 공격). 본인은 actor.characterId가 자기 id인지로 본인
  // 문구를 고른다. 문장 전용이라 점유자 목록 변화는 world:presence가 알린다. correlationId는 싣지 않는다 —
  // 시전·공격 응답 배열에 함께 실려도 상태 통지다.
  z.strictObject({
    type: z.literal('world:unveiled'),
    actor: z.strictObject(occupantRefShape),
    cause: unveilCauseSchema,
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
  // - equipment: equipment:list 명령 응답. items는 list와 같은 소지품 전체 투영이다(착용품 포함).
  // - death(v30): 플레이어 사망 1건마다 사망 통지 지점(라운드 통지기·health-pulse)이 본인에게 보낸다.
  //   items는 사망 장비 처리 뒤 다시 읽은 최신 라이브 소지품이다. 클라는 교체 뒤 오라클 사망 문구를 쓴다.
  // 델타가 아니라 스냅샷이라 놓친 inventory:added가 있어도 다음 스냅샷에서 수렴한다(world:room 선례).
  // correlationId는 싣지 않는다 — 상태 이벤트라 거부만 error로 상관 키를 반향한다.
  z.strictObject({
    type: z.literal('inventory:snapshot'),
    reason: z.enum(['entry', 'list', 'equipment', 'death']),
    items: z.array(inventoryItemViewSchema),
  }),
  // 소지품 추가 델타 — 본인 인벤에 아이템 하나가 들어왔을 때 발생시킨다(줍기·꺼내기). 짝인 제거 델타는
  // itemEvents.ts의 inventory:removed다. correlationId는 싣지 않는다(상태 이벤트).
  // index는 삽입한 뒤 라이브 인벤 배열에서 그 아이템의 위치다 — inventory:snapshot.items[]와 같은 좌표계라
  // 클라가 같은 위치에 끼워 넣으면 서버 배열과 같은 순서가 된다.
  z.strictObject({
    type: z.literal('inventory:added'),
    item: inventoryItemViewSchema,
    index: z.int().min(0),
  }),
  inventoryRemovedEventSchema,
  itemDroppedEventSchema,
  itemDroppedGoldEventSchema,
  itemPutEventSchema,
  itemTakenEventSchema,
  itemGotAllEventSchema,
  inventoryUpdatedEventSchema,
  itemEquippedEventSchema,
  itemUnequippedEventSchema,
  itemBurnedEventSchema,
  // 태워·소각 결과·관찰(item-burn-appraise §3.2) — 응답 순서는 incinerateEvents.ts 머리말.
  incinerateEvents.itemIncineratedEventSchema,
  incinerateEvents.itemIncinerateObservedEventSchema,
  // 교환 결과·관찰(item-trade-command §3.3) — 응답 순서는 tradeEvents.ts 머리말.
  tradeEvents.itemTradedEventSchema,
  tradeEvents.itemTradeObservedEventSchema,
  // 대화 결과·관찰(monster-keyword-talk §3.6) — 응답 순서는 talkEvents.ts 머리말.
  talkEvents.talkRepliedEventSchema,
  talkEvents.talkObservedEventSchema,
  // 대장간 허락·결과·관찰(smithy-forge-commands §3.2) — 응답 순서는 forgeEvents.ts 머리말.
  forgeEvents.forgeComposingEventSchema,
  forgeEvents.forgeMadeEventSchema,
  forgeEvents.forgeObservedEventSchema,
  // 명명·기억 결과·관찰(item-rename-stone-memory §3.2) — 응답 순서는 renameRememberEvents.ts 머리말.
  renameRememberEvents.itemRenamedEventSchema,
  renameRememberEvents.itemRenameObservedEventSchema,
  renameRememberEvents.itemRememberedEventSchema,
  renameRememberEvents.itemRememberObservedEventSchema,
  // 메모 남김·접속 때 전달(offline-memo-notes §3.2) — 뜻은 memoEvents.ts 머리말.
  memoEvents.memoWrittenEventSchema,
  memoEvents.memoDeliveredEventSchema,
  // 향상 성공(stat-upgrade-purchase §3.3) — 뜻은 statUpgradeEvents.ts 머리말.
  statUpgradeEvents.statUpgradedEventSchema,
  // 사용자정보 결과(user-finger-lookup §3.6) — 뜻은 fingerEvents.ts 머리말.
  fingerEvents.fingerResultEventSchema,
  // 투표 문항·기록(vote-booth-ballot §3.6) — 뜻은 voteEvents.ts 머리말.
  voteEvents.voteComposingEventSchema,
  voteEvents.voteRecordedEventSchema,
  itemBouncedEventSchema,
  // 아이템 사용 소비 결과(v28, #205) — 본인 전용. 형태 결정은 itemUseEvents.ts 머리말이 담당한다.
  itemConsumedEventSchema,
  // 줘 결과·받음·관찰(v57, item-give-command §3.2) — 응답 순서는 giveEvents.ts 머리말.
  giveEvents.itemGivenEventSchema,
  giveEvents.itemReceivedEventSchema,
  giveEvents.itemGiveObservedEventSchema,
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
  magicCastEventSchema,
  magicReceivedEventSchema,
  magicObservedEventSchema,
  magicDebuffObservedEventSchema,
  magicBuffReceivedEventSchema,
  magicBuffObservedEventSchema,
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
  ...mailEvents.MAIL_EVENT_SCHEMAS, // 우편(post-office-mail G2)
  // 추종 결과·그룹 목록·그룹말·통지(follow-group-commands §3.4) — 규칙은 groupEvents.ts 머리말이 담당한다.
  groupEvents.groupFollowedEventSchema,
  groupEvents.groupLostEventSchema,
  groupEvents.groupMembersEventSchema,
  groupEvents.groupSaidEventSchema,
  groupEvents.groupNoticeEventSchema,
  ...familyEvents.FAMILY_EVENT_SCHEMAS, // 패거리(family-guild-membership §3.6)
  ...marriageEvents.MARRIAGE_EVENT_SCHEMAS, // 결혼 결과·통지·사랑말(marriage-commands §3.5)
  ...questEvents.QUEST_EVENT_SCHEMAS, // 임무 완료(quest-completion-rewards §3.5)
  // 게시판 목록·쓰기 허락·등록·글·삭제·관찰 통지(room-bulletin-boards G5) — 규칙은 boardEvents.ts 머리말이 담당한다.
  boardEvents.boardListingEventSchema,
  boardEvents.boardComposingEventSchema,
  boardEvents.boardPostedEventSchema,
  boardEvents.boardArticleEventSchema,
  boardEvents.boardDeletedEventSchema,
  boardEvents.boardObservedEventSchema,
  // 직업전환 확인 허락·결과(class-change-command §3.2) — 응답 순서는 classChangeEvents.ts 머리말이 담당한다.
  classChangeEvents.classChangeComposingEventSchema,
  classChangeEvents.classChangedEventSchema,
  // 칭호·묘사 본인 결과(title-description-commands §3.3) — 응답 모양은 titleDescriptionEvents.ts 머리말이 담당한다.
  titleDescriptionEvents.titleEventSchema,
  titleDescriptionEvents.describedEventSchema,
])

export type ErrorCode = z.infer<typeof errorCodeSchema>
export type ServerEvent = z.infer<typeof serverEventSchema>
export type InventoryItemView = z.infer<typeof inventoryItemViewSchema>
export type UnveilCause = z.infer<typeof unveilCauseSchema>
export {
  buffEffectKindSchema,
  debuffEffectKindSchema,
  inventoryItemViewSchema,
  isWellFormedMagicObserved,
  wireAttackSchema,
}
export type { BuffEffectKind, DebuffEffectKind, MagicObservedEvent, SupportEffect, SupportTarget }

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
