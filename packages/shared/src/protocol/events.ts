import { z } from 'zod'
import * as chatEvents from './chatEvents.js'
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
import {
  systemHelloEventSchema,
  systemReloadEventSchema,
  debugEchoResultEventSchema,
  errorEventSchema,
  sessionPromptEventSchema,
  sessionCharacterListEventSchema,
  sessionEnteredEventSchema,
  sessionResumedEventSchema,
  errorCodeSchema,
} from './systemEvents.js'
import {
  worldRoomEventSchema,
  worldPresenceEventSchema,
  worldHidEventSchema,
  worldHideObservedEventSchema,
  worldUnveiledEventSchema,
  worldStealthFailedEventSchema,
  unveilCauseSchema,
} from './worldEvents.js'
import {
  progressTrainedEventSchema,
  progressStudiedEventSchema,
  progressTaughtEventSchema,
  progressLearnedEventSchema,
  progressTeachObservedEventSchema,
  characterStatsEventSchema,
} from './progressEvents.js'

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
 * server→client 이벤트 봉투 — 판별 유니온의 단일 출처.
 *
 * top-level `type` 리터럴로 이벤트를 판별한다(objectOwnerSchema 관용구와 동일). 각 variant는
 * 리터럴 discriminator를 둔 strictObject다. debug:echo:result는 자유 텍스트 payload building block의
 * shape를 새 strictObject에 spread해 재사용하되, 리터럴 discriminator·strict를 확실히 보존한다.
 */
export const serverEventSchema = z.discriminatedUnion('type', [
  systemHelloEventSchema,
  systemReloadEventSchema,
  debugEchoResultEventSchema,
  errorEventSchema,
  sessionPromptEventSchema,
  sessionCharacterListEventSchema,
  sessionEnteredEventSchema,
  sessionResumedEventSchema,
  worldRoomEventSchema,
  worldPresenceEventSchema,
  // 채팅 발화·외침 전파·이야기·듣기거부 통지 — 규칙은 chatEvents.ts 머리말이 담당한다.
  chatEvents.chatSaidEventSchema,
  chatEvents.chatYellEchoedEventSchema,
  chatEvents.chatTellSentEventSchema,
  chatEvents.chatToldEventSchema,
  chatEvents.chatIgnoreListEventSchema,
  chatEvents.chatIgnoreChangedEventSchema,
  chatEvents.chatActedEventSchema,
  chatEvents.chatNoticeEventSchema,
  progressTrainedEventSchema,
  progressStudiedEventSchema,
  progressTaughtEventSchema,
  progressLearnedEventSchema,
  progressTeachObservedEventSchema,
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
  worldHidEventSchema,
  worldHideObservedEventSchema,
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
  worldUnveiledEventSchema,
  worldStealthFailedEventSchema,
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
  characterStatsEventSchema,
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
  errorCodeSchema,
  inventoryItemViewSchema,
  isWellFormedMagicObserved,
  unveilCauseSchema,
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
