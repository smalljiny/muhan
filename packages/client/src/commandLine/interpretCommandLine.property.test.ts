// 명령 줄 해석 property(스펙 §3.6·D12) — 임의 입력에서 던지지 않고, 만든 명령은 늘 클라이언트 명령
// 스키마를 통과하며, 로컬 거부 문구는 원본 문구 표 안에 있다.
import fc from 'fast-check'
import { clientCommandSchema } from 'shared/protocol'
import { BOARD_TEXT, HOUSE_TEXT, MEMO_TEXT, RENAME_REMEMBER_TEXT } from 'shared/protocol'
import { withJosa } from 'shared/naming'
import { describe, expect, it } from 'vitest'
import { ITEM_LOCAL_REJECT } from './interpretItemCommand.js'
import { ACCOUNT_LOCAL_REJECT } from './interpretAccountCommand.js'
import { CHAT_LOCAL_REJECT } from './interpretChatCommand.js'
import { COMMAND_LINE_TOO_LONG_TEXT, interpretCommandLine } from './interpretCommandLine.js'
import { CORE_VERB_LOCAL_REJECT } from './interpretCoreVerbCommand.js'
import { EQUIP_LOCAL_REJECT } from './interpretEquipCommand.js'
import { FAMILY_LOCAL_REJECT } from './interpretFamilyCommand.js'
import { GROUP_LOCAL_REJECT } from './interpretGroupCommand.js'
import { MARRIAGE_LOCAL_REJECT } from './interpretMarriageCommand.js'
import { GIVE_LOCAL_REJECT } from './interpretGiveCommand.js'
import { INCINERATE_LOCAL_REJECT } from './interpretIncinerateCommand.js'
import { MELEE_LOCAL_REJECT } from './interpretMeleeSkillCommand.js'
import { MERCHANT_LOCAL_REJECT } from './interpretMerchantCommand.js'
import { MOVEMENT_LOCAL_REJECT } from './interpretMovementCommand.js'
import { PEEK_STEAL_LOCAL_REJECT } from './interpretPeekStealCommand.js'
import { SHOP_LOCAL_REJECT } from './interpretShopCommand.js'
import { TALK_LOCAL_REJECT } from './interpretTalkCommand.js'
import { TURN_COOLDOWN_LOCAL_REJECT } from './interpretTurnCooldownSkillCommand.js'
import { ALIAS_TEXT, FINGER_TEXT, TITLE_DESCRIPTION_TEXT } from 'shared/protocol'
import { BANK_LOCAL_REJECT, BANK_VAULT_LOCAL_REJECT } from './interpretBankCommand.js'
import { DOOR_LOCAL_REJECT } from './interpretDoorCommand.js'
import { APPRAISE_NOT_CARRIED, INFO_LOCAL_REJECT } from './interpretInfoCommand.js'
import { ITEM_USE_LOCAL_REJECT } from './interpretItemUseCommand.js'
import { TEACH_LOCAL_REJECT } from './interpretTeachCommand.js'
import { TRADE_LOCAL_REJECT } from './interpretTradeCommand.js'
import { WHO_LOCAL_REJECT } from './interpretWhoCommand.js'

const REJECT_MESSAGES: ReadonlySet<string> = new Set(Object.values(ITEM_LOCAL_REJECT))
const EQUIP_REJECT_MESSAGES: ReadonlySet<string> = new Set(Object.values(EQUIP_LOCAL_REJECT))
const SHOP_REJECT_MESSAGES: ReadonlySet<string> = new Set(Object.values(SHOP_LOCAL_REJECT))
const MERCHANT_REJECT_MESSAGES: ReadonlySet<string> = new Set(Object.values(MERCHANT_LOCAL_REJECT))
const ACCOUNT_REJECT_MESSAGES: ReadonlySet<string> = new Set(Object.values(ACCOUNT_LOCAL_REJECT))
const CHAT_REJECT_MESSAGES: ReadonlySet<string> = new Set(Object.values(CHAT_LOCAL_REJECT))
const CORE_VERB_REJECT_MESSAGES: ReadonlySet<string> = new Set(Object.values(CORE_VERB_LOCAL_REJECT))
const MOVEMENT_REJECT_MESSAGES: ReadonlySet<string> = new Set(Object.values(MOVEMENT_LOCAL_REJECT))
const GROUP_REJECT_MESSAGES: ReadonlySet<string> = new Set(Object.values(GROUP_LOCAL_REJECT))
const MARRIAGE_MESSAGES: ReadonlySet<string> = new Set(Object.values(MARRIAGE_LOCAL_REJECT))
/** 접두 한 글자만으로도 인자 없음 거부에 닿는 나머지 동사의 문구. */
const PREFIX_VERB_REJECT_MESSAGES: ReadonlySet<string> = new Set([
  ...Object.values(GIVE_LOCAL_REJECT),
  ...Object.values(INCINERATE_LOCAL_REJECT),
  ...Object.values(MELEE_LOCAL_REJECT).flatMap((texts) => Object.values(texts)),
  ...Object.values(PEEK_STEAL_LOCAL_REJECT),
  ...Object.values(TALK_LOCAL_REJECT),
  ...Object.values(TURN_COOLDOWN_LOCAL_REJECT),
  BOARD_TEXT.deleteUsage,
  MEMO_TEXT.usage,
  RENAME_REMEMBER_TEXT.renameUsage,
])
/** 다글자 동사의 거부 문구 — 빠진 출처는 interpretCommandLine.rejectSources.test.ts가 잡는다. */
const OTHER_REJECT_MESSAGES: ReadonlySet<string> = new Set([
  ...Object.values(BANK_LOCAL_REJECT),
  ...Object.values(BANK_VAULT_LOCAL_REJECT),
  ...Object.values(DOOR_LOCAL_REJECT),
  ...Object.values(FAMILY_LOCAL_REJECT),
  ...Object.values(INFO_LOCAL_REJECT),
  ...Object.values(ITEM_USE_LOCAL_REJECT),
  ...Object.values(TEACH_LOCAL_REJECT),
  ...Object.values(TRADE_LOCAL_REJECT),
  ...Object.values(WHO_LOCAL_REJECT),
  APPRAISE_NOT_CARRIED,
  COMMAND_LINE_TOO_LONG_TEXT,
  // interpretTurnCooldownSkillCommand의 비공개 상수 TARGET_NOT_FOUND.
  '그런 괴물은 존재하지 않습니다.',
  // 공유 문구 표는 서버 응답 문구도 담아 해석기가 쓰는 항목만 넣는다.
  ALIAS_TEXT.lineTooLong,
  ALIAS_TEXT.nameTooLong,
  ALIAS_TEXT.notFound,
  ALIAS_TEXT.reservedName,
  BOARD_TEXT.outOfRange,
  FINGER_TEXT.noSuchUser,
  HOUSE_TEXT.badName,
  MEMO_TEXT.noSuchUser,
  RENAME_REMEMBER_TEXT.noSuchObject,
  RENAME_REMEMBER_TEXT.rememberUsage,
  TITLE_DESCRIPTION_TEXT.descriptionTooLong,
  TITLE_DESCRIPTION_TEXT.titleTooLong,
])

const WEAR_NOT_CARRIED_PREFIX = '당신은 '
const WEAR_NOT_CARRIED_SUFFIX = ' 가지고 있지 않습니다.'
const WEAR_NAME_MAX = 32

/**
 * 착용 지목 실패 보간 문구인지 — 가운데에서 조사 한 글자를 뺀 이름(길이 1~32)으로 문구를 다시 만들어 비교한다.
 * 이름에 줄 구분자가 남을 수 있어 정규식 `.`을 쓰지 않는다.
 */
function isWearNotCarriedMessage(message: string): boolean {
  const name = message.slice(WEAR_NOT_CARRIED_PREFIX.length, -(WEAR_NOT_CARRIED_SUFFIX.length + 1))
  const expected = `${WEAR_NOT_CARRIED_PREFIX}${withJosa(name, '을/를')}${WEAR_NOT_CARRIED_SUFFIX}`
  return message === expected && name.length >= 1 && name.length <= WEAR_NAME_MAX
}

const ITEM_VERBS = ['주워', '주', '가져', '꺼내', '꺼', '버려', '버', '넣어', '넣', '가']
const WORD_PARTS = [
  '사과',
  '보따리',
  '냥',
  '모두',
  '모든',
  '100',
  '0',
  '-',
  '-1',
  '99',
  '100000000000000000000',
  '#',
  'A',
  '😀',
]

// 아이템 동사·냥·모두·모든·숫자·#·-·공백을 섞은 문장.
const itemSentence = fc
  .tuple(
    fc.array(
      fc.oneof(
        fc.constantFrom(...WORD_PARTS),
        fc.string({ maxLength: 40 }),
        fc.integer().map(String),
      ),
      { maxLength: 9 },
    ),
    fc.constantFrom(' ', '  ', '#', ' # '),
    fc.constantFrom(...ITEM_VERBS),
    // 말하기 끝 글자는 say 갈래라 아이템 해석을 밟지 않는다 — 빈 끝을 대부분으로 둔다.
    fc.oneof(
      { arbitrary: fc.constant(''), weight: 9 },
      { arbitrary: fc.constantFrom(' ', '.', '!', '?'), weight: 1 },
    ),
  )
  .map(([parts, sep, verb, tail]) => `${parts.join(sep)} ${verb}${tail}`)

// 채팅 동사(원문 갈래·듣기거부)와 임의 원문·긴 본문·공백을 섞은 문장.
const CHAT_VERBS = ['잡담', '잡', '환호', '외쳐', '표현', '얘기', '이야기', '대답', '/', '듣기거부']
const chatSentence = fc
  .tuple(
    fc.array(
      fc.oneof(
        fc.constantFrom(...WORD_PARTS),
        fc.fullUnicodeString({ maxLength: 40 }),
        fc.constant('가'.repeat(600)),
      ),
      { maxLength: 4 },
    ),
    fc.constantFrom(' ', '  ', '\t', ' # '),
    fc.constantFrom(...CHAT_VERBS),
  )
  .map(([parts, sep, verb]) => `${parts.join(sep)} ${verb}`)

function assertWellFormed(line: string): void {
  const result = interpretCommandLine(line)
  if (result.kind === 'command') {
    expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
  } else if (result.kind === 'reject') {
    expect(
      REJECT_MESSAGES.has(result.message) ||
        EQUIP_REJECT_MESSAGES.has(result.message) ||
        SHOP_REJECT_MESSAGES.has(result.message) ||
        MERCHANT_REJECT_MESSAGES.has(result.message) ||
        ACCOUNT_REJECT_MESSAGES.has(result.message) ||
        CHAT_REJECT_MESSAGES.has(result.message) ||
        CORE_VERB_REJECT_MESSAGES.has(result.message) ||
        MOVEMENT_REJECT_MESSAGES.has(result.message) ||
        GROUP_REJECT_MESSAGES.has(result.message) ||
        MARRIAGE_MESSAGES.has(result.message) ||
        OTHER_REJECT_MESSAGES.has(result.message) ||
        PREFIX_VERB_REJECT_MESSAGES.has(result.message) ||
        isWearNotCarriedMessage(result.message),
    ).toBe(true)
  }
}

describe('interpretCommandLine properties', () => {
  it('never throws and yields schema-valid commands for arbitrary strings', () => {
    fc.assert(fc.property(fc.string(), assertWellFormed), { numRuns: 500 })
    fc.assert(fc.property(fc.fullUnicodeString(), assertWellFormed), { numRuns: 500 })
  })

  it('never throws and yields schema-valid commands for item-like sentences', () => {
    fc.assert(fc.property(itemSentence, assertWellFormed), { numRuns: 2000 })
  })

  it('never throws and yields schema-valid commands for chat-like sentences', () => {
    fc.assert(fc.property(chatSentence, assertWellFormed), { numRuns: 1000 })
  })

  // 임의 문자열이 드물게 뽑는 한 글자 접두를 전수로 고정한다 — 새 동사의 문구가 빠지면 늘 여기서 드러난다.
  it('한글 한 글자 입력은 모두 허용 판정을 통과한다', () => {
    for (let code = 0xac00; code <= 0xd7a3; code++) assertWellFormed(String.fromCharCode(code))
  })

  it.each<[string, string]>([
    ['입어', '뭘 입으실려구요?'],
    ['벗어', '뭘 벗고 싶으세요?'],
    ['무장', '무엇을 무장하시려구요?'],
    ['쥐어', '무엇을 쥐실려구요?'],
    ['사과 0 입어', '당신은 사과를 가지고 있지 않습니다.'],
    ['사과 100 입어', '당신은 사과를 가지고 있지 않습니다.'],
    ['사과 0 벗어', '당신은 그것을 입고 있지 않습니다.'],
    ['사과 0 무장', '당신은 그런 물건을 가지고 있지 않습니다.'],
    ['사과 0 쥐어', '당신은 그런 것을 가지고 있지 않습니다.'],
    ['사과\u2028나무 0 입어', '당신은 사과\u2028나무를 가지고 있지 않습니다.'],
    ['사과\u2029나무 100 입어', '당신은 사과\u2029나무를 가지고 있지 않습니다.'],
    ['사과\n나무 0 입어', '당신은 사과\n나무를 가지고 있지 않습니다.'],
    ['가'.repeat(32) + '나 0 입어', `당신은 ${'가'.repeat(32)}를 가지고 있지 않습니다.`],
  ])('장비 동사 결정적 입력 %j는 기대 문구로 거부되고 허용 판정을 통과한다', (line, message) => {
    expect(interpretCommandLine(line)).toEqual({ kind: 'reject', message })
    assertWellFormed(line)
  })
})
