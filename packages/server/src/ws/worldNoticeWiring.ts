import type { Character } from 'shared'
import { DM } from '../combat/constants.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import { isolateCall, safeLogError } from './isolate.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'
import { withMailNotice } from './mailNoticeWiring.js'
import { withFamilyEntry } from './familyEntryWiring.js'
import type { SessionEndContext } from './sessionLifecyclePort.js'
import {
  arrivedNotice,
  broadcastWorldNotice,
  departedNotice,
  type BuildWorldNotice,
} from './worldNotice.js'

/**
 * 입장·퇴장 공지 연결(스펙 §3.5, D11·D12·D13) — `createLiveWorldWiring` 결과를 감싸 라이브 배치(`entry.place`)와
 * 세션 종결(`lifecyclePort.onSessionEnd`)에서 전 서버 공지를 보낸다. `liveWorldWiring.ts`·`sessionFsm.ts`·
 * `resolveDisconnect.ts`·`sessionLifecycle.ts`는 바꾸지 않는다.
 *
 * - 입장: 내부 `place` 호출 **전** 레지스트리에 없던 캐릭터만 새 배치다 — link-dead 재연결(rebind)은 엔트리가
 *   남아 있어 공지하지 않고, 같은 캐릭터 새 로그인(evict)은 종결이 엔트리를 해제한 뒤 배치되어 공지한다.
 *   입장자 본인은 받지 않는다 — `place`가 `session:entered` emit 앞에서 불려 진입 이벤트 순서를 깨기 때문이다.
 * - 퇴장: 사유 `shutdown`은 공지하지 않는다. 내부 종결이 엔트리를 해제하므로 이름·class·DM 투명 여부를 호출
 *   **전에** 읽고, 내부 호출 뒤(던져도) 공지한다. 내부 예외는 그대로 전파한다.
 * - 둘 다 잡담듣기 거부(`noBroadcast`) 수신자를 뺀다(원본 `broadcast`의 PNOBRD). DM·DM 투명 캐릭터는 공지하지
 *   않는다. 공지 송신 실패는 격리해 배치·종결 흐름으로 새지 않게 한다.
 *
 * 묶음의 다른 필드와 `liveWorldBinding`의 `entry` 외 필드, `entry.hydrate`·`entry.release`는 같은 참조로 둔다
 * (liveWorldWiring 불변식 #3 — `wrapLiveEntryWithCombat`의 스프레드 선례).
 */
export function withWorldNotices(wiring: LiveWorldWiring): LiveWorldWiring {
  const { castDeps } = wiring
  const binding = wiring.liveWorldBinding
  const innerEntry = binding.entry
  const innerPort = wiring.lifecyclePort

  const announce = (build: BuildWorldNotice, characterId: string, msg: string): void => {
    const logError = safeLogError(castDeps.logger)
    // 순회 전 예외(레지스트리 조회 등)도 배치·종결 흐름으로 새지 않게 격리한다.
    isolateCall(logError, { characterId }, msg, () => {
      broadcastWorldNotice(
        {
          liveRegistry: castDeps.liveRegistry,
          sendToCharacter: castDeps.sendToCharacter,
          logError,
        },
        build,
        { refuseNoBroadcast: true, exclude: characterId },
      )
    })
  }

  const place = (live: LiveCharacter): LiveCharacter => {
    const characterId = live.character._id
    const isNew = castDeps.liveRegistry.get(characterId) === undefined
    const placed = innerEntry.place(live)
    if (isNew && announcesPresence(placed.character)) {
      const event = arrivedNotice(placed.character)
      announce(() => event, characterId, '입장 공지 송신 실패')
    }
    return placed
  }

  const onSessionEnd = (ctx: SessionEndContext): void => {
    if (ctx.reason === 'shutdown') {
      innerPort.onSessionEnd(ctx)
      return
    }
    const leaving = castDeps.liveRegistry.get(ctx.characterId)?.character
    const name = leaving !== undefined && announcesPresence(leaving) ? leaving.name : undefined
    try {
      innerPort.onSessionEnd(ctx)
    } finally {
      if (name !== undefined) {
        const event = departedNotice(name)
        announce(() => event, ctx.characterId, '퇴장 공지 송신 실패')
      }
    }
  }

  return withMailNotice(withFamilyEntry({
    ...wiring,
    liveWorldBinding: { ...binding, entry: { ...innerEntry, place } },
    lifecyclePort: { onSessionEnd },
  }))
}

/** 입장·퇴장 공지 대상 — DM(class 12) 미만(SUB_DM까지)이고 DM 투명이 아닌 캐릭터. */
function announcesPresence(character: Pick<Character, 'class' | 'dmInvisible'>): boolean {
  return character.class < DM && character.dmInvisible !== true
}
