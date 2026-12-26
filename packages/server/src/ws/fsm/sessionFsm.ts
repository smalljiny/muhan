import { MAX_CHARACTERS_PER_ACCOUNT, type CharacterSummary, type ServerEvent } from 'shared'
import {
  CharacterLimitError,
  CharacterNameTakenError,
  OwnershipError,
} from '../../auth/sessionAuthPort.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { createOptions } from './createOptions.js'
import { emitEntryView, type SessionLiveWorld } from './liveWorldEntry.js'
import {
  ConnectionState,
  CREATE_PROMPT_IDS,
  CREATE_SENTINEL,
  DELETE_CONFIRM_PROMPT_ID,
  DELETE_SELECT_PROMPT_ID,
  DELETE_SENTINEL,
  SELECT_CHARACTER_PROMPT_ID,
  type CreateCollected,
  type CreateStep,
  type FsmContext,
  type SessionContext,
  type StateHandler,
} from './sessionModel.js'
import {
  decideCharacterSelectInput,
  decideCreateInput,
  decideDeleteConfirmInput,
  decideDeleteTargetInput,
} from './sessionDeciders.js'

export type { SessionLiveWorld } from './liveWorldEntry.js'
export {
  ConnectionState,
  SELECT_CHARACTER_PROMPT_ID,
  CREATE_SENTINEL,
  DELETE_SENTINEL,
  DELETE_SELECT_PROMPT_ID,
  DELETE_CONFIRM_PROMPT_ID,
  DELETE_CONFIRM_VALUE,
  CREATE_CONFIRM_VALUE,
  CREATE_PROMPT_IDS,
  type CreateStep,
  type CreateCollected,
  type CreateProgress,
  type SessionContext,
  type FsmContext,
  type DeleteProgress,
  type StateHandler,
} from './sessionModel.js'
export {
  decideCharacterSelectInput,
  decideDeleteTargetInput,
  decideDeleteConfirmInput,
  decideCreateInput,
} from './sessionDeciders.js'

/**
 * 세션 FSM — 원작 `io->fn` 함수 포인터 상태머신을 대체하는 연결 상태 머신.
 *
 * 3층 아키텍처로 functional-core/imperative-shell를 확장한다. 상태 모델(`ConnectionState`·상수·context 타입)은
 * `sessionModel.ts`, 1층은 `sessionDeciders.ts`에 있고 이 파일은 2층·3층과 재내보내기를 담는다:
 *  1층 순수 decider(`decideCharacterSelectInput`·`decideCreateInput`, `sessionDeciders.ts`): (상태 기준) 프레임→결정.
 *      포트·emit·소켓 없음. plain-data 입력→결정으로 단위 테스트한다.
 *  2층 StateHandler(`stateHandlers`의 onEnter/handleInput): 포트를 호출하고 이벤트를 주입 `emit`으로만
 *      내보낸다(소켓 직접 접근 금지). 시드 어댑터 + 배열 수집 emit으로 소켓 없이 검증한다. create 핸들러는
 *      대화 상태(`ctx.createProgress`)를 읽고 써야 하므로 `FsmContext`도 인자로 받는다.
 *  3층 연결(`applyTransition`·`enterInitialState`·`handleSessionFrame`): ctx.state를 단일 지점에서
 *      변이하고 enter/exit 콜백을 실행한다. `gameFrame.ts`의 프레임 처리(셸)가 emit=safeSend를 주입해 호출한다.
 */

/** create 서브상태 prompt 이벤트를 만든다(step → 고정 promptId·createField kind). 고르는 단계는 선택지를 싣는다. */
function createFieldPrompt(step: CreateStep): ServerEvent {
  const options = createOptions(step)
  return {
    type: 'session:prompt',
    promptId: CREATE_PROMPT_IDS[step],
    kind: 'createField',
    ...(options !== undefined && { options }),
  }
}

/** session_state error 이벤트를 만든다(현재 상태에서 허용되지 않는 프레임). */
function sessionStateError(message: string): ServerEvent {
  return { type: 'error', code: 'session_state', message }
}

/** 이미 있는 이름이라는 error 이벤트를 만든다. */
function nameTakenError(): ServerEvent {
  return {
    type: 'error',
    code: 'rule_rejected',
    message: '이미 있는 이름입니다. 영문 대소문자만 다른 이름도 쓸 수 없습니다.',
  }
}

/** 캐릭터 자리가 없다는 error 이벤트를 만든다. */
function characterLimitError(): ServerEvent {
  return {
    type: 'error',
    code: 'rule_rejected',
    message: '캐릭터는 다섯까지 만들 수 있습니다. 새로 만들려면 먼저 캐릭터를 삭제하십시요.',
  }
}

/** 배치할 라이브 엔트리와 그것을 읽은 seam — 함께 있어야만 배치가 성립한다. */
interface LoadedEntry {
  readonly liveWorld: SessionLiveWorld
  readonly live: LiveCharacter
}

/**
 * 월드 진입 — session:entered를 발생시키고 command 상태를 반환한다.
 *
 * characterSelect의 기존 캐릭터 선택과 create 완주가 공유하는 단일 진입 지점이다(진입 이벤트·목적
 * 상태의 단일 출처). 향후 command 진입 부수효과(존재 등록 등)가 늘면 여기 한 곳만 고친다. 단, 진행
 * 데드라인 clear는 상태 대입과 순서가 맞아야 하므로 여기가 아니라 enterState의 command 분기에 있다
 * (enterCommand는 상태 대입 전에 실행되고, clear는 대입 시점에 일어난다).
 *
 * `enterWorld`를 **emit보다 먼저** 호출해 세션 레지스트리 등록/재연결을 확정한 뒤 이벤트를 발생시킨다
 * (등록 상태 확정 후 이벤트). outcome이 'resumed'(link-dead 재연결 rebind)면 session:resumed를,
 * 'entered'(신규 등록)면 session:entered를 발생시킨다. create 완주 경로도 이 함수를 공유하며 신규
 * 캐릭터는 link-dead일 수 없어 항상 'entered'다.
 *
 * 라이브 배치(Story 4): `loaded`가 주어지면(`hydrateAndEnter`가 로드) `enterWorld` **직후** place한다 —
 * register→place 순서를 이 함수가 담당해, caller가 순서를 어겨 옛 세션 종결(register가 트리거)이 새 배치를
 * 지우는 레이스를 만들 수 없게 한다(D-G 3). 등록이 옛 세션을 종결했으면 hydrate 결과가 아니라 그 세션이 정산한
 * 마지막 엔트리(`released`)를 배치한다(#421) — 저장 표시한 문서와 같은 진행이라 다시 읽지 않는다. place는 멱등이라
 * resumed·재-배치에서 no-op이다(D-G 1). 진입 뷰(world:room·inventory:snapshot·character:spells·character:stats)는
 * place가 돌려준 **유효 엔트리**에서 투영한다 — 등록된 엔트리가 있으면 그것이 진실이다(`emitEntryView`).
 * entered·resumed **양쪽 모두** 진입 뷰를 발생시킨다 — 재연결 클라도 command 상태에 진입해 자기 위치·인벤·배운
 * 주문·스탯이 필요하기 때문이다(D-C, 완료 기준은 진입 시점만 요구하나 resumed도 의도적으로 포함). 소켓 프레임 순서는
 * `session:* → world:room → inventory:snapshot → character:spells → character:stats`이다(#222 §3.5, 주문
 * 목록은 known-spells-event 스펙 §3.3).
 */
function enterCommand(
  session: SessionContext,
  characterId: string,
  loaded?: LoadedEntry,
): ConnectionState {
  const register = (): 'entered' | 'resumed' => session.enterWorld(characterId)
  const { result: outcome, released } =
    loaded === undefined
      ? { result: register(), released: undefined }
      : loaded.liveWorld.captureRelease(characterId, register)
  const placed = loaded?.liveWorld.place(released ?? loaded.live)
  session.emit(
    outcome === 'resumed'
      ? { type: 'session:resumed', characterId }
      : { type: 'session:entered', characterId },
  )
  if (loaded !== undefined && placed !== undefined) emitEntryView(loaded.liveWorld, placed, session.emit)
  return ConnectionState.command
}

/** 한 번의 진입에서 읽기 상한 — 정상이면 한 번 더 읽어 끝난다. 무한 반복을 막는 안전장치다. */
const MAX_HYDRATE_ATTEMPTS = 5

/**
 * 라이브 캐릭터를 읽고 월드에 들어간다 — 캐릭터 선택과 생성 완료가 공유한다. 소유가 확정된 **뒤**에만 부른다.
 *
 * hydrate는 부수효과가 없어(D-G 2) 읽은 결과를 그냥 버려도 된다. 읽는 사이 소켓이 닫혔으면 등록 없이 `stay`(현재
 * 상태)를 돌려준다 — 좀비 바인딩·형제 세션 evict를 막고 applyTransition도 no-op이 된다. 읽는 사이 같은 캐릭터의
 * 세션이 끝났으면 그 변경을 모르는 결과이므로 다시 읽는다(#421). 상한까지 낡았으면 던지고, 셸의 방어 catch가
 * error{internal}을 보낸다. 낡음 확인부터 place까지 await를 두지 않는다 — 두면 그 틈에 다른 세션이 끼어든다.
 * liveWorld 미주입이면 등록만 한다(T4.5).
 */
async function hydrateAndEnter(
  session: SessionContext,
  characterId: string,
  stay: ConnectionState,
): Promise<ConnectionState> {
  const { liveWorld } = session
  if (liveWorld === undefined) return session.isClosed() ? stay : enterCommand(session, characterId)
  for (let attempt = 0; attempt < MAX_HYDRATE_ATTEMPTS; attempt += 1) {
    const live = await liveWorld.hydrate(characterId)
    if (session.isClosed()) return stay
    if (liveWorld.isFresh(live)) return enterCommand(session, characterId, { liveWorld, live })
  }
  throw new Error(`월드 진입: ${MAX_HYDRATE_ATTEMPTS}번 읽는 동안 계속 세션 종결이 끼어들었다: ${characterId}`)
}

/**
 * 서브스텝 진행 단일 지점 — create 대화의 전진을 여기로 집중한다(BLOCKER 1 / Story 6 seam).
 *
 * create의 8단계(이름→…→확인) 전진은 create 상태 *내부*에서 일어나 applyTransition(enterState)이 못
 * 본다(handleInput이 create를 반환해 no-op 전이). 그 서브스텝 전진을 이 단일 명명 지점으로 모아,
 * Story 6의 데드라인 reaper가 상태전이(enterState)뿐 아니라 대화 진행도 훅해 rearm할 수 있게 한다
 * (인라인 변이면 훅할 곳이 없어 이름 입력 중인 클라가 대화 도중 reap된다). progress를 변이한 뒤
 * session.rearmDeadline()으로 진행 데드라인을 재설정한다.
 */
export function advanceCreate(
  ctx: FsmContext,
  session: SessionContext,
  nextStep: CreateStep,
  collected: CreateCollected,
): Promise<void> {
  ctx.createProgress = { step: nextStep, collected }
  session.rearmDeadline()
  // 현재는 동기 부수효과뿐이지만 async 캐스케이드의 awaitable 단일 지점으로 두어(호출부가 await),
  // Story 6의 데드라인 훅이 여기서 async 작업을 추가해도 호출부 시그니처가 변하지 않게 한다. non-async +
  // Promise.resolve — await 없는 async 키워드는 require-await에 걸리므로 명시 Promise로 반환한다.
  return Promise.resolve()
}

/** 생성 대화를 시작해도 되는지. 자리가 없으면 알리고, 세는 사이 닫혔으면 조용히 false다. */
async function canStartCreate(session: SessionContext): Promise<boolean> {
  const characters = await session.sessionAuth.listCharacters(session.account.accountId)
  if (session.isClosed()) return false
  const full = characters.length >= MAX_CHARACTERS_PER_ACCOUNT
  if (full) session.emit(characterLimitError())
  return !full
}

/**
 * 2층 characterSelect StateHandler.
 *
 * onEnter: 계정 캐릭터 목록을 조회해 characterList + 선택 prompt를 발생시키고, 미뤄 둔 오류가 있으면 그 뒤에
 * 보낸다(클라이언트는 session:prompt를 받으면 일시 오류를 지운다).
 * handleInput: decider로 프레임을 해석하고, select면 소유권을 포트로 검증해 통과 시 entered 발생 +
 * command 전이, create면 자리를 확인해 create로 전이(전이가 create.onEnter를 실행해 첫 prompt 발생)하거나
 * rule_rejected error + 유지, OwnershipError면 unauthorized error + 상태 유지, reject면 session_state error + 유지.
 * ctx는 onEnter가 `pendingSelectError`를 꺼낼 때만 쓴다.
 */
const characterSelectHandler: StateHandler = {
  async onEnter(ctx, session) {
    // 조회가 실패해도 남지 않게 기다리기 전에 비운다.
    const pendingError = ctx.pendingSelectError
    ctx.pendingSelectError = undefined
    const characters = await session.sessionAuth.listCharacters(session.account.accountId)
    session.emit({ type: 'session:characterList', characters })
    session.emit({
      type: 'session:prompt',
      promptId: SELECT_CHARACTER_PROMPT_ID,
      kind: 'selectCharacter',
      // create·delete 진입 옵션을 실어 클라가 매직값 하드코딩 없이 option.value를 되돌려 진입한다.
      options: [
        { value: CREATE_SENTINEL, label: '새 캐릭터 생성' },
        { value: DELETE_SENTINEL, label: '캐릭터 삭제' },
      ],
    })
    if (pendingError !== undefined) session.emit(pendingError)
  },
  async handleInput(_ctx, session, frame) {
    const decision = decideCharacterSelectInput(frame)
    if (decision.kind === 'reject') {
      session.emit(sessionStateError('현재 세션 단계에서 허용되지 않는 명령이다'))
      return ConnectionState.characterSelect
    }
    if (decision.kind === 'create' && !(await canStartCreate(session))) {
      return ConnectionState.characterSelect
    }
    if (decision.kind === 'create' || decision.kind === 'delete') {
      // 전이가 목적 상태의 onEnter를 실행해 서브상태 초기화 + 첫 prompt를 발생시킨다(create·delete 공통).
      return decision.nextState
    }

    // assertOwnership은 이제 Promise를 반환한다 — await해야 reject(OwnershipError)가 이 try에서 잡힌다.
    // await 없이 호출하면 rejected Promise가 이 동기 try를 빠져나가 셸의 방어 try/catch로 흘러가므로
    // unauthorized 매핑이 무력화된다.
    try {
      await session.sessionAuth.assertOwnership(session.account.accountId, decision.characterId)
    } catch (error) {
      if (error instanceof OwnershipError) {
        session.emit({ type: 'error', code: 'unauthorized', message: '해당 캐릭터에 대한 권한이 없다' })
        return ConnectionState.characterSelect
      }
      throw error
    }

    // assertOwnership을 통과해 소유가 증명된 **뒤**에만 로드한다(소유 미증명 캐릭터 로드 금지).
    return hydrateAndEnter(session, decision.characterId, ConnectionState.characterSelect)
  },
}

/** 이름 단계를 넘어가도 되는지. 쓸 수 없는 이름이면 알리고, 기다리는 사이 닫혔으면 조용히 false다. */
async function canLeaveNameStep(session: SessionContext, name: string): Promise<boolean> {
  const taken = await session.sessionAuth.isCharacterNameTaken(name)
  if (session.isClosed()) return false
  if (taken) session.emit(nameTakenError())
  return !taken
}

/**
 * 확정하는 순간 다른 연결이 이름을 먼저 만들었을 때 이름 단계로 되돌린다. 클라이언트는 session:prompt를
 * 받으면 일시 오류를 지우므로 prompt를 먼저 보낸다.
 */
async function returnToNameStep(ctx: FsmContext, session: SessionContext): Promise<ConnectionState> {
  if (session.isClosed()) return ConnectionState.create
  await advanceCreate(ctx, session, 'name', {})
  session.emit(createFieldPrompt('name'))
  session.emit(nameTakenError())
  return ConnectionState.create
}

/** 확정에서 자리가 없다고 거부되면 선택 화면으로 돌아간다. 오류는 characterSelect.onEnter가 보낸다. */
function returnToSelect(ctx: FsmContext, session: SessionContext): ConnectionState {
  if (session.isClosed()) return ConnectionState.create
  ctx.pendingSelectError = characterLimitError()
  return ConnectionState.characterSelect
}

/**
 * 2층 create StateHandler — 캐릭터 생성 다단 대화.
 *
 * onEnter: createProgress를 name 단계로 초기화(advanceCreate 경유)하고 첫 prompt(create:name)를 발생시킨다.
 * handleInput: reducer로 프레임을 해석해 — advance면 advanceCreate로 서브스텝을 전진(BLOCKER 1)하고 다음
 * prompt를 발생시킨 뒤 create를 유지, complete면 검증된 dto로 캐릭터를 생성(BLOCKER 2)·entered 발생 후
 * command로 전이, reject면 session_state error를 발생시키고 현재 단계를 유지한다. 확정에서 자리가 없으면
 * characterSelect로 돌아간다.
 * onExit: create를 이탈할 때 createProgress를 정리한다(create 밖에선 null 불변식).
 */
const createHandler: StateHandler = {
  async onEnter(ctx, session) {
    await advanceCreate(ctx, session, 'name', {})
    session.emit(createFieldPrompt('name'))
  },
  async handleInput(ctx, session, frame) {
    const progress = ctx.createProgress
    if (progress === null) {
      // create 상태인데 progress가 없으면 연결 불변식 위반. 조용한 no-op 대신 session_state로 응답한다.
      session.emit(sessionStateError('생성 대화 상태가 초기화되지 않았다'))
      return ConnectionState.create
    }

    const decision = decideCreateInput(progress, frame)
    if (decision.kind === 'reject') {
      session.emit(sessionStateError('현재 생성 단계에서 허용되지 않는 응답이다'))
      return ConnectionState.create
    }
    if (decision.kind === 'advance') {
      const { name } = decision.collected
      if (progress.step === 'name' && name !== undefined && !(await canLeaveNameStep(session, name))) {
        return ConnectionState.create
      }
      await advanceCreate(ctx, session, decision.nextStep, decision.collected)
      session.emit(createFieldPrompt(decision.nextStep))
      return ConnectionState.create
    }

    let summary: CharacterSummary
    try {
      summary = await session.sessionAuth.createCharacter(session.account.accountId, decision.dto)
    } catch (error) {
      if (error instanceof CharacterNameTakenError) return returnToNameStep(ctx, session)
      if (error instanceof CharacterLimitError) return returnToSelect(ctx, session)
      throw error
    }
    // createCharacter await 도중을 포함해 소켓이 닫혔으면 create에 머문다. 캐릭터는 이미 생성됐으므로 재접속 후
    // 선택하면 정상 진입한다.
    return hydrateAndEnter(session, summary.characterId, ConnectionState.create)
  },
  onExit(ctx) {
    ctx.createProgress = null
    // 동기 정리뿐이라 non-async로 두되 async onExit 계약(Promise 반환)에 맞춰 명시 Promise를 돌려준다.
    return Promise.resolve()
  },
}

/**
 * 2층 delete StateHandler — 자살(suicide) 서브플로우. 원작 command5.c suicide의 재설계 이식이다.
 *
 * 원작은 경고→암호 확인→"찐짜로? (찐짜로/뻥으로)" 재확인→무덤 이동(system("mv"))이었다. 재설계:
 * 암호는 Firebase가 담당하므로 제거하고, system() 셸은 주입 표면이라 삭제하며, 삭제는 소프트 삭제
 * (status='deleted')로만 한다(findByAccount가 제외해 재로그인이 막힌다 — SUICD 플래그 대체).
 *
 * 와이어는 프레임당 값 하나만 실으므로 대상 선택과 확인을 별도 프레임(별도 서브상태)으로 나눈다:
 *  onEnter: characterList + 삭제 대상 선택 prompt(selectCharacter)를 발생시킨다.
 *  handleInput 1단계(deleteProgress===null): session:selectCharacter로 대상을 받아 조기 assertOwnership
 *    (확인 화면 전 깔끔한 거부)한 뒤 deleteProgress에 저장하고 confirm prompt(createField)를 발생시킨다.
 *  handleInput 2단계(deleteProgress!==null): 「찐짜로」 정확 일치면 deleteCharacter(내부 이중 assert 포함)
 *    후 characterSelect 복귀(목록 재조회에서 삭제분 자연 제외), 그 외 값은 취소(재시도 아님)로 characterSelect
 *    복귀, 미일치 promptId(stale)는 reject로 delete 유지.
 *  onExit: deleteProgress를 정리한다(delete 밖에선 null 불변식 — create.onExit 미러).
 *
 * 모든 포트 await(assertOwnership·deleteCharacter) 뒤에는 isClosed 가드를 두어, await 도중 소켓이 닫혔으면
 * 상태 전이·부수효과 없이 현재 상태(delete)를 반환한다(죽은 연결에 emit·전이 금지 — Story 4 프레임-vs-close 패턴).
 */
const deleteHandler: StateHandler = {
  async onEnter(_ctx, session) {
    // 클라가 선택지를 표시할 수 있게 현재 목록을 다시 발생시키고, 삭제 대상 선택 prompt를 낸다.
    const characters = await session.sessionAuth.listCharacters(session.account.accountId)
    session.emit({ type: 'session:characterList', characters })
    session.emit({ type: 'session:prompt', promptId: DELETE_SELECT_PROMPT_ID, kind: 'selectCharacter' })
  },
  async handleInput(ctx, session, frame) {
    if (ctx.deleteProgress === null) {
      // 1단계: 삭제 대상 선택.
      const decision = decideDeleteTargetInput(frame)
      if (decision.kind === 'reject') {
        session.emit(sessionStateError('현재 삭제 단계에서 허용되지 않는 명령이다'))
        return ConnectionState.delete
      }
      // 조기 assert — 확인 화면을 보이기 전에 소유권을 검증한다. await하므로 OwnershipError가 이 try에서 잡힌다.
      try {
        await session.sessionAuth.assertOwnership(session.account.accountId, decision.characterId)
      } catch (error) {
        if (error instanceof OwnershipError) {
          session.emit({ type: 'error', code: 'unauthorized', message: '해당 캐릭터에 대한 권한이 없다' })
          return ConnectionState.characterSelect
        }
        throw error
      }
      // close-race 가드: assert await 도중 닫혔으면 대상 저장·confirm prompt 없이 현재 상태(delete)로 bail한다.
      if (session.isClosed()) return ConnectionState.delete
      ctx.deleteProgress = { targetId: decision.characterId }
      session.emit({ type: 'session:prompt', promptId: DELETE_CONFIRM_PROMPT_ID, kind: 'createField' })
      return ConnectionState.delete
    }

    // 2단계: 「찐짜로」 확인.
    const decision = decideDeleteConfirmInput(frame)
    if (decision.kind === 'reject') {
      // stale·미일치 promptId → 거부(현재 단계 유지, 재응답 가능).
      session.emit(sessionStateError('현재 삭제 단계에서 허용되지 않는 응답이다'))
      return ConnectionState.delete
    }
    if (decision.kind === 'cancel') {
      // 정확 일치 실패(「뻥으로」·근사값) → 취소(재시도 아님). characterSelect로 복귀(onExit가 deleteProgress 정리).
      return ConnectionState.characterSelect
    }

    // confirm: 정확히 「찐짜로」. deleteCharacter가 내부에서 소유권을 재확인(TOCTOU 방어)하고 소프트 삭제한다.
    await session.sessionAuth.deleteCharacter(session.account.accountId, ctx.deleteProgress.targetId)
    // close-race 가드: deleteCharacter await 도중 닫혔으면 상태 전이·부수효과 없이 현재 상태(delete)로 bail한다
    // (삭제는 이미 영속됐을 수 있으나 죽은 연결에서 characterSelect로 전이하지 않는다 — cleanup이 ctx째 폐기).
    if (session.isClosed()) return ConnectionState.delete
    // 삭제 성공 → characterSelect 복귀. onEnter가 목록을 재조회하면 삭제 캐릭터는 자연히 빠진다(직접 재발생 금지).
    return ConnectionState.characterSelect
  },
  onExit(ctx) {
    ctx.deleteProgress = null
    // 동기 정리뿐이라 non-async로 두되 async onExit 계약(Promise 반환)에 맞춰 명시 Promise를 돌려준다.
    return Promise.resolve()
  },
}

/**
 * 스텁 StateHandler 팩토리 — 셸이 라우터로 위임하는 command 상태의 자리표.
 *
 * command는 셸이 프레임을 라우터(dispatch)로 위임하므로 FSM handleInput이 실제로 도달하지 않지만,
 * `Record<ConnectionState, StateHandler>` 완전성을 위해 둔다. 도달하면 session_state error로 응답하고
 * 상태를 유지한다(조용한 no-op 방지).
 */
function stubHandler(state: ConnectionState): StateHandler {
  return {
    handleInput(_ctx, session) {
      session.emit(sessionStateError('현재 세션 단계에서 처리할 수 없는 명령이다'))
      // 포트 호출 없이 즉시 상태를 돌려주지만 async handleInput 계약(Promise 반환)에 맞춰 명시 Promise로 반환한다.
      return Promise.resolve(state)
    },
  }
}

/** 상태 → 처리기 연결표. 전이 부수효과는 각 처리기의 enter/exit·handleInput에 담긴다. */
export const stateHandlers: Record<ConnectionState, StateHandler> = {
  [ConnectionState.characterSelect]: characterSelectHandler,
  [ConnectionState.create]: createHandler,
  [ConnectionState.delete]: deleteHandler,
  [ConnectionState.command]: stubHandler(ConnectionState.command),
}

/**
 * ctx.state를 대입하고 목적 상태의 onEnter를 실행하는 단일 지점.
 *
 * ctx.state 대입은 이 함수에서만 일어난다(Lock D — Story 6 데드라인 reaper가 매 진입마다 여기 훅한다).
 * applyTransition·enterInitialState가 모두 이 함수를 거쳐 진입 부수효과를 일원화한다.
 *
 * 데드라인 seam: command(월드 진입, in-world 도달점)로 진입하면 진행 데드라인을 clear한다 — 이후 유휴는
 * 하트비트(물리 생존)가 관할하므로 논리 진행 데드라인은 불필요하다. 그 외 상태(characterSelect·create)로
 * 진입하면 rearm해 미진행 연결을 설정한다. create 진입 시 enterState rearm + onEnter의 advanceCreate rearm이
 * 이중 호출되나 무해하다(둘 다 같은 타이머를 새로 설정).
 */
async function enterState(
  ctx: FsmContext,
  session: SessionContext,
  state: ConnectionState,
): Promise<void> {
  ctx.state = state
  if (state === ConnectionState.command) {
    session.clearDeadline()
  } else {
    session.rearmDeadline()
  }
  await stateHandlers[state].onEnter?.(ctx, session)
}

/**
 * 3층 전이 적용 — handleInput이 반환한 다음 상태로 전이한다.
 *
 * 같은 상태면 no-op이라 onEnter를 다시 실행하지 않는다(reject·유지·create 서브스텝 전진 시 초기 이벤트
 * 재발생 방지). 다르면 현 상태 onExit → enterState(대입 + 다음 onEnter) 순으로 실행한다.
 */
export async function applyTransition(
  ctx: FsmContext,
  session: SessionContext,
  next: ConnectionState,
): Promise<void> {
  if (next === ctx.state) return
  await stateHandlers[ctx.state].onExit?.(ctx, session)
  await enterState(ctx, session, next)
}

/**
 * accept(핸드셰이크 완료) 시 characterSelect로 진입시킨다.
 *
 * 셸이 같은 message-handler 프레임 처리 안에서 await 호출해 characterList + prompt를 발생시키게 한다(setImmediate
 * 금지). 이제 async이나 셸의 per-connection 프레임 큐가 이 프레임 완결 뒤에만 다음 프레임을 태우므로 emit 순서·
 * 즉시성은 보존된다. ctx.state 초기값이 이미 characterSelect라도 enterState로 대입·onEnter를 명시 실행해 진입
 * 부수효과를 낸다.
 */
export async function enterInitialState(ctx: FsmContext, session: SessionContext): Promise<void> {
  await enterState(ctx, session, ConnectionState.characterSelect)
}

/**
 * 3층 결합 — 현재 상태 처리기로 프레임을 처리하고 그 결과 상태로 전이한다.
 *
 * 셸(`gameFrame.ts`)이 command 이전 상태의 pass 프레임에 대해 호출한다. handleInput이 이벤트를 emit하고 다음
 * 상태를 반환하면 applyTransition이 전이를 확정한다.
 */
export async function handleSessionFrame(
  ctx: FsmContext,
  session: SessionContext,
  frame: unknown,
): Promise<void> {
  const next = await stateHandlers[ctx.state].handleInput(ctx, session, frame)
  await applyTransition(ctx, session, next)
}
