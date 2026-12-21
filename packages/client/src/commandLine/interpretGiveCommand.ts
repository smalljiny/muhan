// 오라클 give(command8.c:28-134)·give_money(:143-193)의 입력란 인자 해석(item-give-command 스펙 §3.4·D12).
// SOV — 마지막 단어가 동사이고 앞 두 인자만 읽는다(원본 str[1]·str[2]). 셋째 이후 인자와 동사 값은 버린다.
// 첫 인자가 냥 금액 형식이면 금화, 아니면 물건이다. 와이어가 받지 못하는 금액·서수와 인자 부족만
// 원본 문구로 로컬 거부한다. 원본 give에는 전체 지목이 없어 `모두`·`모든X`도 이름으로 보낸다.

import { isMoneyWord, parseAtolAmount, toArgNameForm, truncateTarget } from './argForms.js'
import type { ParsedArg, ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 클라이언트에서 끝나는 줘 거부의 원본 문구(스펙 §3.4). */
export const GIVE_LOCAL_REJECT = {
  noRecipient: '누구에게 주시려구요?',
  moneyNotPositive: '돈의 단위는 음수가 될수 없습니다.',
  moneyTooMuch: '당신은 그만큼의 돈을 가지고 있지 않습니다.',
  recipientMissing: '그런 사람은 여기 없어요!',
  itemMissing: '당신은 그런것을 갖고 있지 않습니다.',
} as const

type RecipientForm = { recipient: string; recipientOrdinal?: number }

/** 받는 쪽 지목 — 32자 절단·서수 1 생략. 서수가 범위 밖이면 null. */
function toRecipientForm(arg: ParsedArg): RecipientForm | null {
  const nameForm = toArgNameForm(arg)
  if (!nameForm) return null
  return nameForm.ordinal === undefined
    ? { recipient: nameForm.target }
    : { recipient: nameForm.target, recipientOrdinal: nameForm.ordinal }
}

/** give_money — 금액(:155-163)을 먼저, 받는 쪽(:173-176)을 나중에 본다. 냥 인자의 서수는 보지 않는다. */
function interpretGiveGold(word: string, recipientArg: ParsedArg): CommandLineInterpretation {
  const amount = parseAtolAmount(word)
  if (amount < 1) return reject(GIVE_LOCAL_REJECT.moneyNotPositive)
  if (amount > Number.MAX_SAFE_INTEGER) return reject(GIVE_LOCAL_REJECT.moneyTooMuch)
  const recipient = toRecipientForm(recipientArg)
  if (!recipient) return reject(GIVE_LOCAL_REJECT.recipientMissing)
  return command({ type: 'item:giveGold', amount, ...recipient })
}

/** give — 물건(:56-59)을 먼저, 받는 사람(:71-73)을 나중에 본다. */
function interpretGiveItem(itemArg: ParsedArg, recipientArg: ParsedArg): CommandLineInterpretation {
  const item = toArgNameForm(itemArg)
  if (!item) return reject(GIVE_LOCAL_REJECT.itemMissing)
  const recipient = toRecipientForm(recipientArg)
  if (!recipient) return reject(GIVE_LOCAL_REJECT.recipientMissing)
  return command({ type: 'item:give', ...item, ...recipient })
}

/** 줘 동사의 인자를 `item:give`·`item:giveGold` 또는 원본 거부 문구로 푼다. */
export function interpretGiveCommand(parsed: ParsedCommandLine): CommandLineInterpretation {
  const [first, second] = parsed.args
  if (!first || !second) return reject(GIVE_LOCAL_REJECT.noRecipient)
  // 냥 판정은 drop과 같이 잘린 첫 인자로 한다.
  const word = truncateTarget(first.word)
  return isMoneyWord(word) ? interpretGiveGold(word, second) : interpretGiveItem(first, second)
}
