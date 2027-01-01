import { z } from 'zod'
import * as chatEvents from './chatEvents.js'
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
import * as hideItemEvents from './hideItemEvents.js'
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
import * as houseEvents from './houseEvents.js'
import { mapResultEventSchema } from './mapEvents.js'
import * as questEvents from './questEvents.js'
import * as boardEvents from './boardEvents.js'
import * as forgeEvents from './forgeEvents.js'
import * as renameRememberEvents from './renameRememberEvents.js'
import * as memoEvents from './memoEvents.js'
import * as statUpgradeEvents from './statUpgradeEvents.js'
import * as spellListEvents from './spellListEvents.js'
import { combatStateEventSchema } from './combatStateEvents.js'
import * as fingerEvents from './fingerEvents.js'
import { adminResultEventSchema } from './adminEvents.js'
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
  sessionCharacterListEventSchema,
  sessionNameRejectedEventSchema,
  sessionEnteredEventSchema,
  sessionResumedEventSchema,
  errorCodeSchema,
} from './systemEvents.js'
import {
  worldRoomEventSchema,
  worldPresenceEventSchema,
  worldWanderedEventSchema,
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
import {
  combatAttackedEventSchema,
  combatObservedEventSchema,
  combatAggroEventSchema,
  combatDrainObservedEventSchema,
  combatRoundEventSchema,
  combatFleeEventSchema,
  combatWeaponDroppedEventSchema,
  combatUpDmgResultEventSchema,
  combatUpDmgObservedEventSchema,
  combatUpDmgExpiredEventSchema,
} from './combatEvents.js'
import {
  itemGotGoldEventSchema,
  itemGotEventSchema,
  inventorySnapshotEventSchema,
  inventoryAddedEventSchema,
} from './inventoryEvents.js'

/**
 * server→client 이벤트 봉투 — 판별 유니온의 단일 출처.
 *
 * top-level `type` 리터럴로 이벤트를 판별한다(objectOwnerSchema 관용구와 동일). 각 variant는
 * 리터럴 discriminator를 둔 strictObject다. systemEvents.ts의 debug:echo:result는 자유 텍스트 payload building
 * block의 shape를 새 strictObject에 spread해 재사용하되, 리터럴 discriminator·strict를 확실히 보존한다.
 */
export const serverEventSchema = z.discriminatedUnion('type', [
  systemHelloEventSchema,
  systemReloadEventSchema,
  debugEchoResultEventSchema,
  errorEventSchema,
  sessionCharacterListEventSchema,
  sessionNameRejectedEventSchema,
  sessionEnteredEventSchema,
  sessionResumedEventSchema,
  worldRoomEventSchema,
  worldPresenceEventSchema,
  worldWanderedEventSchema,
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
  combatAttackedEventSchema,
  combatObservedEventSchema,
  combatAggroEventSchema,
  combatDrainObservedEventSchema,
  combatRoundEventSchema,
  itemGotGoldEventSchema,
  itemObservedEventSchema,
  worldHidEventSchema,
  worldHideObservedEventSchema,
  // 물건 숨기기 본인 결과·관찰자 통지(#206) — 수신 범위·투명 행위자 생략 규칙은 hideItemEvents.ts 머리말이 담당한다.
  hideItemEvents.worldItemHidEventSchema,
  hideItemEvents.worldItemHideObservedEventSchema,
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
  itemGotEventSchema,
  inventorySnapshotEventSchema,
  inventoryAddedEventSchema,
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
  // 관리 명령의 결과(essential-admin-commands §3.4) — 뜻은 adminEvents.ts 머리말.
  adminResultEventSchema,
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
  combatFleeEventSchema,
  combatWeaponDroppedEventSchema,
  combatUpDmgResultEventSchema,
  combatUpDmgObservedEventSchema,
  combatUpDmgExpiredEventSchema,
  // 본인의 싸움 상태(combat-state-notice §3.1) — 뜻은 combatStateEvents.ts 머리말.
  combatStateEventSchema,
  magicCastEventSchema,
  magicReceivedEventSchema,
  magicObservedEventSchema,
  magicDebuffObservedEventSchema,
  magicBuffReceivedEventSchema,
  magicBuffObservedEventSchema,
  characterStatsEventSchema,
  // 배운 주문 목록(known-spells-event §3.1) — 뜻은 spellListEvents.ts 머리말.
  spellListEvents.characterSpellsEventSchema,
  ...mailEvents.MAIL_EVENT_SCHEMAS, // 우편(post-office-mail G2)
  // 추종 결과·그룹 목록·그룹말·통지(follow-group-commands §3.4) — 규칙은 groupEvents.ts 머리말이 담당한다.
  groupEvents.groupFollowedEventSchema,
  groupEvents.groupLostEventSchema,
  groupEvents.groupMembersEventSchema,
  groupEvents.groupSaidEventSchema,
  groupEvents.groupNoticeEventSchema,
  ...familyEvents.FAMILY_EVENT_SCHEMAS, // 패거리(family-guild-membership §3.6)
  ...marriageEvents.MARRIAGE_EVENT_SCHEMAS, // 결혼 결과·통지·사랑말(marriage-commands §3.5)
  ...houseEvents.HOUSE_EVENT_SCHEMAS, // 초대(private-house-invite §3.4)
  mapResultEventSchema, // 지역 지도(region-map-exploration §3.4)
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
