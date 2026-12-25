import { spellByNo, type Character, type ClientCommand, type ServerEvent } from 'shared'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import type { MarkObjectDeleted } from '../../save/markObjectDeleted.js'
import { resolveCarriedObject } from '../../items/carriedTargetResolver.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { study, type StudyFailure } from '../../magic/learning.js'
import { characterSpellsEvent } from '../characterSpellsEvent.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { makeErrorEvent } from '../serverEvent.js'
import type { ReleaseStealth } from '../stealthRelease.js'

/**
 * study 핸들러 의존성 seam(전역 금지 — 인자 주입).
 *
 * `liveRegistry`는 라이브 캐릭터 단일 출처다. 핸들러가 소비하는 두 메서드 `get`·`register`만 요구한다
 * (최소 인터페이스) — `register`는 학습한 spells와 비법서를 뺀 인벤으로 엔트리를 교체하는 데 쓴다.
 * 소지품 이름 해석과 비법서 스탯(type·ndice·magicpower·flags)은 인벤 인스턴스 자신이 싣는다. `now`는 현재 절대 틱 seam으로, 관찰자 P-flag 합성 시점을 준다(worldClock 도메인).
 * `markCharacterDirty`·`markObjectDeleted`는 write-behind 영속화 seam으로, 성공 경로에서만 각 1회 소비한다.
 */
export interface StudyHandlerDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly now: () => number
  readonly markCharacterDirty: MarkCharacterDirty
  readonly markObjectDeleted: MarkObjectDeleted
  /** 은신 해제 헬퍼(#247) — 클래스 검사 뒤 연마하는 사람의 은신을 푼다. 다른 해제 지점과 같은 참조다(#3). */
  readonly releaseStealth: ReleaseStealth
}

/**
 * 거부 사유의 사람용 한국어 message — study() 실패 6종 + 해석 실패(`not-found`)를 빠짐없이 사상한다
 * (`Record`가 누락을 컴파일에서 막는다 — train 핸들러 `REJECT_MESSAGES` 선례).
 *
 * 문구는 오라클 `study`(`legacy/muhan/src/magic1.c:259-342`)를 따른다. 줄번호는 전부 **거부 메시지를
 * 출력하는 `print` 행**을 가리킨다(게이트 조건 행이 아니다 — 기준 통일). 두 곳만 오라클과 다르다:
 *  - `alignment`: 오라클 문구는 비법서가 화염에 휩싸여 사라졌다고 말하지만 이 포트는 아이템을
 *    소모하지 않으므로(아래 divergence ①) 그 서술을 쓰면 message가 거짓이 된다.
 *  - `no-spell`: 오라클에 대응 분기가 없다(그 입력은 `spllist[-1]`을 읽는다). study()가 추가한
 *    방어 게이트라 문구도 여기서 짓는다.
 */
const REJECT_MESSAGES: Record<StudyFailure | 'not-found', string> = {
  // magic1.c:296 — 1·2단 탐색이 모두 빈손일 때.
  'not-found': '그런 것을 소지하고 있지 않습니다',
  // magic1.c:274
  blind: '당신의 능력으로는 이 비법서를 연마할 수 없습니다',
  // magic1.c:301
  'not-a-book': '이것은 비법서가 아닙니다',
  // magic1.c:307
  level: '당신의 능력으로는 이 비법서의 내용을 파악하지 못해 연마할 수 없습니다',
  alignment: '당신의 성향과 맞지 않아 이 비법서를 연마할 수 없습니다',
  // magic1.c:324
  class: '당신의 직업상 이 비법을 연마할 수 없습니다',
  'no-spell': '이 비법서에는 익힐 수 있는 주문이 담겨 있지 않습니다',
}

/**
 * `progress:study{target, ordinal?, id?}` 명령을 실 주문 학습으로 연결하는 핸들러 팩토리.
 *
 * 게임 규칙 판정(PBLIND → SCROLL 여부 → 레벨 → 성향 → 클래스 → 주문 존재 6게이트와 지식 비트 세팅)은
 * 전부 `magic/learning`의 `study()`가, 대상 지목(인벤 → 착용 슬롯 2단 탐색·가시성 게이트·서수)은
 * `items/carriedTargetResolver`가 담당한다 — 핸들러는 라이브 상태 조회·flags 합성·결과 사상·영속 마킹만 한다.
 *
 * ## 관찰자 flags는 **1회만** 합성한다
 * `composeCharacterFlags(live.character, deps.now())`의 결과를 리졸버 `observerFlags`와 `StudyChar.flags`
 * 양쪽에 넘긴다. 두 번 합성하면 두 `now()` 사이에 타이머 효과가 만료돼, 가시성 판정(PDINVI)과 실명
 * 판정(PBLIND)이 서로 다른 시점을 보게 된다.
 *
 * ## 판정은 인스턴스 속성을 읽는다
 * SCROLL 게이트(type)·레벨(ndice)·주문 번호(magicpower)·flags는 `found.template`, 즉 인벤 인스턴스의
 * 투영(`projectStats`)에서 온다. v1 문서는 저장소 읽기 경계에서 저장값 우선으로 승격되므로, 저장 type이
 * 템플릿 type과 다르면 저장 type으로 판정한다(스펙 D9).
 *
 * ## 마킹 순서 — characters 먼저, objects 툼스톤 나중 (최선 노력, 스펙 §3.7·D16)
 * 성공 경로는 `markCharacterDirty` → `markObjectDeleted` 순으로 마킹한다. 캐릭터 문서에 지식 비트가
 * 먼저 남아야, 두 write 사이에 프로세스가 죽어도 "주문은 못 배웠는데 비법서만 사라진" 상태가 되지 않는다
 * (역순의 손실은 되돌릴 수 없고, 이 순서의 손실은 비법서가 남아 다시 연마하면 되는 자가 치유형이다 —
 * `study()`의 `setKnown`이 멱등이라 재연마가 안전하다).
 *
 * 이 순서는 **최선 노력**이며 원자성이 없다. 보장 범위는 비법서 objects 키(줍기 등으로 먼저 마킹된
 * upsert)의 상태에 따라 갈린다:
 *  - 없음(이미 저장된 비법서): 기존 저장 계약 그대로 — 두 키가 같은 flush에서 처음 마킹되고 큐가
 *    포화되지 않으면 마킹 순서가 write 시도 순서다(`save/saveEngine.ts` 헤더).
 *  - **tracker 대기**: 보장한다. `markObjectDeleted`는 꼬리 이동 seam(`markDirtyRelocating`)으로 마킹해
 *    대기 중인 같은 키를 캐릭터 마킹 뒤로 옮긴다(큐 포화 제외).
 *  - **큐 대기·수락 대기·write 진행 중**: 보장 밖이다. 툼스톤이 이미 큐에 있는 upsert 자리를 이어받아
 *    캐릭터 write보다 먼저 시도될 수 있고, 그 사이 중단되면 비법서가 사라지고 학습은 저장되지 않는다.
 * 같은 키의 최종 상태는 이와 별개로 항상 마지막 마킹(툼스톤)이다 — 큐가 낡은 upsert를 `superseded`로
 * 버린다(D17).
 *
 * ⚠ 이 핸들러는 주기 flush 경로(`markObjectDeleted`)만 쓰고 `saveNow`를 부르지 않는다. 주기 경로의
 * 툼스톤은 `ObjectRepository.deleteIfExists`로 쓰여 문서가 없어도 성공하므로(멱등 삭제), 재연마·중복
 * 마킹·미영속 비법서 삭제가 모두 무해하다. `saveNow`는 실패를 rethrow하는 즉시 경로라 이 핸들러의
 * 동기 계약에 맞지 않는다.
 *
 * ## 은신 해제 (#247)
 * 오라클은 클래스 검사(magic1.c:320-325) 뒤 `F_CLR(ply_ptr, PHIDDN)`(magic1.c:328)으로 은신을 푼다. `study()`
 * 판정 순서상 클래스 뒤 거부는 `no-spell`뿐이라, 성공과 `no-spell` 거부에서만 `releaseStealth`를 부른다.
 * 성공 경로의 엔트리 교체는 해제 헬퍼가 돌려준 엔트리 기준이다 — 옛 `live`로 되쓰면 hidden이 되살아난다.
 *
 * ## 미재현 divergence 2건
 * ① **성향 실패 시 방 낙하 보류** — 오라클은 `alignment` 실패 시 화염 문구를 내고 비법서를 손에서 떼어
 *    방 바닥에 떨어뜨린다(magic1.c:314-316, `del_obj_crt` + `add_obj_rom`). 이 포트는 거부만 하고 비법서를
 *    인벤에 잔류시킨다. **즉 alignment 거부는 아이템을 소모하지 않는다** — 다른 거부 사유와 동일하게 상태
 *    무변이다. 성향이 -1000..1000 스칼라로 움직이므로 이 차이는 **이제 관측된다**. 바닥 이동 표현은 이미
 *    있지만(사용 튕김이 `bounceUsedItem`으로 아이템을 방 바닥에 옮긴다), 연마용 튕김을 알릴 통지가 없다 —
 *    `item:bounced.action`에 `study`가 없어 와이어 변경이 필요하므로 후속으로 둔다.
 * ② **성공 시 방 브로드캐스트 미재현** — 오라클은 연마 성공을 방 전체에 알린다(magic1.c:333-334,
 *    `%M이 %1i의 내용을 읽고 연마합니다`). 이 핸들러는 발화자 본인에게만 `progress:studied`를 낸다.
 *    누락이 아니라 **와이어에 대응 이벤트가 없어서**다 — `ServerEvent`에 방 스코프 "누가 무엇을
 *    했다" 통지가 없다. 재현하려면 프로토콜 확장(version bump)이 선행돼야 한다. <!-- 추적 이슈: #116 -->
 *
 * ## 스탯 통지는 `character:stats`로 통일한다 (D10)
 * 공격·연마와 같은 스냅샷 이벤트를 성공 경로에 **덧붙인다** — `progress:studied`의 기존 필드는 한 글자도
 * 바꾸지 않는다(D15). 변환 규칙의 단일 출처는 `ws/characterStatsEvent.ts`이고 여기서 재구현하지 않는다.
 *
 * 변환 입력은 이 명령이 확정해 `liveRegistry.register`에 실은 그 `character`다. study()가 바꾸는 것은
 * `spells`뿐이라 지금은 시작 시점 문서로 변환해도 6필드 값이 같지만, 그것은 이 명령의 부수 효과가
 * 좁다는 우연이지 계약이 아니다. 확정 문서를 넘기는 쪽이 `progress:train`·`combat:attack`과 같은 규칙이다.
 *
 * 반환:
 *   - 성공 → `[progress:studied, character:spells, character:stats]`(모두 상태 이벤트라 correlationId 없음 — progress:trained 선례).
 *   - 게임 규칙 거부·대상 미해석 → `error{rule_rejected, message}` **1개**(id 있으면 correlationId 반향).
 *     상태가 안 바뀌었으므로 주문 목록과 스탯 스냅샷을 붙이지 않는다.
 *   - 라이브 미등록 actor → `error{internal}`(연결 격리 — 게임 규칙 거부와 구분).
 */
export function createStudyHandler(deps: StudyHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // (1) defensive narrow — router는 progress:study type에만 이 핸들러를 연결하므로 false 갈래는
    //     구조적으로 도달 불가한 방어선이다.
    if (command.type !== 'progress:study') return undefined

    // (2) 라이브 캐릭터 단일 출처 조회. 미등록 actor는 연마 불가 — internal로 격리한다.
    const live = deps.liveRegistry.get(actor.characterId)
    if (live === undefined) {
      return makeErrorEvent('internal', '캐릭터 라이브 상태를 찾을 수 없습니다', command.id)
    }

    // (3) 관찰자 P-flag를 1회 합성해 리졸버와 study() 양쪽에 같은 스냅샷을 넘긴다(위 헤더 참조).
    //     `now`도 1회만 읽어 응답 `character:stats`(유효 최대치)에 같은 시점을 쓴다.
    const now = deps.now()
    const observerFlags = composeCharacterFlags(live.character, now)

    // (4) 대상 지목 — 오라클 2단 탐색(인벤 find_obj → ready 착용 슬롯). `ordinal` 미지정은 리졸버
    //     기본값 1로 떨어진다(와이어 스키마가 하한 1을 강제하므로 0은 도달 불가).
    const found = resolveCarriedObject(
      live.inventory,
      command.target,
      observerFlags,
      command.ordinal,
    )
    if (found === undefined) {
      return makeErrorEvent('rule_rejected', REJECT_MESSAGES['not-found'], command.id)
    }

    // (5) 게임 규칙 판정 일체를 study()에 위임한다. 입력은 순수 필드 5개이고 반환은 새 spell store다
    //     (study()는 char·book을 변형하지 않는다).
    const result = study(
      {
        level: live.character.level,
        class: live.character.class,
        alignment: live.character.alignment,
        spells: live.character.spells,
        flags: observerFlags,
      },
      found.template,
    )

    // (6) 은신 해제(#247, magic1.c:328) — 클래스 검사 뒤라 성공과 `no-spell`만 푼다. 이후 엔트리 교체는
    //     해제된 엔트리(`current`) 기준이다. undefined(미연결 등)면 조회한 엔트리로 폴백한다.
    const current =
      result.failure === null || result.failure === 'no-spell'
        ? (deps.releaseStealth(actor.characterId) ?? live)
        : live

    // (7) 거부 — 게임 규칙 거부(D-D). `ok`가 boolean이라 그것으로는 `failure`가 좁혀지지 않으므로
    //     `failure`를 직접 판별한다(study() 계약상 `failure !== null`과 `!ok`는 동치다).
    //     study()는 거부 시 store를 그대로 돌려주므로 라이브 상태·마킹 모두 불변이다.
    if (result.failure !== null) {
      return makeErrorEvent('rule_rejected', REJECT_MESSAGES[result.failure], command.id)
    }

    // (8) 표시용 주문 이름. study()의 마지막 게이트가 카탈로그 멤버십을 이미 확인했으므로 여기서
    //     undefined는 도달 불가하지만, 비-null 단언 대신 조립 오류로 격리한다(계약이 갈리면 신호를 준다).
    const spellNo = found.template.magicpower - 1
    const entry = spellByNo(spellNo)
    if (entry === undefined) {
      return makeErrorEvent('internal', '주문 정보를 찾을 수 없습니다', command.id)
    }

    // (9) 라이브 엔트리 교체 — 학습한 spells를 실은 새 Character + 소모된 인스턴스를 뺀 새 인벤.
    //     `{ ...current }`로 나머지 필드를 그대로 옮긴다(train 핸들러 선례 — 새 객체를 통째로 만들면
    //     이 토픽 밖의 필드가 조용히 사라진다). stats·realm은 참조 그대로 실려 튜플 계약이 보존된다.
    //     `[...result.spells]`는 방어 복사가 아니라 타입 폭 맞춤이다 — study()는 `readonly number[]`를
    //     돌려주는데 `Character.spells`는 가변 `number[]`다(setKnown이 이미 새 배열을 준다).
    const character: Character = { ...current.character, spells: [...result.spells] }
    const inventory = current.inventory.filter((instance) => instance._id !== found.instance._id)
    deps.liveRegistry.register({ ...current, character, inventory })

    // (10) 영속 마킹 — characters 먼저, objects 툼스톤 나중(최선 노력, 위 헤더 "마킹 순서" 참조).
    deps.markCharacterDirty(actor.characterId, character)
    deps.markObjectDeleted(found.instance._id)

    return [
      {
        type: 'progress:studied',
        spellNo,
        spellName: entry.koreanName,
        spells: character.spells,
        consumedObjectId: found.instance._id,
      },
      // 배운 주문이 바뀐 알림 바로 뒤, 스탯 앞이다(known-spells-event 스펙 §3.3).
      characterSpellsEvent(character.spells),
      // 이 명령이 확정한 문서에서 변환한다(위 헤더 참조) — 라이브 엔트리에 실은 것과 같은 객체다.
      characterStatsEvent(character, now),
    ]
  }
}
