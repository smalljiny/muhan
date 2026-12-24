import { clientCommandSchema, CORRELATION_ID_MAX } from 'shared'
import type { ClientCommand, ServerEvent } from 'shared'
import { echoHandler } from './handlers/echo.js'
import { createChatHandler, noActorFlags } from './handlers/chat.js'
import { createMoveHandler, type MoveHandlerDeps } from './handlers/move.js'
import { createGoHandler } from './handlers/go.js'
import { createTrainHandler, type TrainHandlerDeps } from './handlers/train.js'
import { createClassChangeHandler, type ClassChangeHandlerDeps } from './handlers/classChange.js'
import { createTitleDescriptionHandler } from './handlers/titleDescription.js'
import { createStudyHandler, type StudyHandlerDeps } from './handlers/study.js'
import { createTeachHandler } from './handlers/teach.js'
import type { TeachHandlerDeps } from './teachDeps.js'
import { createGlobalChatHandler } from './handlers/globalChat.js'
import { createReplyHandler, createTellHandler } from './handlers/tell.js'
import { createIgnoreHandler } from './handlers/ignore.js'
import type { SocialChatDeps } from './chatChannelDeps.js'
import { createAttackHandler } from './handlers/attack.js'
import { createCastHandler } from './handlers/cast.js'
import { createSocialActionHandler } from './handlers/socialAction.js'
import type { AttackHandlerDeps, CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import { createGetHandler, type GetHandlerDeps } from './handlers/get.js'
import { createDropHandler } from './handlers/drop.js'
import { createDropGoldHandler } from './handlers/dropGold.js'
import { createPutHandler } from './handlers/put.js'
import { createTakeHandler } from './handlers/take.js'
import { createWearHandler } from './handlers/wear.js'
import { createRemoveHandler } from './handlers/remove.js'
import { createWieldHandler } from './handlers/wield.js'
import { createHoldHandler } from './handlers/hold.js'
import { createEquipmentHandler } from './handlers/equipment.js'
import type { ItemCommandDeps } from './itemCommandDeps.js'
import type { ItemUseDeps } from './itemUseDeps.js'
import { createDrinkHandler } from './handlers/itemUseDrink.js'
import { createReadHandler } from './handlers/itemUseRead.js'
import { createZapHandler } from './handlers/itemUseZap.js'
import { createUseHandler, type UseEquipHandlers } from './handlers/itemUse.js'
import { createGiveHandler } from './handlers/give.js'
import { createGiveGoldHandler } from './handlers/giveGold.js'
import type { GiveHandlerDeps } from './giveDeps.js'
import { createInventoryHandler, type InventoryHandlerDeps } from './handlers/inventory.js'
import { createFleeHandler, type FleeHandlerDeps } from './handlers/flee.js'
import { createHideHandler, type HideHandlerDeps } from './handlers/hide.js'
import { createHideItemHandler, type HideItemHandlerDeps } from './handlers/hideItem.js'
import { createSearchHandler } from './handlers/search.js'
import { createTrackHandler } from './handlers/track.js'
import type { SearchTrackHandlerDeps } from './searchTrackDeps.js'
import { createPeekHandler, type PeekStealHandlerDeps } from './handlers/peek.js'
import { createStealHandler } from './handlers/steal.js'
import { createDoorHandler } from './handlers/doorCommand.js'
import type { DoorHandlerDeps } from './doorDeps.js'
import { createShopHandler } from './handlers/shopCommand.js'
import type { ShopHandlerDeps } from './shopDeps.js'
import { createIncinerateHandler } from './handlers/incinerate.js'
import type { IncinerateHandlerDeps } from './incinerateDeps.js'
import { createTradeHandler } from './handlers/trade.js'
import type { TradeHandlerDeps } from './tradeDeps.js'
import { createTalkHandler } from './handlers/talk.js'
import type { TalkHandlerDeps } from './talkDeps.js'
import { createForgeHandler } from './handlers/forge.js'
import type { ForgeHandlerDeps } from './forgeDeps.js'
import { createRenameRememberHandler } from './handlers/renameRemember.js'
import type { RenameRememberHandlerDeps } from './renameRememberDeps.js'
import { createMemoHandler } from './handlers/memo.js'
import type { MemoHandlerDeps } from './memoDeps.js'
import { createStatUpgradeHandler, type StatUpgradeHandlerDeps } from './handlers/statUpgrade.js'
import { createFingerHandler } from './handlers/finger.js'
import type { FingerHandlerDeps } from './fingerDeps.js'
import { createVoteCastHandler, createVoteOpenHandler } from './handlers/vote.js'
import type { VoteHandlerDeps } from './voteDeps.js'
import { createBankHandler } from './handlers/bankCommand.js'
import type { BankHandlerDeps } from './bankDeps.js'
import { createMailHandler } from './handlers/mail.js'
import type { MailHandlerDeps } from './mailDeps.js'
import { createFollowHandler, createLoseHandler } from './handlers/follow.js'
import { createGroupListHandler, createGroupSayHandler } from './handlers/groupTalk.js'
import type { GroupHandlerDeps } from './groupDeps.js'
import type { FamilyHandlerDeps } from './familyDeps.js'
import { registerFamilyHandlers } from './familyRegistration.js'
import { registerMarriageHandlers } from './marriageRegistration.js'
import type { HouseHandlerDeps } from './houseDeps.js'
import { registerHouseHandlers } from './houseRegistration.js'
import type { MarriageHandlerDeps } from './marriageDeps.js'
import { withFollowers } from './followMovement.js'
import { createBoardHandler } from './handlers/board.js'
import type { BoardHandlerDeps } from './boardDeps.js'
import { createMerchantHandler } from './handlers/merchantCommand.js'
import type { MerchantHandlerDeps } from './merchantDeps.js'
import { createInfoHandler } from './handlers/infoCommand.js'
import type { InfoHandlerDeps } from './infoDeps.js'
import {
  createClearOptionHandler,
  createSetOptionHandler,
  type OptionsHandlerDeps,
} from './handlers/options.js'
import { createAliasHandler } from './handlers/aliases.js'
import { createUpDmgHandler, type UpDmgHandlerDeps } from './handlers/upDmg.js'
import { createSelfBuffHandler } from './handlers/selfBuff.js'
import type { SelfBuffHandlerDeps } from './selfBuffDeps.js'
import { createMeleeSkillHandler } from './handlers/meleeSkill.js'
import { createTurnCooldownSkillHandler } from './handlers/turnCooldownSkill.js'
import { createRecallHandler } from './handlers/recall.js'
import { createPrepareHandler } from './handlers/prepare.js'
import { createPushHandler } from './handlers/push.js'
import type {
  PrepareHandlerDeps,
  PushHandlerDeps,
  RecallHandlerDeps,
} from './movementCommandDeps.js'
import { createQuitHandler } from './handlers/quit.js'
import { createSaveHandler } from './handlers/save.js'
import type { QuitHandlerDeps, SaveHandlerDeps } from './accountCommandDeps.js'
import { readStringField } from './frame.js'
import { BAD_PAYLOAD_MESSAGE, makeErrorEvent } from './serverEvent.js'
import type { ActorContext } from './actorContext.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import type { ResolveCharacterName } from '../world/roomTargetResolvers.js'
import type { ResolveActorFlags } from '../world/occupantVisibility.js'
import { noReleaseStealth, type ReleaseStealth } from './stealthRelease.js'

/**
 * 검증된 명령을 소비해 응답 이벤트(들)를 계산하는 핸들러.
 *
 * 핸들러는 `clientCommandSchema`로 이미 검증된 `ClientCommand`만 받는다(payload 재검증 불필요).
 * `actor`는 이 명령을 실행하는 행위자 컨텍스트다. 권한 판정은 dispatch의 `PermissionPort` 레이어가
 * 핸들러 진입 전에 끝내므로(Story 3), 핸들러는 통과한 명령의 게임 규칙 판정(자원 소모·상태 전이 등)에만
 * actor를 쓴다. 무권한 핸들러(echo)는 actor를 받되 무시한다.
 *
 * 반환은 세 형태를 허용한다: 응답 없음(fire-and-forget)은 `undefined`, 단일 이벤트는 `ServerEvent`,
 * 다중 이벤트는 `readonly ServerEvent[]`다. `dispatch`가 이 세 형태를 `DispatchResult.events` 배열로
 * 정규화하므로 기존 단일 이벤트/undefined 핸들러는 반환값을 바꾸지 않고도 새 타입에 그대로 들어맞는다.
 */
export type CommandHandler = (
  command: ClientCommand,
  actor: ActorContext,
) => ServerEvent | readonly ServerEvent[] | undefined

/** type 리터럴 → 핸들러 레지스트리. 반드시 실제 `Map`이라 prototype-chain 키에도 안전하다. */
export type HandlerRegistry = Map<string, CommandHandler>

/** 채팅 명령 deps — 전달 전에 화자 characterId를 발화 시점의 표시 이름으로 해석한다. */
export interface ChatCommandDeps {
  readonly resolveSpeakerName: ResolveCharacterName
  /** 은신 해제 헬퍼(#247) — say·yell·소셜 전달 전에 화자 은신을 푼다. 미주입이면 `noReleaseStealth`. */
  readonly releaseStealth?: ReleaseStealth
  /** 합성 플래그 출처 — 방 채팅 침묵(PSILNC) 판정. 시전 deps와 같은 참조다. 미주입이면 `noActorFlags`. */
  readonly resolveActorFlags?: ResolveActorFlags
}

/**
 * 이름 출처가 없는 조립의 화자 리졸버 — 항상 미해석이라 채팅 핸들러가 발화를 전달하지 않는다. 라우터 기본값과
 * 명령 deps 조립(`commandRegistryDeps.ts`)이 이 하나를 공유한다.
 */
export const resolveNoSpeakerName: ResolveCharacterName = () => undefined

/**
 * 조건부 등록 명령의 deps 번들 — 명령 하나당 필드 하나다.
 *
 * 명령이 늘 때마다 팩토리에 optional 위치 파라미터를 덧붙이면 호출부가 인자 순서에 결합되고
 * 중간 명령만 미주입하려면 `undefined` 자리 채우기가 필요해진다. 필드 번들은 그 결합을 끊는다 —
 * 호출부는 연결할 명령의 필드만 채우고, 필드가 없으면 그 명령은 미등록으로 남는다.
 *
 * 모든 필드가 optional이라 번들 자체도 optional이다(무-deps 호출부는 1-인자 형태 그대로).
 * 예외: `chat`은 등록을 가르지 않는다 — chat 명령은 항상 등록되고, `chat`은 화자 이름 출처만 공급한다.
 */
export interface GameCommandDeps {
  /**
   * 채팅 화자 이름 출처 — 다른 필드와 달리 등록 여부가 아니라 전달 여부를 가른다(chat 명령은 항상 등록).
   * 실 서버는 world:room·combat:observed와 같은 라이브 월드 이름 리졸버 인스턴스를 넣는다(불변식 #3).
   */
  readonly chat?: ChatCommandDeps
  /**
   * 소셜 채팅 묶음 — 잡담·환호(chat:global)·이야기·대답·듣기거부(chat:tell·reply·ignore)가 쓴다.
   * 시전 deps의 부분집합과 접속 단위 채팅 상태(D9)다.
   */
  readonly social?: SocialChatDeps
  readonly move?: MoveHandlerDeps
  readonly train?: TrainHandlerDeps
  /** 직업전환 명령 묶음(#346) — 열기·확정(progress:classChangeOpen·progress:classChange)이 한 핸들러를 쓴다. */
  readonly classChange?: ClassChangeHandlerDeps
  readonly study?: StudyHandlerDeps
  /** 전수 명령 묶음 — 같은 방 사람에게 주문을 전수한다(progress:teach). 시전 deps의 부분집합이다. */
  readonly teach?: TeachHandlerDeps
  readonly attack?: AttackHandlerDeps
  readonly cast?: CastHandlerDeps
  readonly get?: GetHandlerDeps
  /** 아이템 명령 공용 묶음(D13) — 버리기(item:drop)·`냥` 버리기(item:dropGold)·넣기(item:put)·꺼내기(item:take)·착용 명령이 쓴다. 줍기는 같은 묶음을 `get`으로 받는다. */
  readonly item?: ItemCommandDeps
  /** 아이템 사용 명령 묶음(#205) — 마셔(item:drink)·읽어(item:read)·zap(item:zap)이 쓴다. 시전 deps와 아이템 명령 deps를 합친 것이다. 사용(item:use)은 `item`과 이 묶음이 모두 있을 때 등록한다. */
  readonly itemUse?: ItemUseDeps
  readonly inventory?: InventoryHandlerDeps
  readonly flee?: FleeHandlerDeps
  readonly hide?: HideHandlerDeps
  /** 물건 숨기기(world:hideItem) — 대기와 굴림을 `hide`와 함께 쓴다. */
  readonly hideItem?: HideItemHandlerDeps
  /** 탐색 기술 묶음(#344) — 검색·찾아(world:search)·추적(world:track) 두 명령이 쓴다. */
  readonly searchTrack?: SearchTrackHandlerDeps
  /** 도둑 기술 묶음(#344) — 엿봐(world:peek)·훔쳐(world:steal) 두 명령이 쓴다. */
  readonly peekSteal?: PeekStealHandlerDeps
  /** 문 명령 묶음(#272) — 열어·닫아·풀어·잠궈·따(world:door 하나에 action으로 가른다)가 쓴다. */
  readonly door?: DoorHandlerDeps
  /** 상점 명령 묶음 — 품목·사·팔아·가치·수리(item:shop 하나에 action으로 가른다)가 쓴다. */
  readonly shop?: ShopHandlerDeps
  /** 태워 명령 묶음(#343) — 태워·소각(item:incinerate)이 쓴다. */
  readonly incinerate?: IncinerateHandlerDeps
  /** 교환 명령 묶음(#343) — 교환(item:trade)이 쓴다. */
  readonly trade?: TradeHandlerDeps
  /** 대화 명령 묶음(#347) — 대화(talk:ask)가 쓴다. */
  readonly talk?: TalkHandlerDeps
  /** 대장간 명령 묶음(#345) — 제련·무기만들기(forge:open·forge:make 두 타입에 한 핸들러)가 쓴다. */
  readonly forge?: ForgeHandlerDeps
  /** 명명·기억 명령 묶음(#346) — 명명(item:rename)·기억(item:remember) 두 타입에 한 핸들러가 쓴다. */
  readonly renameRemember?: RenameRememberHandlerDeps
  /** 메모 명령 묶음(#346) — 메모(memo:write)가 쓴다. 묶음에 메모 저장소가 있을 때만 실린다. */
  readonly memo?: MemoHandlerDeps
  /** 향상 명령 묶음(#346) — 향상(progress:statUpgrade)이 쓴다. */
  readonly statUpgrade?: StatUpgradeHandlerDeps
  /** 사용자정보 명령 묶음(#347) — 사용자정보(finger:lookup)가 쓴다. 묶음에 조회 저장소가 있을 때만 실린다. */
  readonly finger?: FingerHandlerDeps
  /** 투표 명령 묶음(#347) — 투표 열기·확정(vote:open·vote:cast)이 쓴다. 묶음에 투표 저장소가 있을 때만 실린다. */
  readonly vote?: VoteHandlerDeps
  /** 은행 명령 묶음 — 잔액·입금·출금·보관물·받아(item:bank 하나에 action으로 가른다)가 쓴다. 은행 입력이 있을 때만 실린다. */
  readonly bank?: BankHandlerDeps
  /** 몬스터 상점 명령 묶음(#277) — 선택·구입(item:merchant 하나에 action으로 가른다)이 쓴다. */
  readonly merchant?: MerchantHandlerDeps
  /** 줘 명령 묶음(#343) — 물건 주기(item:give)·금화 주기(item:giveGold)가 쓴다. */
  readonly give?: GiveHandlerDeps
  /** 정보 명령 묶음 — 비교·상태·시간(info:query 하나에 action으로 가른다)이 쓴다. 조회만 한다. */
  readonly info?: InfoHandlerDeps
  readonly upDmg?: UpDmgHandlerDeps
  /** 자기 강화 기술 묶음 — 활보법·신원법·기공집결·살기충전·참선(skill:selfBuff)이 쓴다. 잠력격발 deps에서 고른다. */
  readonly selfBuff?: SelfBuffHandlerDeps
  /** 직업 전투 기술 묶음 — 기습·교란·맹공·차기(skill:melee)가 쓴다. 근접 공격 deps 그대로다(D13). */
  readonly meleeSkill?: AttackHandlerDeps
  /** 직업 대기 공유 기술 묶음 — 혈도봉쇄·독살포·방혼술·흡성대법(skill:turnCooldown)이 쓴다. 근접 공격 deps 그대로다. */
  readonly turnCooldownSkill?: AttackHandlerDeps
  /** 설정·해제 명령 두 개(character:setOption·character:clearOption, #198)와 줄임말 명령 세 개(alias:*)가 같은 deps를 쓴다. */
  readonly options?: OptionsHandlerDeps
  /** 귀환 명령 묶음 — 광장(1001) 재배치와 도력 박탈(world:recall)이 쓴다. 이동·공격 deps의 부분집합이다. */
  readonly recall?: RecallHandlerDeps
  /** 경계 명령 묶음 — 함정 경계 상태와 다음 시도 시각 영속(world:prepare)이 쓴다. 이동·공격 deps의 부분집합이다. */
  readonly prepare?: PrepareHandlerDeps
  /** 눌러 명령 묶음 — 물건 지목과 거부 문구, SP_COMBO 격리(world:push)가 쓴다. 이동·아이템 명령 deps의 부분집합이다. */
  readonly push?: PushHandlerDeps
  /** 끝 명령 묶음 — 전투 직후 게이트와 작별(session:quit)이 쓴다. 이동·공격 deps의 부분집합이다. */
  readonly quit?: QuitHandlerDeps
  /** 저장 명령 묶음 — 전투상태 hp·mp를 얹은 라이브 문서 재마킹(character:save)이 쓴다. 이동·공격 deps의 부분집합이다. */
  readonly save?: SaveHandlerDeps
  /** 우편 명령 묶음 — 편지보내기 시작·확정·받기·삭제(mail:*)가 쓴다. 우편 저장소가 있을 때만 실린다(D8). */
  readonly mail?: MailHandlerDeps
  /** 추종·그룹 명령 묶음 — 따라·내보내·그룹·그룹말(group:*)이 쓴다. 추종 저장소가 있을 때만 실린다(follow-group-commands D2). */
  readonly group?: GroupHandlerDeps
  /** 패거리 명령 묶음 — `family:*`가 쓴다. 패거리 저장소가 있을 때만 실린다. */
  readonly family?: FamilyHandlerDeps
  /** 결혼 명령 묶음 — 결혼·이혼·사랑말(marriage:*)이 쓴다. 우편 저장소가 있을 때만 실린다(marriage-commands D11). */
  readonly marriage?: MarriageHandlerDeps
  /** 초대 명령 묶음 — `house:invite`가 쓴다. 집 표와 명단 저장소가 모두 있을 때만 실린다. */
  readonly house?: HouseHandlerDeps
  /** 게시판 명령 묶음 — 목록·쓰기 시작·확정·읽기·글삭제(board:*)가 쓴다. 게시판 저장소가 있을 때만 실린다(D11). */
  readonly board?: BoardHandlerDeps
}

/**
 * 기본 명령 레지스트리를 만든다 — 무인증 `debug:echo`와 자유채팅 `chat:message`를 항상
 * 연결하고, `GameCommandDeps`의 각 필드(`chat` 제외 — 화자 이름 출처)가 주어지면 대응 명령을 추가로 연결한다.
 *
 * plain object가 아닌 `Map`을 쓰는 것이 load-bearing이다: `registry.get('__proto__')`는
 * prototype 속성에 도달하지 않고 undefined를 반환해 allowlist 우회를 원천 차단한다.
 *
 * `channelPort`는 채팅 핸들러가 발화를 핸드오프할 채널 전달 포트다 — 팩토리는 어댑터를 소유하지 않고
 * 필수 파라미터로 받는다(기본 어댑터 소유·주입은 registerWebsocket 책임). 핸들러는 chat:message에
 * 연결한다(핸들러가 내부에서 type을 narrow한다).
 * 채팅 핸들러의 화자 이름 출처는 `deps.chat.resolveSpeakerName`이다. `chat` 미주입(라이브 월드가 없는 조립)이면
 * 항상 `undefined`를 주는 리졸버로 조립해 chat 명령은 handled로 끝나되 발화는 전달되지 않는다 — 이름 미해석
 * 화자의 발화를 전달하지 않는 규칙(스펙 §3.3)과 같은 결과다.
 *
 * `deps`는 조건부 등록 명령의 deps 번들이다(`GameCommandDeps` — 명령 하나당 필드 하나. 필드 이름과
 * 등록되는 명령의 대응은 아래 `if` 블록이 유일한 출처다 — 여기 목록을 복제하면 갈린다). 각 필드는
 * 라이브 레지스트리·방 해석·markDirty가 연결된 환경(실 서버)에서만 주입된다. 미주입이면 그 명령은
 * 미등록으로 남아 dispatch가 unknown_type을 반환한다(방 배치·영속 seam이 아직 없는 컨텍스트에서의
 * 기본 동작). 이 조건부 연결로 기존 무-deps 호출부(라우터 순수 단위 테스트 등)의 동작이 변하지 않는다.
 *
 * 레지스트리는 의도적으로 `clientCommandSchema`보다 좁은 런타임 디스패치 집합이다. `system:ready`는
 * 스키마에 있으나 핸드셰이크(handleHandshakeFrame)가 `pass` 이전에 소비하므로 여기 등록하지 않는다.
 * 주의: `clientCommandSchema`에 없는 type의 핸들러를 등록하면 safeParse가 그 discriminator를 매칭하지
 * 못해 해당 명령이 영구히 bad_payload로 떨어진다 — 신규 핸들러는 반드시 스키마에도 variant를 추가한다.
 */
export function createCommandRegistry(
  channelPort: ChannelPort,
  deps?: GameCommandDeps,
): HandlerRegistry {
  const chatHandler = createChatHandler(
    channelPort,
    deps?.chat?.resolveSpeakerName ?? resolveNoSpeakerName,
    deps?.chat?.releaseStealth ?? noReleaseStealth,
    deps?.chat?.resolveActorFlags ?? noActorFlags,
  )
  const registry = new Map<string, CommandHandler>([
    ['debug:echo', echoHandler],
    ['chat:message', chatHandler],
  ])
  if (deps?.social !== undefined) {
    registry.set('chat:global', createGlobalChatHandler(deps.social))
    registry.set('chat:tell', createTellHandler(deps.social))
    registry.set('chat:reply', createReplyHandler(deps.social))
    registry.set('chat:ignore', createIgnoreHandler(deps.social))
  }
  if (deps?.move !== undefined) {
    const led = (h: CommandHandler) => (deps.group === undefined ? h : withFollowers(h, deps.group))
    registry.set('world:move', led(createMoveHandler(deps.move)))
    registry.set('world:go', led(createGoHandler(deps.move)))
  }
  if (deps?.train !== undefined) {
    registry.set('progress:train', createTrainHandler(deps.train))
  }
  if (deps?.classChange !== undefined) {
    const classChange = createClassChangeHandler(deps.classChange)
    registry.set('progress:classChangeOpen', classChange)
    registry.set('progress:classChange', classChange)
  }
  if (deps?.options !== undefined) {
    const titleDescription = createTitleDescriptionHandler(deps.options)
    registry.set('character:showTitle', titleDescription)
    registry.set('character:setTitle', titleDescription)
    registry.set('character:clearTitle', titleDescription)
    registry.set('character:setDescription', titleDescription)
  }
  if (deps?.study !== undefined) {
    registry.set('progress:study', createStudyHandler(deps.study))
  }
  if (deps?.teach !== undefined) {
    registry.set('progress:teach', createTeachHandler(deps.teach))
  }
  if (deps?.attack !== undefined) {
    registry.set('combat:attack', createAttackHandler(deps.attack))
  }
  if (deps?.cast !== undefined) {
    registry.set('progress:cast', createCastHandler(deps.cast))
    registry.set('chat:action', createSocialActionHandler(deps.cast))
  }
  if (deps?.get !== undefined) {
    registry.set('item:get', createGetHandler(deps.get))
  }
  // 사용(item:use)이 위임할 착용 계열 핸들러 — 등록한 것과 같은 인스턴스를 넘긴다. 착용 계열이 받는 아이템 명령
  // 묶음(`item` — newObjectId·markObjectDirtyRelocating 등)이 ItemUseDeps에 없으므로 여기서 만든 핸들러를 주입한다.
  let equip: UseEquipHandlers | undefined
  if (deps?.item !== undefined) {
    equip = {
      wield: createWieldHandler(deps.item),
      wear: createWearHandler(deps.item),
      hold: createHoldHandler(deps.item),
    }
    registry.set('item:drop', createDropHandler(deps.item))
    registry.set('item:dropGold', createDropGoldHandler(deps.item))
    registry.set('item:put', createPutHandler(deps.item))
    registry.set('item:take', createTakeHandler(deps.item))
    registry.set('item:wear', equip.wear)
    registry.set('item:remove', createRemoveHandler(deps.item))
    registry.set('item:wield', equip.wield)
    registry.set('item:hold', equip.hold)
    registry.set('equipment:list', createEquipmentHandler(deps.item))
  }
  if (deps?.itemUse !== undefined) {
    registry.set('item:drink', createDrinkHandler(deps.itemUse))
    registry.set('item:read', createReadHandler(deps.itemUse))
    registry.set('item:zap', createZapHandler(deps.itemUse))
    if (equip !== undefined) registry.set('item:use', createUseHandler(deps.itemUse, equip))
  }
  if (deps?.inventory !== undefined) {
    registry.set('inventory:list', createInventoryHandler(deps.inventory))
  }
  if (deps?.flee !== undefined) {
    registry.set('combat:flee', createFleeHandler(deps.flee))
  }
  if (deps?.hide !== undefined) {
    registry.set('world:hide', createHideHandler(deps.hide))
  }
  if (deps?.hideItem !== undefined) {
    registry.set('world:hideItem', createHideItemHandler(deps.hideItem))
  }
  if (deps?.searchTrack !== undefined) {
    registry.set('world:search', createSearchHandler(deps.searchTrack))
    registry.set('world:track', createTrackHandler(deps.searchTrack))
  }
  if (deps?.peekSteal !== undefined) {
    registry.set('world:peek', createPeekHandler(deps.peekSteal))
    registry.set('world:steal', createStealHandler(deps.peekSteal))
  }
  if (deps?.door !== undefined) {
    registry.set('world:door', createDoorHandler(deps.door))
  }
  if (deps?.shop !== undefined) {
    registry.set('item:shop', createShopHandler(deps.shop))
  }
  if (deps?.incinerate !== undefined) {
    registry.set('item:incinerate', createIncinerateHandler(deps.incinerate))
  }
  if (deps?.trade !== undefined) {
    registry.set('item:trade', createTradeHandler(deps.trade))
  }
  if (deps?.talk !== undefined) {
    registry.set('talk:ask', createTalkHandler(deps.talk))
  }
  if (deps?.forge !== undefined) {
    const forge = createForgeHandler(deps.forge)
    registry.set('forge:open', forge)
    registry.set('forge:make', forge)
  }
  if (deps?.renameRemember !== undefined) {
    const renameRemember = createRenameRememberHandler(deps.renameRemember)
    registry.set('item:rename', renameRemember)
    registry.set('item:remember', renameRemember)
  }
  if (deps?.memo !== undefined) {
    registry.set('memo:write', createMemoHandler(deps.memo))
  }
  if (deps?.statUpgrade !== undefined) {
    registry.set('progress:statUpgrade', createStatUpgradeHandler(deps.statUpgrade))
  }
  if (deps?.finger !== undefined) {
    registry.set('finger:lookup', createFingerHandler(deps.finger))
  }
  if (deps?.vote !== undefined) {
    registry.set('vote:open', createVoteOpenHandler(deps.vote))
    registry.set('vote:cast', createVoteCastHandler(deps.vote))
  }
  if (deps?.bank !== undefined) {
    registry.set('item:bank', createBankHandler(deps.bank))
  }
  if (deps?.merchant !== undefined) {
    registry.set('item:merchant', createMerchantHandler(deps.merchant))
  }
  if (deps?.give !== undefined) {
    registry.set('item:give', createGiveHandler(deps.give))
    registry.set('item:giveGold', createGiveGoldHandler(deps.give))
  }
  if (deps?.info !== undefined) {
    registry.set('info:query', createInfoHandler(deps.info))
  }
  if (deps?.upDmg !== undefined) {
    registry.set('combat:upDmg', createUpDmgHandler(deps.upDmg))
  }
  if (deps?.selfBuff !== undefined) {
    registry.set('skill:selfBuff', createSelfBuffHandler(deps.selfBuff))
  }
  if (deps?.meleeSkill !== undefined) {
    registry.set('skill:melee', createMeleeSkillHandler(deps.meleeSkill))
  }
  if (deps?.turnCooldownSkill !== undefined) {
    registry.set('skill:turnCooldown', createTurnCooldownSkillHandler(deps.turnCooldownSkill))
  }
  if (deps?.options !== undefined) {
    registry.set('character:setOption', createSetOptionHandler(deps.options))
    registry.set('character:clearOption', createClearOptionHandler(deps.options))
    const aliasHandler = createAliasHandler(deps.options)
    registry.set('alias:list', aliasHandler)
    registry.set('alias:define', aliasHandler)
    registry.set('alias:delete', aliasHandler)
  }
  if (deps?.recall !== undefined) {
    registry.set('world:recall', createRecallHandler(deps.recall))
  }
  if (deps?.prepare !== undefined) {
    registry.set('world:prepare', createPrepareHandler(deps.prepare))
  }
  if (deps?.push !== undefined) {
    registry.set('world:push', createPushHandler(deps.push))
  }
  if (deps?.quit !== undefined) {
    registry.set('session:quit', createQuitHandler(deps.quit))
  }
  if (deps?.save !== undefined) {
    registry.set('character:save', createSaveHandler(deps.save))
  }
  if (deps?.mail !== undefined) {
    const mailHandler = createMailHandler(deps.mail)
    registry.set('mail:compose', mailHandler)
    registry.set('mail:send', mailHandler)
    registry.set('mail:read', mailHandler)
    registry.set('mail:delete', mailHandler)
  }
  if (deps?.group !== undefined) {
    registry.set('group:follow', createFollowHandler(deps.group))
    registry.set('group:lose', createLoseHandler(deps.group))
    registry.set('group:list', createGroupListHandler(deps.group))
    registry.set('group:say', createGroupSayHandler(deps.group))
  }
  if (deps?.family !== undefined) registerFamilyHandlers(registry, deps.family)
  if (deps !== undefined) registerMarriageHandlers(registry, deps.marriage)
  registerHouseHandlers(registry, deps?.house)
  if (deps?.board !== undefined) {
    const boardHandler = createBoardHandler(deps.board)
    registry.set('board:list', boardHandler)
    registry.set('board:compose', boardHandler)
    registry.set('board:post', boardHandler)
    registry.set('board:read', boardHandler)
    registry.set('board:delete', boardHandler)
  }
  return registry
}

/**
 * `dispatch`의 반환 타입 — 셸이 idle rearm 여부를 판단할 근거를 라우터가 명시 반환한다.
 *
 * `handled`는 정상 디스패치(핸들러가 이벤트를 냈거나 fire-and-forget으로 `undefined`를 낸 경우 —
 * 후자는 dispatch가 빈 배열로 정규화한다)를, `rejected`는 라우팅 레이어가 요청을 거부한 경우
 * (unknown_type·bad_payload·forbidden·internal)를 뜻한다.
 *
 * 두 outcome 모두 `events`로 통일하되 **길이 계약이 다르다**. `rejected`는 길이 1 튜플이다 —
 * "거부에는 error 이벤트가 정확히 하나 실린다"는 불변식을 주석이 아니라 타입이 강제해야 한다
 * (배열로 두면 `events: []`인 거부가 타입을 통과해, 셸이 거부를 알리지 못하고 침묵하는 회귀를
 * 컴파일러가 놓친다). `handled`는 핸들러 반환에 따라 0개(fire-and-forget) 이상이다.
 */
export type DispatchResult =
  | { outcome: 'handled'; events: readonly ServerEvent[] }
  | { outcome: 'rejected'; events: readonly [ServerEvent] }

/**
 * 핸들러 반환값(`undefined` | 단일 `ServerEvent` | 배열)을 `events` 배열로 정규화한다.
 *
 * `ServerEvent`는 객체이므로(union 전 variant가 `z.strictObject`라 배열 멤버가 없다) `Array.isArray`로
 * 배열과 단일 이벤트를 구분한다: 배열이면 그대로, 아니면(단일 이벤트) 길이 1 배열로 감싸고,
 * `undefined`면 빈 배열을 반환한다.
 *
 * 판별을 `isEventArray` 사용자 정의 가드로 감싸는 것이 load-bearing이다 — 표준 lib의
 * `Array.isArray`는 `arg is any[]`로 고정돼 있어 true 갈래를 `any[]`로 좁히고 false 갈래에서
 * 배열 멤버를 배제하지 못한다. 가드가 그 좁히기를 원래 union 멤버로 되돌려 캐스트를 없앤다.
 *
 * export하는 이유: 핸들러를 `dispatch` 없이 직접 부르는 테스트 하네스가 같은 정규화를 써야 한다.
 * 거기서 반환을 단일 이벤트로 캐스트하면 다중 이벤트를 내는 핸들러가 생긴 순간 그 캐스트가 거짓이 된다.
 */
const isEventArray = (
  result: ServerEvent | readonly ServerEvent[],
): result is readonly ServerEvent[] => Array.isArray(result)

export function normalizeHandlerEvents(
  result: ServerEvent | readonly ServerEvent[] | undefined,
): readonly ServerEvent[] {
  if (result === undefined) return []
  return isEventArray(result) ? result : [result]
}

/**
 * 응답에 되돌려 실을 상관 키를 꺼낸다. 상한을 넘으면 없는 것으로 본다 — 잘라 실으면 보낸 쪽의 어떤 요청과도
 * 맞지 않는 키가 된다. 빈 문자열은 유효한 키다.
 */
function readEchoableId(parsed: unknown): string | undefined {
  const id = readStringField(parsed, 'id')
  return id !== undefined && id.length <= CORRELATION_ID_MAX ? id : undefined
}

/** 미등록 type의 거부 문구 — 상한 안의 이름만 싣고, 넘으면 이름을 뺀다. */
function unregisteredTypeMessage(type: string): string {
  const message = '등록되지 않은 명령 type이다'
  return type.length <= CORRELATION_ID_MAX ? `${message}: ${type}` : message
}

/**
 * 핸드셰이크를 통과한 프레임을 레지스트리로 O(1) 디스패치한다(순수 함수 — 부수효과 없음).
 *
 * 레이어링은 distinct error code를 강제하기 위해 순서가 load-bearing이다:
 * 1. `registry.get(type)` 실패 → unknown_type: allowlist 가드(미등록/미지 type 차단, prototype 방어).
 * 2. `clientCommandSchema.safeParse` 실패 → bad_payload: 등록된 type이지만 payload 위반.
 *    discriminator가 등록 type임을 확인한 뒤 파싱하므로 정확히 그 variant를 검증한다(shared 계약 단일 출처).
 * 3. `permission.check` false → forbidden: 검증된 명령이나 actor가 실행 자격이 없다(safeParse 성공
 *    후·handler 전에 검사 — 검증된 명령만 권한 판정에 넘긴다). E3 permissive 어댑터는 항상 allow라 inert다.
 * 4. `permission.check`·`handler` throw → internal: permission 판정 또는 핸들러 예외를 같은 격리 경계에서
 *    잡아 소켓을 생존시킨다(check가 false를 반환하면 forbidden, throw하면 internal로 구분).
 *
 * `id`는 type 판별 직후 payload 검증 이전에 추출해, bad_payload·forbidden·internal 응답도 상관 키를 실어
 * 클라이언트가 실패를 상관지을 수 있게 한다. unknown_type은 type 판별 이전이라 상관 키를 싣지 않는다.
 *
 * 검증 전에 꺼낸 값은 길이를 믿을 수 없어, 되돌려 싣는 두 값(`id`와 미등록 `type`)에 상관 키 상한을 직접 건다
 * (`readEchoableId`·`unregisteredTypeMessage`). 넘는 `id`는 스키마도 거부하므로 응답은 상관 키 없는 bad_payload다.
 *
 * 반환값은 `DispatchResult`다 — 핸들러가 성공(단일/다중 이벤트 또는 fire-and-forget)하면 `handled`,
 * 라우팅 레이어가 거부(unknown_type·bad_payload·forbidden·internal)하면 `rejected`를 태그해 셸이 idle
 * rearm 여부를 이 태그만으로 판단할 수 있게 한다. 두 outcome 모두 `events` 배열을 실으며, 핸들러 반환은
 * `normalizeHandlerEvents`가 배열로 정규화한다.
 *
 * `actor`는 이 명령을 실행하는 행위자 컨텍스트다. dispatch는 `permission`으로 actor의 명령 실행 자격을
 * 게이트한 뒤(권한 판정은 dispatch 레이어 책임 — Story 3), 통과한 명령만 핸들러에 그대로 전달한다.
 * 게임 규칙 판정(자원 소모·상태 전이 등)은 여전히 핸들러 책임이다.
 */
export function dispatch(
  registry: HandlerRegistry,
  parsed: unknown,
  actor: ActorContext,
  permission: PermissionPort,
): DispatchResult {
  const type = readStringField(parsed, 'type')
  if (type === undefined) {
    return {
      outcome: 'rejected',
      events: [makeErrorEvent('unknown_type', '알 수 없는 명령 type이다', undefined)],
    }
  }

  const handler = registry.get(type)
  if (handler === undefined) {
    return {
      outcome: 'rejected',
      events: [makeErrorEvent('unknown_type', unregisteredTypeMessage(type), undefined)],
    }
  }

  // 상관 키 `id`는 payload 검증 이전에 추출한다(빈 문자열도 유효 → typeof로 판별). 그래야
  // bad_payload·internal 응답도 상관 키를 실어 클라이언트가 실패를 상관지을 수 있다. 상한을 넘으면 없는 것으로 본다.
  const correlationId = readEchoableId(parsed)

  const parseResult = clientCommandSchema.safeParse(parsed)
  if (!parseResult.success) {
    return {
      outcome: 'rejected',
      events: [makeErrorEvent('bad_payload', BAD_PAYLOAD_MESSAGE, correlationId)],
    }
  }

  // 권한 레이어와 handler를 같은 격리 경계 안에서 실행한다 — dispatch의 containment 계약(라우팅 레이어의
  // 거부는 항상 DispatchResult로 반환, 예외 누출 없음)을 permission.check에도 확장한다. E3 permissive
  // 어댑터는 throw하지 않지만, E5의 실 RBAC 어댑터는 저장소 타임아웃·stale actor 등으로 throw할 수 있다 —
  // 그 예외가 dispatch를 탈출하면 correlationId를 잃고 셸의 일반 catch로 떨어지므로, 여기서 internal로
  // 격리해 상관 키를 실어 반환한다(handler throw와 동일 처리). check가 정상적으로 false를 반환하면
  // forbidden(자격 없음)으로, throw하면 internal(판정 실패)로 구분한다.
  try {
    // 권한 판정: 검증된 명령(parseResult.data)만 넘긴다(raw parsed 아님 — 검증된 명령만 자격을 판정한다).
    // safeParse 성공 후·handler 전에 위치해, 자격 없는 actor의 유효 명령을 handler에 도달시키지 않는다.
    // E3 permissive 어댑터는 항상 allow라 이 레이어는 inert다.
    if (!permission.check(parseResult.data, actor)) {
      return {
        outcome: 'rejected',
        events: [makeErrorEvent('forbidden', '이 명령을 실행할 권한이 없다', correlationId)],
      }
    }
    return { outcome: 'handled', events: normalizeHandlerEvents(handler(parseResult.data, actor)) }
  } catch {
    // permission.check·handler 예외를 이벤트로 격리한다. 원인은 클라이언트에 노출하지 않는다.
    return {
      outcome: 'rejected',
      events: [makeErrorEvent('internal', '명령 처리 중 서버 오류가 발생했다', correlationId)],
    }
  }
}
