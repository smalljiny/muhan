/**
 * 와이어 프로토콜 배럴 — 봉투·payload Zod 계약과 z.infer 파생 타입의 단일 출처.
 *
 * 영속 스키마(schema/)와 별개 모듈이다. 모든 프로토콜 타입은 z.infer로만 파생하며,
 * DOM 전역(Event·Command)과 충돌하지 않도록 ClientCommand·ServerEvent로 한정 명명한다.
 */
export {
  noArgsPayloadSchema,
  targetOrdinalPayloadSchema,
  targetSecondaryPayloadSchema,
  freeTextPayloadSchema,
  correlationIdFieldSchema,
  CORRELATION_ID_MAX,
  COMMAND_ID_MAX,
  COMMAND_TARGET_MAX,
  COMMAND_ORDINAL_MAX,
  CHAT_TEXT_MAX,
  CHARACTER_NAME_MAX,
  type NoArgsPayload,
  type TargetOrdinalPayload,
  type TargetSecondaryPayload,
  type FreeTextPayload,
} from './payloads.js'
export {
  normalizeChatText,
  containsForbiddenChatChars,
  containsForbiddenNameChars,
  stripForbiddenChatChars,
} from './chatText.js'
export {
  clientCommandSchema,
  doorActionSchema,
  shopActionSchema,
  merchantActionSchema,
  type ClientCommand,
  type DoorAction,
  type ShopAction,
  type MerchantAction,
} from './commands.js'
export { doorResultEventSchema, doorObservedEventSchema } from './doorEvents.js'
export { fellEventSchema, fellObservedEventSchema } from './fallEvents.js'
export { worldHideItemCommandSchema, type WorldHideItemCommand } from './hideItemCommands.js'
export {
  worldItemHidEventSchema,
  worldItemHideObservedEventSchema,
  type WorldItemHidEvent,
  type WorldItemHideObservedEvent,
} from './hideItemEvents.js'
export {
  worldSearchCommandSchema,
  worldTrackCommandSchema,
  type WorldSearchCommand,
  type WorldTrackCommand,
} from './searchTrackCommands.js'
export {
  worldSearchedEventSchema,
  worldSearchObservedEventSchema,
  worldTrackedEventSchema,
  worldTrackObservedEventSchema,
  type WorldSearchedEvent,
  type WorldSearchObservedEvent,
  type WorldTrackedEvent,
  type WorldTrackObservedEvent,
} from './searchTrackEvents.js'
export {
  worldPeekCommandSchema,
  worldStealCommandSchema,
  type WorldPeekCommand,
  type WorldStealCommand,
} from './peekStealCommands.js'
export {
  worldPeekedEventSchema,
  worldPeekNoticedEventSchema,
  worldPeekObservedEventSchema,
  worldStoleEventSchema,
  worldStealNoticedEventSchema,
  worldStealObservedEventSchema,
  type WorldPeekedEvent,
  type WorldPeekNoticedEvent,
  type WorldPeekObservedEvent,
  type WorldStoleEvent,
  type WorldStealNoticedEvent,
  type WorldStealObservedEvent,
} from './peekStealEvents.js'
export {
  pvpAttackedEventSchema,
  pvpReceivedEventSchema,
  pvpObservedEventSchema,
} from './pvpEvents.js'
export {
  magicPvpReceivedEventSchema,
  magicPvpObservedEventSchema,
  magicDebuffReceivedEventSchema,
} from './pvpMagicEvents.js'
export {
  shopListEventSchema,
  shopResultEventSchema,
  shopObservedEventSchema,
} from './shopEvents.js'
export {
  setOptionCommandSchema,
  clearOptionCommandSchema,
  quitCommandSchema,
  saveCommandSchema,
} from './accountCommands.js'
export {
  characterOptionsEventSchema,
  characterOptionClearedEventSchema,
  characterOptionSetEventSchema,
  sessionFarewellEventSchema,
  characterSavedEventSchema,
} from './accountEvents.js'
export { ALIAS_MAX_COUNT, ALIAS_NAME_MAX_BYTES, ALIAS_LINE_MAX_BYTES } from './aliasCommands.js'
export { ALIAS_EXPANDED_MAX_BYTES, ALIAS_SEGMENT_MAX, ALIAS_BODY_MAX } from './aliasCommands.js'
export { ALIAS_DELETE_NAME_MAX, ALIAS_TEXT, type AliasEntry } from './aliasCommands.js'
export { ALIAS_LIST_NAME_WIDTH } from './aliasCommands.js'
export {
  aliasNameSchema,
  aliasBodySchema,
  aliasEntrySchema,
  aliasListCommandSchema,
  aliasDefineCommandSchema,
  aliasDeleteCommandSchema,
} from './aliasCommands.js'
export { aliasTableEventSchema } from './aliasEvents.js'
export { legacyByteWidth, truncateLegacyBytes } from '../naming/legacyByteWidth.js'
export { legacyBytesSchema } from './legacyText.js'
export {
  chatMessageCommandSchema,
  chatActionCommandSchema,
  chatGlobalCommandSchema,
  chatTellCommandSchema,
  chatReplyCommandSchema,
  chatIgnoreCommandSchema,
} from './chatCommands.js'
export {
  chatSaidEventSchema,
  chatYellEchoedEventSchema,
  chatTellSentEventSchema,
  chatToldEventSchema,
  chatIgnoreListEventSchema,
  chatIgnoreChangedEventSchema,
  chatActedEventSchema,
  chatNoticeEventSchema,
} from './chatEvents.js'
export {
  SOCIAL_ACTION_VERBS,
  socialActionSchema,
  SOCIAL_ACTION_GROUP,
  TARGETED_GROUPS,
  NO_MODIFIER_GROUPS,
  NEVER_TARGET_GROUPS,
  type SocialActionVerb,
  type SocialActionGroup,
} from './socialActions.js'
export {
  selfBuffSkillSchema,
  selfBuffCommandSchema,
  meleeSkillSchema,
  meleeSkillCommandSchema,
  turnCooldownSkillSchema,
  turnCooldownSkillCommandSchema,
} from './skillCommands.js'
export {
  selfBuffResultEventSchema,
  selfBuffObservedEventSchema,
  selfBuffExpiredEventSchema,
  meleeSkillResultEventSchema,
  meleeSkillReceivedEventSchema,
  meleeSkillObservedEventSchema,
  turnCooldownOutcomeSchema,
  turnCooldownSkillResultEventSchema,
  turnCooldownSkillObservedEventSchema,
} from './skillEvents.js'
export { bankCommandSchema, type BankCommand } from './bankCommands.js'
export {
  recallCommandSchema,
  prepareCommandSchema,
  pushCommandSchema,
  type RecallCommand,
  type PrepareCommand,
  type PushCommand,
} from './movementCommands.js'
export { goCommandSchema, type GoCommand } from './movementCommands.js'
export {
  recalledEventSchema,
  recallObservedEventSchema,
  preparedEventSchema,
  prepareObservedEventSchema,
} from './movementEvents.js'
export {
  bankListEventSchema,
  bankObservedEventSchema,
  bankResultEventSchema,
  type BankListEvent,
  type BankObservedEvent,
  type BankResultEvent,
} from './bankEvents.js'
export {
  itemGiveCommandSchema,
  itemGiveGoldCommandSchema,
  type ItemGiveCommand,
  type ItemGiveGoldCommand,
} from './giveCommands.js'
export {
  itemGivenEventSchema,
  itemReceivedEventSchema,
  itemGiveObservedEventSchema,
  type ItemGivenEvent,
  type ItemReceivedEvent,
  type ItemGiveObservedEvent,
} from './giveEvents.js'
export {
  merchantListEventSchema,
  merchantResultEventSchema,
  merchantObservedEventSchema,
} from './merchantEvents.js'
export {
  infoResultEventSchema,
  infoObservedEventSchema,
  type InfoResultEvent,
  type InfoObservedEvent,
} from './infoEvents.js'
export {
  HP_BAR_CELLS_MAX,
  healthBarSchema,
  hpBarTierSchema,
  type HealthBar,
  type HpBarTier,
} from './healthBar.js'
export { roomViewShape, roomViewSchema, type RoomView } from './roomView.js'
export {
  mapViewCommandSchema,
  mapResultEventSchema,
  type MapViewCommand,
  type MapResultEvent,
  type MapRegionRef,
  type MapRoom,
  type MapExit,
} from './mapEvents.js'
export {
  itemUseVerbSchema,
  itemEquipVerbSchema,
  type ItemUseVerb,
  type ItemEquipVerb,
} from './inventoryItemView.js'
export { itemIncinerateCommandSchema, type ItemIncinerateCommand } from './incinerateCommands.js'
export {
  itemIncineratedEventSchema,
  itemIncinerateObservedEventSchema,
  type ItemIncineratedEvent,
  type ItemIncinerateObservedEvent,
} from './incinerateEvents.js'
export { itemTradeCommandSchema, TRADE_TEXT, type ItemTradeCommand } from './tradeCommands.js'
export {
  itemTradedEventSchema,
  itemTradeObservedEventSchema,
  type ItemTradedEvent,
  type ItemTradeObservedEvent,
} from './tradeEvents.js'
export { talkAskCommandSchema, TALK_TEXT, type TalkAskCommand } from './talkCommands.js'
export {
  talkRepliedEventSchema,
  talkObservedEventSchema,
  type TalkReply,
  type TalkSeenReply,
  type TalkActorAction,
  type TalkSeenAction,
  type TalkRepliedEvent,
  type TalkObservedEvent,
} from './talkEvents.js'
export {
  forgeVariantSchema,
  forgeOpenCommandSchema,
  forgeMakeCommandSchema,
  forgeNameProblem,
  FORGE_TEXT,
  FORGE_NAME_MIN_BYTES,
  FORGE_NAME_MAX_BYTES,
  type ForgeVariant,
  type ForgeOpenCommand,
  type ForgeMakeCommand,
} from './forgeCommands.js'
export {
  forgeComposingEventSchema,
  forgeMadeEventSchema,
  forgeObservedEventSchema,
  type ForgeComposingEvent,
  type ForgeMadeEvent,
  type ForgeObservedEvent,
} from './forgeEvents.js'
export {
  itemRenameCommandSchema,
  itemRememberCommandSchema,
  RENAME_REMEMBER_TEXT,
  ITEM_RENAME_MAX_BYTES,
  type ItemRenameCommand,
  type ItemRememberCommand,
} from './renameRememberCommands.js'
export {
  itemRenamedEventSchema,
  itemRenameObservedEventSchema,
  itemRememberedEventSchema,
  itemRememberObservedEventSchema,
  type ItemRenamedEvent,
  type ItemRenameObservedEvent,
  type ItemRememberedEvent,
  type ItemRememberObservedEvent,
} from './renameRememberEvents.js'
export {
  MEMO_LINE_MAX_BYTES,
  MEMO_INBOX_MAX,
  MEMO_PER_SENDER_MAX,
  MEMO_READ_LIMIT,
  MEMO_RECIPIENT_MAX,
  MEMO_TEXT,
  memoTextSchema,
  memoWriteCommandSchema,
  memoExceedsLimit,
} from './memoCommands.js'
export { memoViewSchema, type MemoView } from './memoEvents.js'
export {
  STAT_UPGRADE_TEXT,
  STAT_UPGRADE_WORDS,
  statUpgradeTargetSchema,
  statUpgradeCommandSchema,
  type StatUpgradeTarget,
  type StatUpgradeCommand,
} from './statUpgradeCommands.js'
export { statUpgradedEventSchema, type StatUpgradedEvent } from './statUpgradeEvents.js'
export { characterSpellsEventSchema, type CharacterSpellsEvent } from './spellListEvents.js'
export { combatStateEventSchema, type CombatStateEvent } from './combatStateEvents.js'
export {
  FINGER_TEXT,
  fingerLookupCommandSchema,
  type FingerLookupCommand,
} from './fingerCommands.js'
export { fingerResultEventSchema, type FingerResultEvent } from './fingerEvents.js'
export { adminRunCommandSchema, type AdminRunCommand } from './adminCommands.js'
export { adminResultEventSchema, type AdminResultEvent } from './adminEvents.js'
export {
  VOTE_TEXT,
  VOTE_CHOICES,
  VOTE_QUESTION_MAX,
  VOTE_QUESTION_TEXT_MAX,
  voteOpenCommandSchema,
  voteCastCommandSchema,
  type VoteOpenCommand,
  type VoteCastCommand,
} from './voteCommands.js'
export { voteComposingEventSchema, voteRecordedEventSchema } from './voteEvents.js'
export type { VoteComposingEvent, VoteRecordedEvent } from './voteEvents.js'
export { stripForbiddenNameChars, cleanGivenNameText, MAX_STACKED_MARKS } from './chatText.js'
export { appraiseTraitSchema, appraiseResultSchema } from './appraiseEvents.js'
export type { AppraiseTrait, AppraiseResult } from './appraiseEvents.js'
export {
  serverEventSchema,
  errorCodeSchema,
  inventoryItemViewSchema,
  isWellFormedMagicObserved,
  debuffEffectKindSchema,
  buffEffectKindSchema,
  unveilCauseSchema,
  wireAttackSchema,
  type ServerEvent,
  type ServerEventPayload,
  type MagicObservedEvent,
  type ErrorCode,
  type InventoryItemView,
  type SupportEffect,
  type SupportTarget,
  type DebuffEffectKind,
  type BuffEffectKind,
  type UnveilCause,
} from './events.js'
export {
  deliverySchema,
  itemDeliverySchema,
  ITEM_DELIVERIES,
  type SpellDelivery,
  type ItemDelivery,
} from './delivery.js'
export {
  wireSupportNoticeSchema,
  wireBuffNoticeSchema,
  wireDebuffNoticeSchema,
  type WireSupportNotice,
  type WireBuffNotice,
  type WireDebuffNotice,
} from './magicEvents.js'
export { characterSummarySchema, type CharacterSummary } from './session.js'
export {
  authSessionResponseSchema,
  createAuthSessionRequestSchema,
  type AuthSessionResponse,
  type CreateAuthSessionRequest,
} from './authSession.js'
export { PROTOCOL_VERSION } from './version.js'
export { checkCharacterName } from './characterName.js'
export type { NameRejectReason } from './systemEvents.js'
export {
  CREATION_STAT_MIN,
  CREATION_STAT_MAX,
  CREATION_STAT_TOTAL,
  LAST_CREATE_CLASS,
  LAST_CREATE_RACE,
  GENDER_CHOICES,
  WEAPON_CHOICES,
  ALIGNMENT_CHOICES,
  MAX_CHARACTERS_PER_ACCOUNT,
  DELETE_CONFIRM_VALUE,
} from './characterCreation.js'
export { RACE_STAT_MODIFIERS, applyRaceModifiers } from './raceModifiers.js'
// 표시 카탈로그 재노출: 브라우저 클라이언트가 node:fs 없는 이 경로로만 값을 import한다
export {
  CLASS_LABELS,
  RACE_LABELS,
  LEVEL_TITLES,
  classLabel,
  raceLabel,
  levelTitle,
  titleSteps,
} from '../naming/characterLabels.js'
export {
  HELP_COMMAND_NO,
  HELP_LINES_MAX,
  HELP_LINE_LENGTH_MAX,
  helpResultSchema,
  welcomeResultSchema,
} from './helpDocs.js'
export {
  MAILBOX_MAX_LETTERS,
  MAILBOX_READ_LIMIT,
  MAIL_MAX_LINES,
  MAIL_LINE_MAX_BYTES,
  MAIL_PER_SENDER_MAX,
  MAIL_RECIPIENT_MAX,
  MAIL_TEXT,
  mailLineSchema,
  mailRecipientSchema,
  mailComposeCommandSchema,
  mailSendCommandSchema,
  mailReadCommandSchema,
  mailDeleteCommandSchema,
} from './mailCommands.js'
export {
  mailLetterViewSchema,
  mailComposingEventSchema,
  mailSentEventSchema,
  mailLettersEventSchema,
  mailDeletedEventSchema,
  mailWaitingEventSchema,
  type MailLetterView,
} from './mailEvents.js'
export { GROUP_TEXT } from './groupText.js'
export {
  groupFollowCommandSchema,
  groupLoseCommandSchema,
  groupListCommandSchema,
  groupSayCommandSchema,
} from './groupCommands.js'
export {
  groupMemberViewSchema,
  groupFollowedEventSchema,
  groupLostEventSchema,
  groupMembersEventSchema,
  groupSaidEventSchema,
  groupNoticeEventSchema,
  type GroupMemberView,
  type GroupNotice,
} from './groupEvents.js'
export { MARRIAGE_TEXT } from './marriageText.js'
export {
  marriageMarryCommandSchema,
  marriageDivorceCommandSchema,
  marriageSayCommandSchema,
} from './marriageCommands.js'
export {
  marriageResultEventSchema,
  marriageNoticeEventSchema,
  marriageSaidEventSchema,
  type MarriageResult,
  type MarriageNotice,
} from './marriageEvents.js'
export { HOUSE_TEXT } from './houseText.js'
export { houseInviteCommandSchema } from './houseCommands.js'
export {
  HOUSE_INVITES_MAX,
  houseInviteListEventSchema,
  houseInviteChangedEventSchema,
} from './houseEvents.js'
export {
  FAMILY_TEXT,
  FAMILY_ID_MIN,
  FAMILY_ID_MAX,
  FAMILY_NAME_MAX_BYTES,
  FAMILY_DISSOLVED_BOSS,
  FAMILY_SUBSIDY_UNIT,
  FAMILY_LEAVE_FEE_MULTIPLIER,
  FAMILY_SUBSIDY_UNITS_MAX,
  FAMILY_NEWS_LINE_MAX_BYTES,
  FAMILY_NEWS_WRITE_MAX_LINES,
  FAMILY_NEWS_MAX_LINES,
  familyNameSchema,
  storedFamilyNameSchema,
} from './familyText.js'
export {
  FAMILY_COMMAND_SCHEMAS,
  familyJoinOpenCommandSchema,
  familyApplyCommandSchema,
  familyApproveCommandSchema,
  familyLeaveOpenCommandSchema,
  familyLeaveCommandSchema,
  familyExpelCommandSchema,
  familyWhoCommandSchema,
  familyMembersCommandSchema,
  familyListCommandSchema,
  familySayCommandSchema,
  familyNewsCommandSchema,
  familyNewsWriteCommandSchema,
  familyWarCommandSchema,
} from './familyCommands.js'
export { FAMILY_EVENT_SCHEMAS } from './familyEvents.js'
export { familyComposingEventSchema, familyResultEventSchema } from './familyEvents.js'
export { familyNoticeEventSchema, familyListingEventSchema } from './familyEvents.js'
export { familySaidEventSchema, familyNewsShownEventSchema } from './familyEvents.js'
export type { FamilyJoinEntry, FamilyResult } from './familyEvents.js'
export type { FamilyNotice, FamilyListingView } from './familyEvents.js'
export { QUEST_EVENT_SCHEMAS, QUEST_TEXT, questCompletedEventSchema } from './questEvents.js'
export {
  BOARD_TITLE_MAX_BYTES,
  BOARD_LINE_MAX_BYTES,
  BOARD_MAX_LINES,
  BOARD_LIST_LIMIT,
  BOARD_NUMBER_MAX,
  BOARD_TYPES,
  BOARD_TEXT,
  boardTitleSchema,
  boardTitleViewSchema,
  boardLineSchema,
  boardLinesSchema,
  boardListCommandSchema,
  boardComposeCommandSchema,
  boardPostCommandSchema,
  boardReadCommandSchema,
  boardDeleteCommandSchema,
} from './boardCommands.js'
export {
  boardEntryViewSchema,
  boardObservedActionSchema,
  boardListingEventSchema,
  boardComposingEventSchema,
  boardPostedEventSchema,
  boardArticleEventSchema,
  boardDeletedEventSchema,
  boardObservedEventSchema,
  type BoardEntryView,
} from './boardEvents.js'
export {
  CLASS_CHANGE_TEXT,
  classChangeOpenCommandSchema,
  classChangeCommandSchema,
  type ClassChangeOpenCommand,
  type ClassChangeCommand,
} from './classChangeCommands.js'
export {
  classChangeComposingEventSchema,
  classChangedEventSchema,
  type ClassChangeComposingEvent,
  type ClassChangedEvent,
} from './classChangeEvents.js'
export {
  TITLE_MAX_BYTES,
  DESCRIPTION_LINE_MAX_BYTES,
  DESCRIPTION_MAX_BYTES,
  DESCRIPTION_STORE_MAX_BYTES,
  TITLE_DESCRIPTION_TEXT,
  playerTitleTextSchema,
  storedTitleSchema,
  storedDescriptionSchema,
  showTitleCommandSchema,
  setTitleCommandSchema,
  clearTitleCommandSchema,
  setDescriptionCommandSchema,
} from './titleDescriptionCommands.js'
export { titleEventSchema, describedEventSchema } from './titleDescriptionEvents.js'
export {
  TITLE_CUT_BYTES,
  TITLE_COLOR_MARKS,
  displayTitle,
  renderPlayerTitle,
} from '../naming/playerTitle.js'
