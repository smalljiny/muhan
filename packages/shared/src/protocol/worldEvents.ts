import { z } from 'zod'
import { occupantRefShape } from './occupantRef.js'
import { hasPairedExitPlaces, roomViewShape } from './roomView.js'

/**
 * 방 스냅샷·입퇴장·은신·투명 해제 이벤트와 해제 원인. events.ts가 상한에 가까워 doorEvents.ts 선례대로 따로 둔다.
 */

/**
 * 투명 해제 원인(#229) — world:unveiled의 cause. 오라클 해제 지점(공격 주문 offensive_spell, 디버프 4종, 근접 공격)
 * 마다 방·본인 원문이 달라 클라이언트가 이 값으로 문구를 고른다. 지원·이혼대법·백치술·버프는 해제하지 않는다.
 */
export const unveilCauseSchema = z.enum([
  'offensive',
  'befuddle',
  'blind',
  'fear',
  'silence',
  'attack',
  // 직업 전투 기술(기습·교란·맹공·차기)·훔쳐 — 근접 공격과 달리 "드러납니다" 시제다(melee-attack-skills D9).
  'skill',
  // 직업 대기 공유 기술(혈도봉쇄·독살포·방혼술·흡성대법) — "나타나기 시작합니다" 문구다(turn-cooldown-skills D11).
  'turnCooldown',
])

// 방 통지 — 이동/입장 성공 시 본인에게 1회 발생하는 방 스냅샷. 몬스터가 죽으면 같은 방의 다른
// 점유자에게도 방 스냅샷이 간다 — 공격 명령 경로에서는 공격자를 제외하고(핸들러 반환으로 받는다),
// tick 경로에서는 점유자 전원에게 간다(#186 D5). 방 id·이름·설명·출구 이름 목록에
// 더해 눈에 보이는 점유자·바닥 아이템·몬스터, 수련장의 직업, 시설을 싣는다(서버 `projectRoomView`가 오라클 방 표시 규칙으로
// 숨김 개체·비밀 출구를 이미 걸러 낸다). 스냅샷이지 실시간 델타가 아니다 — 다른 사람의 입·퇴장 델타는
// world:presence가 담당하고, 점유자 목록은 다음 world:room 스냅샷에서 다시 수렴한다.
//
// `name`·`longDesc`는 빈 문자열이 유효하다 — 기준 월드 데이터에 빈 name 97방·빈 longDesc 433방이
// 실재하며, 대체 문구('이름 없는 곳'·'설명이 없다.') 선택은 표시 계층의 관심사다.
// `exits`는 이름 문자열 배열을 유지한다 — 문 잠김·닫힘 상태를 노출하지 않고, 버튼을 눌러 막히면
// 서버가 error{rule_rejected}로 답한다(OQ3). `shortDesc`는 2341방 중 2327방이 빈 문자열이라 싣지 않는다.
// `occupants`는 본인을 포함한다 — 본인 제외는 클라이언트가 수행한다.
//
// `refresh`는 플레이어 조작 없이 같은 방 표시만 다시 보낸 스냅샷의 표지다 — 틱 처리(배회 몬스터 등장·
// 퇴장, scavenge)가 바꾼 방을 점유자에게 다시 보낼 때만 `true`를 싣고, 이동·진입·처치 경로 스냅샷은
// 싣지 않는다. 클라이언트는 이 표지가 있으면 방 목록은 교체하되 직전 조작의 일시 오류는 지우지 않는다.
//
// `obscured`('dark'|'blind')는 어둠·실명으로 방을 볼 수 없다는 표지다 — 있으면 서버가 내용 필드를
// 비우고 클라이언트는 원문 문구만 그린다.
export const worldRoomEventSchema = z
  .strictObject({
    type: z.literal('world:room'),
    ...roomViewShape,
    refresh: z.literal(true).optional(),
  })
  .refine(hasPairedExitPlaces)

// 방 입·퇴장 통지 — 같은 방의 다른 사람이 들어오거나 나갈 때 그 방에 있는 수신자에게 발생하는 델타.
// roomId는 통지가 일어난 방(수신자가 지금 있는 방)이다.
//
// change는 여섯 변화의 판별 유니온이다:
// - moved-out(이동 퇴장): 걸어서 또는 도망으로(`fled`) 이 방을 떠났다. direction은 원본 `%s`에 들어가는 출구 이름(ExitEdge.name)
//   그대로이며 moved-out에만 있고 비어 있을 수 없다. fled는 도망(combat:flee)으로 떠났는지다 — 표시 문구만
//   가르고 점유자 목록 갱신은 같다. 생산자가 빠뜨리지 않도록 필수이며 moved-out에만 있다(v19).
// - moved-in(이동 도착): 다른 방에서 걸어서 이 방에 도착했다.
// - entered(접속 진입): 접속하며 이 방에 나타났다.
// - exited(세션 종료): 세션이 끝나 이 방에서 사라졌다. 원본이 알리지 않으므로 announce는 항상 false다.
// - concealed(은신 시작): 같은 방에서 숨어에 성공해 관찰자에게 보이지 않게 됐다(v20, #247). 수신자의
//   점유자 목록에서 뺀다. 원본은 목록 변화를 따로 알리지 않으므로 문장이 없고 announce는 항상 false다.
// - revealed(은신 해제): 같은 방의 숨은 사람이 숨어 실패·해제 지점 명령·이동 은신 실패로 다시 보이게
//   됐다(v20, #247). 목록에 없으면 추가한다. 문장이 없고 announce는 항상 false다.
// arrived 성격(점유자 목록에 추가)은 moved-in·entered·revealed, departed 성격(목록에서 제거)은
// moved-out·exited·concealed다.
//
// announce는 원본 문장을 출력할지 여부다. DM 투명 등의 억제는 이벤트를 막지 않고 announce만 false로
// 만든다(목록 갱신은 일어난다). 단 은신(PHIDDN) 주체의 moved-in·entered·exited는 subject 이름이 새지 않도록
// 다른 관찰자에게 이벤트 자체를 보내지 않는다(v20, #247). 출발(moved-out)은 원본대로 은신과 무관하게
// 방송한다. 조합 규칙(방향 필수·exited·concealed·revealed 무음 — announce 리터럴 false)은 refine 없이
// strictObject 판별 유니온이 파싱 단계에서 강제한다 — 다른 변화에 direction이 붙으면 strict가 거부한다.
//
// subject.kind는 G5 확장 판별자다 — 지금은 'player'뿐이고, 이후 'creature'를 추가할 수 있다.
// subject.name은 world:room의 occupants[].name과 같은 출처를 쓴다.
export const worldPresenceEventSchema = z.strictObject({
  type: z.literal('world:presence'),
  roomId: z.int().min(0),
  subject: z.strictObject({ kind: z.literal('player'), ...occupantRefShape }),
  change: z.discriminatedUnion('change', [
    z.strictObject({
      change: z.literal('moved-out'),
      direction: z.string().min(1),
      announce: z.boolean(),
      fled: z.boolean(),
    }),
    z.strictObject({ change: z.literal('moved-in'), announce: z.boolean() }),
    z.strictObject({ change: z.literal('entered'), announce: z.boolean() }),
    z.strictObject({ change: z.literal('exited'), announce: z.literal(false) }),
    z.strictObject({ change: z.literal('concealed'), announce: z.literal(false) }),
    z.strictObject({ change: z.literal('revealed'), announce: z.literal(false) }),
  ]),
})

// 배회 몬스터 통지 — 배회 몬스터가 방에 나타나거나 방을 떠날 때 그 방에 있는 사람에게 발생한다(#555). roomId는
// 통지가 일어난 방, name은 몬스터 이름이다. 등장의 count는 한 번에 실제로 나타난 마릿수이고, 퇴장은 한 마리에
// 한 건이라 count가 없다. 문장 전용이라 방의 몬스터 목록은 뒤따르는 world:room이 바꾼다.
// 투명 몬스터의 등장은 아무에게도 알리지 않고, 퇴장은 투명을 감지하는 사람에게만 알린다.
export const worldWanderedEventSchema = z.strictObject({
  type: z.literal('world:wandered'),
  roomId: z.int().min(0),
  name: z.string().min(1),
  change: z.discriminatedUnion('change', [
    z.strictObject({ change: z.literal('arrived'), count: z.int().min(1) }),
    z.strictObject({ change: z.literal('left') }),
  ]),
})

// 숨어 결과 통지 — world:hide 명령의 결과로 **본인에게만** 1회 발생한다(핸들러 반환). succeeded는 은신
// 굴림 성공 여부다(원본 command5.c hide 자기 은신 분기). 상태 이벤트라 correlationId를 싣지 않는다 —
// 대기 중 거부는 이 이벤트가 아니라 error{rule_rejected}다. 관찰자 목록 변화는 world:presence
// concealed·revealed가 따로 알린다.
export const worldHidEventSchema = z.strictObject({
  type: z.literal('world:hid'),
  succeeded: z.boolean(),
})

// 숨어 관찰자 통지 — 같은 방의 **본인을 뺀** 점유자 전원에게 1건씩 발생한다(item:observed 선례). 원본은
// 성공해도 방에 알린다(D3). actor는 occupantRefShape이고 succeeded는 world:hid와 같다. 문장 전용이라
// 점유자 목록은 건드리지 않는다(목록 델타는 world:presence가 단일 출처). correlationId는 싣지 않는다.
export const worldHideObservedEventSchema = z.strictObject({
  type: z.literal('world:hideObserved'),
  actor: z.strictObject(occupantRefShape),
  succeeded: z.boolean(),
})

// 투명 해제 통지(#229) — 투명(PINVIS)한 플레이어가 공격 주문·디버프 4종·근접 공격으로 투명이 풀린 순간 그
// 방 점유자 전원(본인 포함)에게 1건씩 발생한다. 본인 몫은 시전·공격 핸들러 응답 배열의 첫 이벤트로 가고, 방
// 송신은 본인을 제외한 점유자에게 간다(중복 수신 없음). 해제 지점별 원문이 달라 cause로 가른다(offensive는 공격 주문,
// befuddle·blind·fear·silence는 디버프, attack은 근접 공격). 본인은 actor.characterId가 자기 id인지로 본인
// 문구를 고른다. 문장 전용이라 점유자 목록 변화는 world:presence가 알린다. correlationId는 싣지 않는다 —
// 시전·공격 응답 배열에 함께 실려도 상태 통지다.
export const worldUnveiledEventSchema = z.strictObject({
  type: z.literal('world:unveiled'),
  actor: z.strictObject(occupantRefShape),
  cause: unveilCauseSchema,
})

// 이동 은신 실패 통지 — 숨은 채 이동하다 은신 유지 굴림에 실패해(lost-roll) 은신이 풀렸을 때만 **이동하는
// 본인에게** 발생한다(원본 command2.c move 은신 분기의 실패 문구). 은신 이동 자격이 없어 굴림 없이 풀리는
// 경우(lost-ineligible)는 원본에 문구가 없어 보내지 않는다. 원본 문구에 인자가 없어 필드가 없다. 이동
// 결과(world:room)나 거부(error)보다 먼저 반환 배열에 실린다.
export const worldStealthFailedEventSchema = z.strictObject({
  type: z.literal('world:stealthFailed'),
})
