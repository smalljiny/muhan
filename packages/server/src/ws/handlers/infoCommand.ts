import type { ClientCommand, RoomNode } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { judgeCompare } from '../../info/compare.js'
import { computeHpBar } from '../../info/enemyStatus.js'
import { INFO_MESSAGES } from '../../info/messages.js'
import { resolveUnwornObject } from '../../items/carriedTargetResolver.js'
import { F_ISSET, PBLIND } from '../../world/hexFlags.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { ActorContext } from '../actorContext.js'
import type { InfoHandlerDeps } from '../infoDeps.js'
import { resolveLiveScope, type HandlerResult } from './itemHandlerCommon.js'
import { runLook } from './infoLook.js'
import { runAppraise } from './infoAppraise.js'
import { ruleRejected } from './itemUseCommon.js'
import { runHealth, runInfoSheet } from './infoSheetCommand.js'
import { runWho, runWhois } from './infoWhoCommand.js'
import { runHelp, runWelcome } from './infoHelp.js'

/**
 * info:query 핸들러 — 정보 명령 비교(compare, command12.c:20)·상태(status, command8.c:1339)·시간(time,
 * command8.c:309)·봐(look, command2.c:34)·누구(who, command5.c:367)·사용자검색(whois, command5.c:503)을 원본 게이트 순서로 잇는다
 * (스펙 §3.1·§3.3, info-who-list 스펙 §3.3).
 *
 * ## 단계(첫 거부에서 멈추고, 여섯 명령 모두 부수효과가 없다)
 *   1. 시각 1회(`deps.now`) → 라이브·방 해석(없으면 `error{internal}`).
 *   2. 비교: 인자 없음 → P-flag 합성 → 미착용 소지품 해석(`resolveUnwornObject`, 계획 P1) → 종류 판정.
 *   3. 상태: P-flag 합성 → 실명(PBLIND, 인자 검사보다 먼저) → 인자 없음 → 방 몬스터 해석(`resolveRoomCreature`,
 *      투명 필터 포함 — 방 사람은 찾지 않는다, 스펙 D2) → 체력 막대(`computeHpBar`).
 *   4. 시간: 게임 시각(`deps.currentHour`)과 벽시계(`deps.wallClockMs`, 계획 P8)를 싣는다.
 *   5. 봐: 원본 `look`(command2.c:34) 판정 순서를 `runLook`(`infoLook.ts`)에 위임한다.
 *   6. 누구: `infoWhoCommand.runWho`에 위임 — 실명 → 라이브 레지스트리 전체를 진입 순으로 가시성 거르기.
 *   7. 사용자검색: `infoWhoCommand.runWhois`에 위임 — 빈 인자 → 이름 찾기 → 가시성 → 한 명 상세.
 *   8. 건강: `infoSheetCommand.runHealth`에 위임 — 실명 → 유효 최대치·방어력·상태 표지·경험치 게이지.
 *   9. 정보: `infoSheetCommand.runInfoSheet`에 위임 — 실명 검사 없이 능력치·무게·개수·숙련·주문·효과.
 *  10. 감정: `infoAppraise.runAppraise`에 위임 — 직업(인자보다 먼저) → 인자 없음 → 미착용 소지품 → 값 판정.
 *  11. 도움말·환영: `infoHelp.runHelp`·`runWelcome`에 위임 — 자원 로드(실패면 `error{internal}`) → 문서 한 편
 *      또는 원문 거부(help-welcome-commands 스펙 §3.4).
 *
 * 거부는 `error{rule_rejected, INFO_MESSAGES 원문}`이고 명령 `id`를 반향한다(계획 P7). 성공은 본인에게
 * `info:result` 1건이며 상관 키를 싣지 않는다.
 *
 * 라우터 모듈을 import하지 않는다(순환 방지) — 반환은 `HandlerResult`이고 시그니처는 라우터 `CommandHandler`와
 * 구조적으로 맞는다.
 */

export type InfoCommand = Extract<ClientCommand, { type: 'info:query' }>

type CompareCommand = Extract<InfoCommand, { action: 'compare' }>
type StatusCommand = Extract<InfoCommand, { action: 'status' }>

/** 라이브·방 해석을 통과한 명령 장면. */
interface InfoScene {
  readonly deps: InfoHandlerDeps
  readonly live: LiveCharacter
  readonly room: RoomNode
  readonly now: number
}

// ── 비교 ─────────────────────────────────────────────────────────────────────

/** 비교 — 인자 없음 → 미착용 소지품 해석 → 방어구·무기 판정(원본 obj_compare). */
function runCompare(scene: InfoScene, command: CompareCommand): HandlerResult {
  if (command.target === '') return ruleRejected(INFO_MESSAGES.compareNoArg, command.id)
  const flags = composeCharacterFlags(scene.live.character, scene.now)
  const pair = resolveUnwornObject(scene.live.inventory, command.target, flags, command.ordinal)
  if (pair === undefined) return ruleRejected(INFO_MESSAGES.compareNotCarried, command.id)
  const judgement = judgeCompare(pair.template, scene.live.character.class)
  const item = pair.template.name
  switch (judgement.kind) {
    case 'unsupported':
      return ruleRejected(INFO_MESSAGES.compareNotWeaponOrArmor, command.id)
    case 'armor':
      return {
        type: 'info:result',
        action: 'compare',
        item,
        kind: 'armor',
        minLevel: judgement.minLevel,
      }
    case 'weapon':
      return {
        type: 'info:result',
        action: 'compare',
        item,
        kind: 'weapon',
        minLevel: judgement.minLevel,
        perClass: judgement.perClass,
      }
  }
}

// ── 상태 ─────────────────────────────────────────────────────────────────────

/** 상태 — 실명 → 인자 없음 → 방 몬스터 해석 → 체력 막대(원본 enemy_status). */
function runStatus(scene: InfoScene, command: StatusCommand): HandlerResult {
  const flags = composeCharacterFlags(scene.live.character, scene.now)
  if (F_ISSET(flags, PBLIND)) return ruleRejected(INFO_MESSAGES.statusBlind, command.id)
  if (command.target === '') return ruleRejected(INFO_MESSAGES.statusNoArg, command.id)
  const creature = scene.deps.resolveRoomCreature(scene.room, command.target, flags, command.ordinal)
  if (creature === undefined) return ruleRejected(INFO_MESSAGES.statusNotFound, command.id)
  const { cells, tier } = computeHpBar(creature.hpcur, creature.hpmax)
  return { type: 'info:result', action: 'status', name: creature.name, cells, tier }
}

// ── 시간 ─────────────────────────────────────────────────────────────────────

/** 시간 — 게임 시각과 실제 시간 epoch ms를 그대로 싣는다(원본 prt_time, 문구는 클라이언트가 만든다). */
function runTime(deps: InfoHandlerDeps): HandlerResult {
  return {
    type: 'info:result',
    action: 'time',
    gameHour: deps.currentHour(),
    realTimeMs: deps.wallClockMs(),
  }
}

// ── 팩토리 ───────────────────────────────────────────────────────────────────

/** `info:query{action, target?, ordinal?, id?}` 명령 핸들러 팩토리. */
export function createInfoHandler(
  deps: InfoHandlerDeps,
): (command: ClientCommand, actor: ActorContext) => HandlerResult | undefined {
  return (command, actor) => {
    // defensive narrow — 라우터는 info:query에만 이 핸들러를 연결한다.
    if (command.type !== 'info:query') return undefined
    const now = deps.now()
    const scope = resolveLiveScope(deps, actor.characterId, command.id)
    if (!scope.ok) return scope.error
    const scene: InfoScene = { deps, live: scope.live, room: scope.room, now }
    switch (command.action) {
      case 'compare':
        return runCompare(scene, command)
      case 'appraise':
        return runAppraise(scene, command)
      case 'status':
        return runStatus(scene, command)
      case 'time':
        return runTime(deps)
      case 'look':
        return runLook(scene, command)
      case 'who':
        return runWho(deps, scope.live, now, command)
      case 'whois':
        return runWhois(deps, scope.live, now, command)
      case 'health':
        return runHealth(deps, scope.live, now, command)
      case 'info':
        return runInfoSheet(deps, scope.live, now, command)
      case 'help':
        return runHelp(deps, command)
      case 'welcome':
        return runWelcome(deps, command)
    }
  }
}
