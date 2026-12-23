// 아이템 이벤트(줍기·버리기·넣기·꺼내기·`모두`·관찰 통지·소지품 델타)의 로그 한 행 문구를 만드는 순수 함수.
// describeEvent.ts가 800줄 상한에 가까워 아이템 문구를 이 모듈로 뺐다(#224 G7). describeEvent는 위임만 한다.
//
// 이름 뒤 조사는 받침에 맞춰 `이/가`·`을/를`에서 고른다. 목록은 마지막 이름의 받침을 본다.
// 원문이 고정 조사를 쓰는 `<N>냥을`만 그대로 둔다.
// 이름 목록은 이웃한 같은 이름을 `<이름> N개`로 묶어 쉼표로 잇는다(groupAdjacentNames, 소지품 조회 선례).
// 오라클이 여러 줄로 찍는 문장은 로그 한 행이라 공백 하나로 잇는다(item:gotGold 선례). 방 바닥 목록은 고치지
// 않는다 — 뒤이어 오는 world:room 스냅샷이 출처다(D12). 원문 줄 번호는 legacy/muhan/src/command2.c다.
//
// item:gotGold(본인의 금화 줍기 성공): `당신은 <name>을/를 줍습니다. 당신은 이제 <gold>냥을 갖고 있습니다.`
//   (794·810) — gold는 더한 뒤 소지금 스냅샷이다.
// item:got(본인의 일반 아이템 줍기 성공): `당신은 <itemName>을/를 줍습니다.`(794)
// item:dropped: `당신은 <목록>을/를 버렸습니다.`(1331·1570). sacrificed면 뒤에 제물 문구를 잇는다 — 단일
//   버리기(all false)는 `당신의 물건을 제물로 바쳤습니다. 당신은 약간의 상금과 경험을 받았습니다.`(1340),
//   `모두` 버리기(all true)는 경험치를 주지 않아 `당신의 물건을 제물로 바쳤습니다. 당신은 약간의 상금을 받았습니다.`(1573)다.
// item:droppedGold: `당신은 <amount>냥을 버렸습니다.`(1478)
// item:put: `당신은 <items>을/를 <container> 안에 넣습니다.`(1429) + destroyed가 있으면
//   `<destroyed>을/를 <container>이/가 삼켜 버려 흔적도 없이 사라집니다!`(1418 원문 어순). 한쪽만 있으면 그 문장만.
// item:taken: `당신은 <container>에서 <items>을/를 꺼냅니다.`(877·1137) + gold가 있으면
//   `당신은 이제 <gold>냥을 가지고 있습니다.`(891·1109). items가 비면(`모두` 꺼내기 금화만) 금화 문장만.
// item:gotAll: `당신은 <items>을/를 줍습니다.`(1025) + 금화 문장(1027).
// item:observed(같은 방 다른 점유자의 관찰): action별 한 문장. 착용 계열 action(wear·remove·wield·hold·bounce)은
//   describeEquipEvent.ts의 describeEquipObserved에 위임한다. 본인은 결과 이벤트로 받으므로 selfCharacterId로
//   가르지 않는다. 목적어는 amount가 있으면 `<amount>냥을`(`냥` 버리기는 itemNames가 비고 amount를 싣는다),
//   아니면 `<목록>을/를`이다.
//   - get: `<actor>이/가 <목적어> 줍습니다.`(804·1024)
//   - drop: `<actor>이/가 <목적어> 버렸습니다.`(1332·1481·1569)
//   - put: `<actor>이/가 <목적어> <container>안에 넣었습니다.`(1430)
//   - take: `<actor>이/가 <container>에서 <목적어> 꺼냅니다.`(878·1135)
//   - drink(v28, #205): `<actor>이/가 <목록>을/를 먹었습니다.`(magic1.c:590·652, itemUseMessages.ts)
//   목적어가 없거나(itemNames 빔 + amount 없음) 넣기·꺼내기에 컨테이너 이름이 없으면 와이어로는 오지 않는
//   형태라 빈 문장 대신 기본 표시(원시 JSON)로 둔다(magic:observed 선례).
// inventory:removed: 로그 줄을 쓰지 않는다(null) — 소지품 상태 갱신만 한다.
// inventory:added는 별도 문구 없이 기본(원시 JSON) 표시를 따른다(아이템 이벤트로 다루지 않는다).
import { withJosa } from 'shared/naming'
import type { ServerEvent } from 'shared/protocol'
import { describeEquipObserved, isEquipObserved } from './describeEquipEvent'
import { formatNameList } from './groupAdjacentNames'
import { drankObservedText } from './itemUseMessages'

type ItemObservedEvent = Extract<ServerEvent, { type: 'item:observed' }>
type ItemPutEvent = Extract<ServerEvent, { type: 'item:put' }>
type ItemTakenEvent = Extract<ServerEvent, { type: 'item:taken' }>

// 단일 버리기 제물 문구(1340) — 금화와 경험치를 준다.
const SACRIFICE_TEXT = '당신의 물건을 제물로 바쳤습니다. 당신은 약간의 상금과 경험을 받았습니다.'
// `모두` 버리기 제물 문구(1573) — 금화만 준다.
const SACRIFICE_ALL_TEXT = '당신의 물건을 제물로 바쳤습니다. 당신은 약간의 상금을 받았습니다.'

/**
 * 아이템 이벤트 한 행의 표시 문자열. null이면 로그 줄을 쓰지 않고, undefined면 아이템 이벤트가 아니다
 * (호출자가 다른 규칙으로 그린다).
 */
export function describeItemEvent(event: ServerEvent): string | null | undefined {
  switch (event.type) {
    case 'item:gotGold':
      return `당신은 ${withJosa(event.name, '을/를')} 줍습니다. 당신은 이제 ${event.gold}냥을 갖고 있습니다.`
    case 'item:got':
      return `당신은 ${withJosa(event.itemName, '을/를')} 줍습니다.`
    case 'item:dropped':
      return joinSentences([
        `당신은 ${withJosa(formatNameList(event.items), '을/를')} 버렸습니다.`,
        event.sacrificed ? (event.all ? SACRIFICE_ALL_TEXT : SACRIFICE_TEXT) : null,
      ])
    case 'item:droppedGold':
      return `당신은 ${event.amount}냥을 버렸습니다.`
    case 'item:put':
      return describeItemPut(event)
    case 'item:taken':
      return describeItemTaken(event)
    case 'item:gotAll':
      return joinSentences([
        `당신은 ${withJosa(formatNameList(event.items), '을/를')} 줍습니다.`,
        goldSentence(event.gold),
      ])
    case 'item:observed':
      // 착용 계열 action(v27)은 착용 문구 모듈이 그린다.
      return (
        (isEquipObserved(event) ? describeEquipObserved(event) : describeItemObserved(event)) ??
        JSON.stringify(event)
      )
    case 'inventory:removed':
      return null
    default:
      return undefined
  }
}

function describeItemPut(event: ItemPutEvent): string {
  const container = event.containerName
  return joinSentences([
    event.items.length > 0
      ? `당신은 ${withJosa(formatNameList(event.items), '을/를')} ${container} 안에 넣습니다.`
      : null,
    event.destroyed.length > 0
      ? `${withJosa(formatNameList(event.destroyed), '을/를')} ${withJosa(container, '이/가')} 삼켜 버려 흔적도 없이 사라집니다!`
      : null,
  ])
}

function describeItemTaken(event: ItemTakenEvent): string {
  return joinSentences([
    event.items.length > 0
      ? `당신은 ${event.containerName}에서 ${withJosa(formatNameList(event.items), '을/를')} 꺼냅니다.`
      : null,
    goldSentence(event.gold),
  ])
}

// 그릴 수 없는 형태(목적어 없음, 넣기·꺼내기 컨테이너 없음)면 null — 호출자가 원시 JSON으로 둔다.
function describeItemObserved(event: ItemObservedEvent): string | null {
  const object = observedObject(event)
  if (object === null) return null
  const actor = withJosa(event.actor.name, '이/가')
  const container = event.containerName
  switch (event.action) {
    case 'get':
      return `${actor} ${object} 줍습니다.`
    case 'drop':
      return `${actor} ${object} 버렸습니다.`
    case 'put':
      return container === null ? null : `${actor} ${object} ${container}안에 넣었습니다.`
    case 'take':
      return container === null ? null : `${actor} ${container}에서 ${object} 꺼냅니다.`
    case 'drink':
      // 아이템 사용 관찰(v28) — 방 소비 문구(magic1.c:590·652). 목적어가 이름 목록이라 위 observedObject 검사가
      // 빈 목록을 이미 걸러 낸다(서버는 물약 하나의 이름만 싣고 amount를 싣지 않는다).
      return drankObservedText(event.actor.name, formatNameList(event.itemNames))
    // 착용 계열 관찰(v27)은 describeItemEvent가 describeEquipObserved로 넘긴다 — 여기로 오지 않는다.
    // 명시 case로 두어 새 action이 늘면 망라 검사가 컴파일 오류로 드러나게 한다.
    case 'wear':
    case 'remove':
    case 'wield':
    case 'hold':
    case 'bounce':
      return null
  }
}

// 관찰 문장의 목적어(조사 포함). `냥` 버리기는 amount, 그 밖은 이름 목록이다.
function observedObject(event: ItemObservedEvent): string | null {
  if (event.amount !== null) return `${event.amount}냥을`
  if (event.itemNames.length === 0) return null
  return withJosa(formatNameList(event.itemNames), '을/를')
}

function goldSentence(gold: number | null): string | null {
  return gold === null ? null : `당신은 이제 ${gold}냥을 가지고 있습니다.`
}

// null 조각을 빼고 문장을 공백 하나로 이어 한 줄로 만든다.
function joinSentences(sentences: readonly (string | null)[]): string {
  return sentences.filter((sentence): sentence is string => sentence !== null).join(' ')
}
