import { spellByName, spellByNo, type ClientCommand, type RoomNode, type ServerEvent } from 'shared'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { checkTeachCaster, teach, type TeachFailure } from '../../magic/learning.js'
import { characterSpellsEvent } from '../characterSpellsEvent.js'
import { makeErrorEvent } from '../serverEvent.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { broadcastToObservers } from '../observerBroadcast.js'
import { isInvisibleTo } from '../../world/occupantVisibility.js'
import type { TeachHandlerDeps } from '../teachDeps.js'

/**
 * `progress:teach{target, ordinal?, spell, id?}` — 같은 방 사람에게 주문을 전수한다(오라클 `teach`,
 * `legacy/muhan/src/magic1.c:125-249`).
 *
 * ## 판정 순서 (magic1.c:135-235, teach-command D3)
 * ① 실명 → ② 침묵 → ③ 클래스(`checkTeachCaster`) → ④ 대상 해석(`resolveRoomPlayer`, 라이브 엔트리 없음 포함) →
 * ⑤ 주문 없음 → ⑥ 주문 모호(`spellByName`) → ⑦ 시전자 지식 → ⑧ 전수등급(`teach()`).
 * 원본은 대상을 찾기 전에 ①~③으로 거부하므로 시전자 게이트를 `teach()`에서 분리해 해석보다 먼저 부른다.
 * 각 거부는 원문 문구의 `error{rule_rejected}` 1개이고 상태를 바꾸지 않는다(D5).
 *
 * ## 자기 전수 (D4)
 * 원본 `find_crt`는 시전자 자신을 건너뛰지 않으므로 자기 이름으로 자신에게 전수할 수 있다. 이때 대상 통지
 * `progress:learned`와 `character:spells`는 송신하지 않고 반환값에 `progress:taught` 앞에 싣는다.
 *
 * ## 성공 처리 (스펙 §3.2)
 * ① 시전자 은신 해제(`F_CLR(PHIDDN)`, magic1.c:236 — 모든 게이트 뒤에만, D8) ② 대상 엔트리를 새 spells로 교체
 * (자기 전수면 ①의 해제 결과 엔트리에 실어 한 번만 — 옛 엔트리로 되쓰면 hidden이 되살아난다) ③ 대상만
 * write-behind 마킹(D6) ④ 대상 `progress:learned`(magic1.c:238 — 시전자가 대상에게 투명하면 원본 `%M`처럼
 * 이름을 가린다: `teacherName: null`)와 새 주문 목록 `character:spells`(따로 격리해 하나가 실패해도 다른
 * 하나를 보낸다) ⑤ 관찰자 `progress:teachObserved`(:244, 시전자·대상 제외, 투명 당사자를 못 보는 관찰자는
 * 건너뜀) ⑥ 시전자 `progress:taught`(:241) 반환.
 *
 * ## 플래그는 명령당 1회 합성한다
 * `composeCharacterFlags(live.character, now)`를 게이트와 리졸버 관찰자 flags에 같이 쓴다(`study.ts` 선례).
 */

type TeachCommand = Extract<ClientCommand, { type: 'progress:teach' }>

/** 거부 사유 — `teach()` 실패 6종과 해석 실패 두 종. */
type TeachRejectReason = TeachFailure | 'no-target' | 'ambiguous-spell'

/**
 * 거부 사유 → 원문 문구(magic1.c, 끝 마침표 제외 — 포트 관례). `Record`가 누락을 컴파일에서 막는다.
 * `unknown-spell`은 주문명 해석이 `found`일 때만 `teach()`를 부르므로 도달하지 않지만 ⑤ 문구로 둔다.
 */
const REJECT_MESSAGES: Record<TeachRejectReason, string> = {
  // magic1.c:142
  blind: '아무것도 보이지 않습니다!',
  // magic1.c:148
  silence: '당신은 한마디도 할수 없습니다!',
  // magic1.c:154
  class: '도술사와 불제자만이 전수시킬 수 있는 능력이 있습니다',
  // magic1.c:163
  'no-target': '그런 사람은 존재하지 않습니다',
  // magic1.c:182
  'unknown-spell': '그런 주문이 존재하지 않습니다',
  // magic1.c:187
  'ambiguous-spell': '주문이름이 이상합니다',
  // magic1.c:192
  knowledge: '당신은 아직 그런 주문을 터득하지 못했습니다',
  // magic1.c:213-232
  spllv: '그 주문을 다른 사람에게 전수시킬 수 없습니다',
}

/** 게이트를 모두 통과한 전수 — 성공 처리 입력. */
interface TeachPlan {
  readonly casterId: string
  readonly live: LiveCharacter
  readonly room: RoomNode
  readonly targetId: string
  readonly target: LiveCharacter
  readonly spellNo: number
  readonly spellName: string
  readonly spells: readonly number[]
}

const reject = (reason: TeachRejectReason, command: TeachCommand): ServerEvent =>
  makeErrorEvent('rule_rejected', REJECT_MESSAGES[reason], command.id)

/** 대상 지목 — 방 플레이어 해석과 라이브 엔트리 조회. 자기 지목이면 시전자 엔트리를 쓴다. */
function resolveTarget(
  deps: TeachHandlerDeps,
  command: TeachCommand,
  room: RoomNode,
  caster: { readonly id: string; readonly live: LiveCharacter; readonly flags: string },
): { readonly id: string; readonly live: LiveCharacter } | undefined {
  const observer = { characterId: caster.id, flags: caster.flags }
  const id = deps.resolveRoomPlayer(room, command.target, observer, command.ordinal)
  if (id === undefined) return undefined
  const live = id === caster.id ? caster.live : deps.liveRegistry.get(id)
  return live === undefined ? undefined : { id, live }
}

/** 게이트 ①~⑧ — 거부·조립 오류면 응답할 error 이벤트, 통과면 성공 처리 입력을 돌려준다. 부수 효과 없음. */
function judgeTeach(
  deps: TeachHandlerDeps,
  command: TeachCommand,
  casterId: string,
): ServerEvent | TeachPlan {
  const live = deps.liveRegistry.get(casterId)
  if (live === undefined) {
    return makeErrorEvent('internal', '캐릭터 라이브 상태를 찾을 수 없습니다', command.id)
  }
  const flags = composeCharacterFlags(live.character, deps.now())
  const casterFailure = checkTeachCaster({ class: live.character.class, flags })
  if (casterFailure !== null) return reject(casterFailure, command)

  const room = deps.resolveRoom(casterId)
  if (room === undefined) {
    return makeErrorEvent('internal', '현재 방을 찾을 수 없습니다', command.id)
  }
  const target = resolveTarget(deps, command, room, { id: casterId, live, flags })
  if (target === undefined) return reject('no-target', command)

  const match = spellByName(command.spell)
  if (match.kind === 'notFound') return reject('unknown-spell', command)
  if (match.kind === 'ambiguous') return reject('ambiguous-spell', command)

  const caster = { class: live.character.class, spells: live.character.spells, flags }
  const result = teach(caster, { spells: target.live.character.spells }, match.spellNo)
  if (result.failure !== null) return reject(result.failure, command)

  // teach()의 주문 존재 게이트가 카탈로그 멤버십을 확인했으므로 도달 불가 — 비-null 단언 대신 조립 오류로 격리한다.
  const entry = spellByNo(match.spellNo)
  if (entry === undefined) {
    return makeErrorEvent('internal', '주문 정보를 찾을 수 없습니다', command.id)
  }
  return {
    casterId,
    live,
    room,
    targetId: target.id,
    target: target.live,
    spellNo: match.spellNo,
    spellName: entry.koreanName,
    spells: result.spells,
  }
}

/** 성공 처리 ①~③ — 은신 해제, 대상 엔트리 교체, 대상 마킹. 교체한 대상 spells를 돌려준다. */
function commitTeach(deps: TeachHandlerDeps, plan: TeachPlan): readonly number[] {
  const current = deps.releaseStealth(plan.casterId) ?? plan.live
  const base = plan.targetId === plan.casterId ? current : plan.target
  // `[...]`는 타입 폭 맞춤이다 — teach()는 readonly 배열을, Character.spells는 가변 배열을 쓴다.
  const character = { ...base.character, spells: [...plan.spells] }
  deps.liveRegistry.register({ ...base, character })
  deps.markCharacterDirty(plan.targetId, character)
  return character.spells
}

/** 이름 해석 — 방 뷰와 같은 리졸버, 미해석이면 라이브 문서 이름으로 폴백한다(이벤트 이름은 빈 문자열 불가). */
function nameOf(deps: TeachHandlerDeps, id: string, live: LiveCharacter): string {
  const name = deps.resolveCharacterName(id)
  return name === undefined || name === '' ? live.character.name : name
}

/** 배운 사람에게 통지와 새 주문 목록을 보낸다 — 따로 격리해 하나가 실패해도 다른 하나를 보낸다. */
function sendToLearner(
  deps: TeachHandlerDeps,
  plan: TeachPlan,
  learned: ServerEvent,
  knownSpells: ServerEvent,
): void {
  const logError = safeLogError(deps.logger)
  const fields = { casterId: plan.casterId, targetId: plan.targetId }
  isolateCall(logError, { ...fields, step: 'learned' }, '전수 대상 통지 전송 실패 — 건너뛴다', () =>
    deps.sendToCharacter(plan.targetId, learned),
  )
  isolateCall(
    logError,
    { ...fields, step: 'spells' },
    '전수 대상 주문 목록 전송 실패 — 건너뛴다',
    () => deps.sendToCharacter(plan.targetId, knownSpells),
  )
}

/** 성공 처리 ④~⑥ — 대상·관찰자 통지와 시전자 응답. */
function notifyTeach(
  deps: TeachHandlerDeps,
  plan: TeachPlan,
  spells: readonly number[],
): readonly ServerEvent[] {
  const self = plan.targetId === plan.casterId
  const teacherName = nameOf(deps, plan.casterId, plan.live)
  const targetName = nameOf(deps, plan.targetId, plan.target)
  const { spellNo, spellName } = plan
  // 원본 print(crt_ptr->fd, "%M…")는 대상의 PDINVI로 투명한 시전자를 "누군가"로 가린다(io.c print·crt_str).
  // 자기 전수는 isInvisibleTo가 본인을 늘 보이게 판정하므로 이름이 그대로 실린다.
  const hiddenTeacher = isInvisibleTo(
    deps.resolveActorFlags(plan.casterId),
    deps.resolveActorFlags(plan.targetId),
    plan.casterId,
    plan.targetId,
  )
  const learned: ServerEvent = {
    type: 'progress:learned',
    teacherName: hiddenTeacher ? null : teacherName,
    spellNo,
    spellName,
    spells: [...spells],
  }
  const knownSpells = characterSpellsEvent(spells)
  if (!self) sendToLearner(deps, plan, learned, knownSpells)
  broadcastToObservers(deps, plan.room, plan.casterId, {
    observed: (name) => ({
      type: 'progress:teachObserved',
      teacherName: name,
      targetName,
      spellName,
    }),
    killed: false,
    logFields: { casterId: plan.casterId, targetId: plan.targetId },
    alsoExclude: self ? [] : [plan.targetId],
    // 투명한 대상을 못 보는 관찰자에게도 보내지 않는다(observerBroadcast 2a 필터).
    subjectIds: self ? [] : [plan.targetId],
  })
  const taught: ServerEvent = { type: 'progress:taught', targetName, spellNo, spellName }
  return self ? [learned, knownSpells, taught] : [taught]
}

/** `progress:teach` 핸들러 팩토리 — 판정은 `judgeTeach`, 성공 처리는 `commitTeach`·`notifyTeach`가 맡는다. */
export function createTeachHandler(deps: TeachHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // 라우터는 progress:teach에만 이 핸들러를 연결한다 — 형제 핸들러와 같은 방어선.
    if (command.type !== 'progress:teach') return undefined
    const plan = judgeTeach(deps, command, actor.characterId)
    if (!('targetId' in plan)) return plan
    const spells = commitTeach(deps, plan)
    return notifyTeach(deps, plan, spells)
  }
}
