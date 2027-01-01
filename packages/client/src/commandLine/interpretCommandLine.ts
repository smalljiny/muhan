// 명령 입력 줄 해석 진입점(스펙 §3.2) — 토크나이즈 → 동사 해석 → 핸들러 표로 위임한다.
// `!`로 시작하는 줄(직전 명령 반복, 범위 밖)·핸들러가 없는 동사는 passthrough로 돌려
// 기존 echo 경로에 맡긴다(D5). 다만 echo의 상한을 넘는 줄은 거부해 까닭을 보인다.
// #206의 다른 동사는 핸들러 표에 항목을 더해 얹는다.
// 말하기(say 항목)는 말하기 줄이면 trim한 원문, 아니면 동사 앞 원문을 방 말하기로 보낸다(command1.c:516-520·command2.c:650-659).
// 자유 텍스트 채팅 동사는 토크나이저 결과 대신 동사 앞 원문을 채팅 해석에 넘긴다(chat-channels-and-tell §3.11).
// 핵심 동사(이동·공격·주문·연마·수련·도망·숨어·잠력격발·소지품)는 버튼과 같은 와이어 명령으로 보낸다(command-line-core-verbs).
// 인자 있는 숨어·숨겨는 버튼이 없는 방 바닥 물건 숨기기(world:hideItem)다(hide-room-object 스펙 §3.5).

import { CHAT_TEXT_MAX } from 'shared/protocol'
import { interpretAccountCommand } from './interpretAccountCommand.js'
import { interpretAdminCommand, isAdminRun } from './interpretAdminCommand.js'
import { interpretAliasCommand } from './interpretAliasCommand.js'
import { interpretBankCommand } from './interpretBankCommand.js'
import {
  interpretChatCommand,
  interpretIgnoreCommand,
  interpretSayCommand,
  isChatHandler,
} from './interpretChatCommand.js'
import { interpretCoreVerbCommand } from './interpretCoreVerbCommand.js'
import * as titleDescription from './interpretTitleDescriptionCommand.js'
import { interpretDoorCommand } from './interpretDoorCommand.js'
import { interpretEquipCommand } from './interpretEquipCommand.js'
import { interpretGiveCommand } from './interpretGiveCommand.js'
import { interpretInfoCommand } from './interpretInfoCommand.js'
import { interpretHelpCommand } from './interpretHelpCommand.js'
import { interpretVoteCommand } from './interpretVoteCommand.js'
import { interpretItemCommand } from './interpretItemCommand.js'
import { interpretIncinerateCommand } from './interpretIncinerateCommand.js'
import { interpretTradeCommand } from './interpretTradeCommand.js'
import { interpretTalkCommand } from './interpretTalkCommand.js'
import { interpretForgeCommand } from './interpretForgeCommand.js'
import { interpretItemUseCommand } from './interpretItemUseCommand.js'
import { interpretMailCommand } from './interpretMailCommand.js'
import { interpretGroupCommand, interpretGroupSay } from './interpretGroupCommand.js'
import { interpretFamilyCommand, isFamilyHandler } from './interpretFamilyCommand.js'
import { interpretFamilySay } from './interpretFamilyCommand.js'
import { interpretMarriageCommand, interpretMarriageSay } from './interpretMarriageCommand.js'
import { interpretHouseCommand } from './interpretHouseCommand.js'
import { interpretBoardCommand } from './interpretBoardCommand.js'
import { interpretMeleeSkillCommand } from './interpretMeleeSkillCommand.js'
import { interpretTurnCooldownSkillCommand } from './interpretTurnCooldownSkillCommand.js'
import { interpretSearchTrackCommand } from './interpretSearchTrackCommand.js'
import { interpretPeekStealCommand } from './interpretPeekStealCommand.js'
import { interpretMerchantCommand } from './interpretMerchantCommand.js'
import { interpretMovementCommand } from './interpretMovementCommand.js'
import { interpretShopCommand } from './interpretShopCommand.js'
import { interpretSkillCommand } from './interpretSkillCommand.js'
import { interpretTeachCommand } from './interpretTeachCommand.js'
import * as renameRemember from './interpretRenameRememberCommand.js'
import { interpretMemoCommand } from './interpretMemoCommand.js'
import { interpretFingerCommand } from './interpretFingerCommand.js'
import { interpretStatUpgradeCommand } from './interpretStatUpgradeCommand.js'
import { interpretSocialVerb } from './interpretSocialAction.js'
import { MAP_COMMAND_TEXT } from './mapCommand.js'
import { resolveVerbEntry } from './resolveVerb.js'
import { isSpeech, tokenizeCommandLine, type ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

type CommandLineHandler = (parsed: ParsedCommandLine) => CommandLineInterpretation

/** 오라클 함수 이름 → 해석 핸들러. 동적 키 조회라 Map으로 두어 프로토타입 키에 걸리지 않게 한다. */
const HANDLERS: ReadonlyMap<string, CommandLineHandler> = new Map<string, CommandLineHandler>([
  ['get', (parsed) => interpretItemCommand('get', parsed)],
  ['drop', (parsed) => interpretItemCommand('drop', parsed)],
  ['give', interpretGiveCommand],
  ['wear', (parsed) => interpretEquipCommand('wear', parsed)],
  ['remove_obj', (parsed) => interpretEquipCommand('remove_obj', parsed)],
  ['ready', (parsed) => interpretEquipCommand('ready', parsed)],
  ['hold', (parsed) => interpretEquipCommand('hold', parsed)],
  ['equipment', (parsed) => interpretEquipCommand('equipment', parsed)],
  ['burn', interpretIncinerateCommand],
  ['trade', interpretTradeCommand],
  ['talk', interpretTalkCommand],
  ['forge', () => interpretForgeCommand('forge')],
  ['newforge', () => interpretForgeCommand('newforge')],
  ['drink', (parsed) => interpretItemUseCommand('drink', parsed)],
  ['readscroll', (parsed) => interpretItemUseCommand('readscroll', parsed)],
  ['zap', (parsed) => interpretItemUseCommand('zap', parsed)],
  ['use', (parsed) => interpretItemUseCommand('use', parsed)],
  ['openexit', (parsed) => interpretDoorCommand('openexit', parsed)],
  ['closeexit', (parsed) => interpretDoorCommand('closeexit', parsed)],
  ['unlock', (parsed) => interpretDoorCommand('unlock', parsed)],
  ['lock', (parsed) => interpretDoorCommand('lock', parsed)],
  ['picklock', (parsed) => interpretDoorCommand('picklock', parsed)],
  ['list', (parsed) => interpretShopCommand('list', parsed)],
  ['buy', (parsed) => interpretShopCommand('buy', parsed)],
  ['sell', (parsed) => interpretShopCommand('sell', parsed)],
  ['value', (parsed) => interpretShopCommand('value', parsed)],
  ['repair', (parsed) => interpretShopCommand('repair', parsed)],
  ['teach', interpretTeachCommand],
  ['selection', (parsed) => interpretMerchantCommand('selection', parsed)],
  ['purchase', (parsed) => interpretMerchantCommand('purchase', parsed)],
  ['obj_compare', (parsed) => interpretInfoCommand('obj_compare', parsed)],
  ['info_obj', (parsed) => interpretInfoCommand('info_obj', parsed)],
  ['enemy_status', (parsed) => interpretInfoCommand('enemy_status', parsed)],
  ['prt_time', (parsed) => interpretInfoCommand('prt_time', parsed)],
  ['look', (parsed) => interpretInfoCommand('look', parsed)],
  ['who', (parsed) => interpretInfoCommand('who', parsed)],
  ['whois', (parsed) => interpretInfoCommand('whois', parsed)],
  ['health', (parsed) => interpretInfoCommand('health', parsed)],
  ['info', (parsed) => interpretInfoCommand('info', parsed)],
  ['help', (parsed) => interpretHelpCommand('help', parsed)],
  ['welcome', (parsed) => interpretHelpCommand('welcome', parsed)],
  ['vote', () => interpretVoteCommand()],
  ['bank', (parsed) => interpretBankCommand('bank', parsed)],
  ['deposit', (parsed) => interpretBankCommand('deposit', parsed)],
  ['withdraw', (parsed) => interpretBankCommand('withdraw', parsed)],
  ['bank_inv', (parsed) => interpretBankCommand('bank_inv', parsed)],
  ['output_bank', (parsed) => interpretBankCommand('output_bank', parsed)],
  ['return_square', (parsed) => interpretMovementCommand('return_square', parsed)],
  ['prepare', (parsed) => interpretMovementCommand('prepare', parsed)],
  ['special', (parsed) => interpretMovementCommand('special', parsed)],
  ['haste', (parsed) => interpretSkillCommand('haste', parsed)],
  ['pray', (parsed) => interpretSkillCommand('pray', parsed)],
  ['power', (parsed) => interpretSkillCommand('power', parsed)],
  ['accurate', (parsed) => interpretSkillCommand('accurate', parsed)],
  ['meditate', (parsed) => interpretSkillCommand('meditate', parsed)],
  ['magic_stop', (parsed) => interpretTurnCooldownSkillCommand('magic_stop', parsed)],
  ['poison_mon', (parsed) => interpretTurnCooldownSkillCommand('poison_mon', parsed)],
  ['turn', (parsed) => interpretTurnCooldownSkillCommand('turn', parsed)],
  ['absorb', (parsed) => interpretTurnCooldownSkillCommand('absorb', parsed)],
  ['backstab', (parsed) => interpretMeleeSkillCommand('backstab', parsed)],
  ['circle', (parsed) => interpretMeleeSkillCommand('circle', parsed)],
  ['bash', (parsed) => interpretMeleeSkillCommand('bash', parsed)],
  ['kick', (parsed) => interpretMeleeSkillCommand('kick', parsed)],
  ['move', (parsed) => interpretMovementCommand('move', parsed)],
  ['go', (parsed) => interpretMovementCommand('go', parsed)],
  ['attack', (parsed) => interpretCoreVerbCommand('attack', parsed)],
  ['cast', (parsed) => interpretCoreVerbCommand('cast', parsed)],
  ['study', (parsed) => interpretCoreVerbCommand('study', parsed)],
  ['train', (parsed) => interpretCoreVerbCommand('train', parsed)],
  ['change_class', (parsed) => interpretCoreVerbCommand('change_class', parsed)],
  ['buy_states', (parsed) => interpretStatUpgradeCommand(parsed)],
  ['flee', (parsed) => interpretCoreVerbCommand('flee', parsed)],
  ['hide', (parsed) => interpretCoreVerbCommand('hide', parsed)],
  ['search', (parsed) => interpretSearchTrackCommand('search', parsed)],
  ['track', (parsed) => interpretSearchTrackCommand('track', parsed)],
  ['peek', (parsed) => interpretPeekStealCommand('peek', parsed)],
  ['steal', (parsed) => interpretPeekStealCommand('steal', parsed)],
  ['up_dmg', (parsed) => interpretCoreVerbCommand('up_dmg', parsed)],
  ['inventory', (parsed) => interpretCoreVerbCommand('inventory', parsed)],
  ['quit', (parsed) => interpretAccountCommand('quit', parsed)],
  ['savegame', (parsed) => interpretAccountCommand('savegame', parsed)],
  ['set', (parsed) => interpretAccountCommand('set', parsed)],
  ['clear', (parsed) => interpretAccountCommand('clear', parsed)],
  ['passwd', (parsed) => interpretAccountCommand('passwd', parsed)],
  ['ply_suicide', (parsed) => interpretAccountCommand('ply_suicide', parsed)],
  ['ignore', interpretIgnoreCommand],
  ['follow', (parsed) => interpretGroupCommand('follow', parsed)],
  ['lose', (parsed) => interpretGroupCommand('lose', parsed)],
  ['group', (parsed) => interpretGroupCommand('group', parsed)],
  ['marriage', (parsed) => interpretMarriageCommand('marriage', parsed)],
  ['divorce', (parsed) => interpretMarriageCommand('divorce', parsed)],
  ['invite', interpretHouseCommand],
  ['postsend', (parsed) => interpretMailCommand('postsend', parsed)],
  ['postread', (parsed) => interpretMailCommand('postread', parsed)],
  ['postdelete', (parsed) => interpretMailCommand('postdelete', parsed)],
  ['look_board', (parsed) => interpretBoardCommand('look_board', parsed)],
  ['writeboard', (parsed) => interpretBoardCommand('writeboard', parsed)],
  ['del_board', (parsed) => interpretBoardCommand('del_board', parsed)],
  ['moon_set', renameRemember.interpretRememberCommand],
])

const PASSTHROUGH: CommandLineInterpretation = { kind: 'passthrough' }
const REPEAT_PREFIX = '!'
/** 원본에 없어 포트가 정한 문구. */
export const COMMAND_LINE_TOO_LONG_TEXT = '명령이 너무 깁니다.'

/**
 * 원문 줄을 trim하고 마지막 공백 앞 부분(앞뒤 공백 제거)을 돌려준다. 공백이 없으면 빈 문자열이다.
 * 동사 분리 기준(마지막 `' '`)은 tokenizeCommandLine의 splitVerb와 같아야 한다 — 한쪽을 바꾸면 함께 바꾼다.
 */
function chatHeadOf(line: string): string {
  const trimmed = line.trim()
  const lastSpace = trimmed.lastIndexOf(' ')
  return lastSpace < 0 ? '' : trimmed.slice(0, lastSpace).trim()
}

/**
 * 줄 한 개를 아이템 명령·로컬 거부·passthrough 중 하나로 푼다. 던지지 않는다.
 * passthrough와 관리 명령은 원문을 그대로 실으므로, 그 상한을 넘으면 송신 검증이 말없이 버리기 전에 거부한다.
 */
export function interpretCommandLine(line: string): CommandLineInterpretation {
  const result = interpretLine(line)
  const carriesLine = result.kind === 'passthrough' || isAdminRun(result)
  return carriesLine && line.length > CHAT_TEXT_MAX ? reject(COMMAND_LINE_TOO_LONG_TEXT) : result
}

function interpretLine(line: string): CommandLineInterpretation {
  // 원본처럼 첫 글자만 본다 — 앞 공백이 있는 ` !…`는 펼치지 않고 일반 입력으로 해석한다(§3.8).
  if (line.startsWith(REPEAT_PREFIX)) return PASSTHROUGH
  if (line.trimStart() === MAP_COMMAND_TEXT) return command({ type: 'map:view' })
  const parsed = tokenizeCommandLine(line)
  const entry = resolveVerbEntry(parsed.verb)
  const handlerName = entry?.handler ?? null
  if (handlerName === 'say')
    return interpretSayCommand(isSpeech(line) ? line.trim() : chatHeadOf(line))
  if (titleDescription.isTitleDescriptionHandler(handlerName))
    return titleDescription.interpretTitleDescription(handlerName, parsed, line)
  if (isFamilyHandler(handlerName)) return interpretFamilyCommand(handlerName, parsed)
  if (entry?.handler === 'action') return interpretSocialVerb(entry.verb, parsed, chatHeadOf(line))
  if (handlerName === 'ply_aliases') return interpretAliasCommand(parsed, chatHeadOf(line))
  if (handlerName === 'gtalk') return interpretGroupSay(chatHeadOf(line))
  if (handlerName === 'm_send') return interpretMarriageSay(chatHeadOf(line))
  if (handlerName === 'family_talk') return interpretFamilySay(chatHeadOf(line))
  if (handlerName === 'chg_name') return renameRemember.interpretRenameCommand(parsed, line)
  if (handlerName === 'memo') return interpretMemoCommand(parsed, chatHeadOf(line))
  if (handlerName === 'pfinger') return interpretFingerCommand(parsed)
  if (isChatHandler(handlerName)) return interpretChatCommand(handlerName, chatHeadOf(line))
  const admin = interpretAdminCommand(handlerName, line, chatHeadOf(line))
  if (admin !== null) return admin
  const handler = handlerName === null ? undefined : HANDLERS.get(handlerName)
  return handler ? handler(parsed) : PASSTHROUGH
}
