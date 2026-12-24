// 로그 한 행의 표시 문자열을 만드는 순수 함수.
// world:room은 `<방 이름> (#<roomId>)` 한 줄이다. 로그는 가려진 방에만 이 함수를 쓰고 보이는 방은
// 띠(RoomBand)로 그린다. 모든 타입에 문구나 null(줄 없음)이 있고, 원시 JSON은 문구가 없는 값(발광 버프를
// 남에게 거는 것 등 서버가 보내지 않는 조합)에만 나온다.
//
// combat:round도 직렬화하지 않고 `<몬스터 이름>` 뒤에 ` · `로 세그먼트를 이어 한 줄로 요약한다.
// 세그먼트 순서는 피격 → 경험치 흡수 → 반격 → 처치 → 사망이며, 해당 사항이 없는 세그먼트는 생략한다.
// - received: 근접 명중 `피격 <damage>`(치명타면 `피격 <damage> 치명`), 근접 빗맞음 `피격 빗나감`,
//   시전 `주문 <damage>`, null이면 생략. 몬스터의 근접 실수(fumble)는 빗맞음이므로 `피격 빗나감`으로 쓴다.
// - 경험치 흡수와 방 통지 combat:drainObserved의 문구는 describeExpDrain.ts가 맡는다.
// - counter: 명중 `반격 <damage>`, 실수(fumble) `반격 불발`, 빗맞음 `반격 빗나감`, null이면 생략.
// - monsterDied면 `처치`, youDied면 `사망`.
// 방의 몬스터 목록은 이 이벤트로 고치지 않는다 — 방 상태의 출처는 world:room 스냅샷뿐이다(D12).
//
// combat:observed(같은 방 다른 플레이어의 공격 관찰)도 직렬화하지 않고 `<공격자> → <대상>` 뒤에
// ` · `로 세그먼트를 이어 한 줄로 요약한다. 세그먼트 순서는 결과 → 무기 떨굼 → 처치다.
// - 결과: 명중이면 `피해 <damage>`(치명타면 `피해 <damage> 치명`), 전부 빗맞음이면 `빗나감`.
// - 타격(attacks) 중 하나라도 weaponDropped면 `무기 떨굼`. durabilityHit은 파손 신호가 아니라 쓰지 않는다.
// - died면 `처치`.
// 이 요약도 방 상태는 고치지 않는다 — 처치된 몬스터는 뒤이어 오는 world:room 스냅샷이 빼낸다(D12).
//
// combat:attacked(본인 공격 명령의 결과)는 `당신 → <대상>` 뒤에 ` · `로 세그먼트를 이어 한 줄로 쓴다.
// 세그먼트 순서는 결과 → 무기 떨굼 → 실수 → 처치다. 결과·무기 떨굼·처치 규칙은 combat:observed와 같다.
// - top-level fumble(본인 공격 실수)이면 `실수`. combat:observed에는 이 필드가 없어 관찰 요약에는 없다.
// PvP 공격·피격·관찰(combat:pvp*)의 요약 규칙은 describePvpEvent.ts 머리말이 맡는다(공유 어휘는 combatSegments.ts).
// 공격 주문·디버프 PvP 통지(magic:pvpReceived·magic:pvpObserved·magic:debuffReceived)의 원문 문구는
// describePvpMagicEvent.ts 머리말이 맡는다.
//
// combat:aggro(몬스터의 선공 통지)는 세그먼트 없이 한 문장으로 쓴다. 표적이 자신인지는 호출자가 넘긴
// selfCharacterId(기본 null)와 target.characterId를 비교해 가린다.
// - 표적이 자신: `<몬스터>이/가 당신을 공격합니다.`
// - 그 밖(타인이거나 selfCharacterId가 null): `<몬스터>이/가 <표적>을/를 공격합니다.`
// 이름 뒤 조사는 shared/naming의 withJosa로 이름의 받침에 맞춘다. 이 파일의 `<이름>이/가` 표기는 그 결과를 뜻한다.
//
// 아이템 사용(#205)의 소비 결과(item:consumed)와 magic:cast 아이템 경로(delivery·notice) 문구는 itemUseMessages.ts가
// 맡는다(T12.3). magic:cast는 그 모듈이 undefined를 돌려주면 아래 CAST 문구를 쓴다. item:bounced는 착용·사용 action
// 모두 bounceMessages.ts 표 하나가 그린다(describeEquipEvent 경유).
// 아이템 이벤트(item:*·inventory:removed)의 문구는 describeItemEvent.ts가 맡는다(#224 G7). 착용 이벤트
// (item:equipped 등·inventory:updated)와 inventory:snapshot{equipment}는 describeEquipEvent.ts가 맡는다(v27).
// 입퇴장·오류·해석하지 못한 입력과 줄을 쓰지 않는 시스템·세션 이벤트는 describeSystemEvent.ts가 맡는다.
// 문 명령 결과·관찰(world:doorResult·world:doorObserved)의 문구는 describeDoorEvent.ts가 맡는다(#272).
// 직업 기술 결과·관찰·만료(skill:*) 문구는 describeSkillEvent.ts가 맡는다(class-self-buff-skills).
// 상점의 빈 품목·결과·관찰(shop:list·shop:result·shop:observed)의 문구는 describeShopEvent.ts가 맡는다(shop-commands).
// 상품이 있는 품목, 글이 있는 글 목록, 글과 편지는 문구 없이 표로 그린다(logTable.ts).
// 몬스터 상점 선택·구입·관찰(merchant:list·merchant:result·merchant:observed)의 문구는 describeMerchantEvent.ts가 맡는다.
// 정보 명령 결과(info:result — 비교·상태·시간)의 문구는 describeInfoEvent.ts가 맡는다(info-compare-status-time).
// 전수·연마 결과(progress:taught·progress:learned·progress:teachObserved·progress:studied)의 문구는 describeTeachEvent.ts가 맡는다(teach-command).
// 은행 결과·목록·관찰(bank:result·bank:list·bank:observed)의 문구는 describeBankEvent.ts가 맡는다(bank-command-wiring).
// inventory:snapshot은 reason으로 가른다(#222 spec §3.5).
// - list(소지품 조회 응답): `equipped: false`만 남긴 뒤 이웃한 같은 이름을 `<이름> N개`(N≥2)로 묶어 쉼표로
//   나열하고 마침표로 끝낸다 — `소지품: A, B 2개.`. 남은 항목이 없으면 `소지품: 없음.`.
//   adjustment가 와이어에 없어 이름만으로 묶는다(spec D8 known-divergence).
// - entry(진입 상태 동기화): 로그 줄을 쓰지 않는다 — null을 돌려주고, GameLog는 null 행을 그리지 않는다.
// - death(사망 장비 처리, #226): 소지품과 무관하게 오라클 문구 `당신은 죽으면서 몇가지 물건을 떨어뜨렸습니다.`를 쓴다.
//
// magic:cast(본인 주문 시전 결과)는 outcome으로 가르고, 오라클(magic1.c·magic8.c) 문장 여러 개를 공백 하나로
// 이어 한 줄로 쓴다(item:gotGold 선례).
// - hit: `당신은 <spell> 주문을 <target>에게 걸었습니다. 주문이 <damage>만큼의 피해를 주었습니다.`
//   killed면 뒤에 `당신은 <target>을/를 죽였습니다.`
// - self: `당신은 <spell> 주문을 자신에게 겁니다. 주술이 <damage>만큼의 피해를 주었습니다.`
//   clampedToOne이면 뒤에 `!! 좋아요.. 죽을려면 무슨짓을 못하겠어요. !!`
// - failed: `당신의 주문이 실패했습니다.` / mage-only: `도술사만이 쓸 수 있는 마법입니다.`
// - restored(지원 주문 성공): `당신은 <spell> 주문을 <T> 걸었습니다. <E>` — T는 self `자신에게`,
//   player `<name>에게`, room `방 안의 모두에게`. E는 아래 효과 문장이다.
// 지원 주문은 주문별 묘사문 없이 효과별 공통 한 줄을 쓴다(#228 D5). 효과 문장 E(effect):
// - heal·restore: `체력이 <amount>만큼 회복되었습니다.` restore가 manaRestored면 뒤에 `도력이 모두 회복되었습니다.`
// - fullHeal: `체력이 모두 회복되었습니다.`
// - cure: poison `독이 해독되었습니다.` / disease `병이 치료되었습니다.` / blind `눈이 다시 보입니다.`
// - teleport·uncurse: 원문 대상 문구의 효과 부분. 축지법 저항이면 앞부분 없이 teleportMessages.ts의 저항 문구만 쓴다.
// magic:received(타인이 나에게 건 지원 주문)는 `<actor>이/가 당신에게 <spell> 주문을 걸었습니다. <E>`로 쓴다.
// actor가 null(시전자가 투명, #229 D20)이면 주어를 `누군가가`로 쓴다.
// magic:observed(같은 방 다른 플레이어의 시전 관찰)는 target.kind로 가른다.
// - creature: `<actor>이/가 <spell> 주문을 <name>에게 외웁니다.` killed면 뒤에 `<actor>이/가 <name>을/를 죽여버렸습니다.`
// - player(지원 주문 타인 시전): `<actor>이/가 <spell> 주문을 <name>에게 외웁니다.` — 사망이 없어 처치 문장이 없다.
// - self: `<actor>이/가 <spell> 주술을 자신에게 걸고 있습니다.`
// 오라클 원문은 이름 뒤 조사를 `이`·`을`로 고정하지만, 여기서는 이름의 받침으로 고른다. 고정 낱말 뒤
// 조사(`주문을`·`주술을`)는 원문 그대로다.
// magic:observed는 shared의 isWellFormedMagicObserved로 정확한 판별 타입(MagicObservedEvent)까지 좁혀 쓰고,
// 좁혀지지 않는 값(스키마 refine이 막아 와이어로는 오지 않는다)은 기본(원시 JSON) 표시를 따른다.
//
// 디버프 시전(#230)은 지원 주문의 효과별 공통 한 줄과 달리 주문별 오라클 원문을 그대로 쓴다(spec D13 — 사용자
// 사전 결정 "문구 오라클 그대로"). 원본은 주문마다 묘사문이 달라 공통 문장으로 묶으면 원문이 사라진다.
// 변환 규칙: 원문의 `\n` 조각은 앞뒤 공백을 다듬어 공백 하나로 잇고, `%M`·`%s`는 이름, 이름 바로 뒤 조사
// `이`는 받침에 맞춰 `이/가`에서 고른다. 그 밖 낱말·대명사 "그"·띄어쓰기·마침표(누락 포함)는 원문 그대로다.
// magic:cast debuffed(본인)는 effect·resisted로 가른다. 원문 위치(스펙 §3.8 표):
// - 적용: befuddle magic3.c:794 / blind magic8.c:275 / fear magic8.c:407 / silence magic8.c:540 /
//   charm magic8.c:760 / drainExp magic7.c:509 + :517(손실량 숫자는 대상에게만 출력되어 쓰지 않는다)
// - 반탄: fear 면역 magic8.c:391 / charm 반탄 magic8.c:749
// magic:debuffObserved(같은 방 관찰자)는 첫 `%M`=actor.name, 둘째 `%M`=targetName이다.
// - 적용: befuddle magic3.c:796 / blind magic8.c:277 / fear magic8.c:409 / silence magic8.c:542 /
//   charm magic8.c:762 / drainExp magic7.c:511
// - 반탄: charm magic8.c:751
// 반탄 원문이 없는 effect의 resisted:true(스키마 refine이 막는다)는 기본(원시 JSON) 표시를 따른다.
// 디버프 spell_fail은 기존 outcome failed 문구(`당신의 주문이 실패했습니다.`)를 쓴다.
//
// 버프 시전(#229)도 주문별 오라클 원문을 쓴다(D15). 표·원문 위치·변환 규칙은 buffMessages.ts 머리 주석이다.
// - magic:cast buffed(본인): target self면 자기 시전 본문, player면 타인 시전 본문. extended면 그 분기의 RPMEXT 줄을
//   A형은 본문 앞, B형은 본문 뒤에 붙인다. magic:buffReceived(대상): actor가 null이면 주어 `누군가가`(D20).
//   magic:buffObserved(관찰자): target으로 자기·타인 관찰 문구를 고른다. 발광 + player 대상(스키마 refine이 막아
//   와이어로는 오지 않는다)은 기본(원시 JSON) 표시를 따른다. 버프 spell_fail은 기존 outcome failed 문구를 쓴다.
// world:unveiled(투명 해제)는 cause별 오라클 해제 지점 원문(스펙 §3.1.4)을 쓴다. actor.characterId가
// selfCharacterId면 본인 문구, 아니면(null 포함) 방 문구다. 원문 위치: offensive magic1.c:849-850 /
// befuddle magic3.c:695-697 / blind magic8.c:211-212 / fear magic8.c:323-324 / silence magic8.c:461-462 /
// attack command5.c:133-134. 방 문구의 `%M이`는 받침에 맞춰 `이/가`에서 고르고 오타("모습니"·"나타나개")는 원문 그대로다.
//
// progress:trained(본인 수련 결과)는 `[수련] 레벨 <level>` 뒤에 오른 레벨 수와 승급을 붙여 한 줄로 쓴다.
// 머리말은 오라클 동사 `수련`(train)이다 — `연마`는 학습(study) 별칭이라 쓰지 않는다(버튼의 이름도 같다).
// - levelsGained가 0보다 크면 ` (+<levelsGained>)`를 붙인다(무적·초인 승급은 레벨이 오르지 않아 0일 수 있다).
// - prestige가 invincible이면 ` · 무적`, caretaker면 ` · 초인`, none이면 붙이지 않는다.
// combat:flee(본인 도망 결과)는 outcome kind로 가르고, 오라클(command7.c flee()) 문구를 한 줄로 쓴다.
// - fled `당신은 줄행랑을 칩니다.` / failed `당신은 겁에 질려 다리가 떨어지지 않습니다!` / bounced는 reason 그대로.
// - expLost > 0이면 뒤에 공백 하나를 두고 `당신은 도망을 간 댓가로 <expLost> 만큼의 경험치를 잃었습니다.`를 잇는다
//   (이벤트 하나에 로그 한 행 — item:gotGold 선례).
// world:hid(본인 숨어 결과)는 오라클(command5.c hide()) 문구를 한 줄로 쓴다. 원문은 시도 문장 뒤 성공 문장을
// 줄바꿈으로 잇지만 로그 한 행이라 공백 하나로 잇는다(item:gotGold 선례).
// - 성공 `당신은 애써 숨어보려고 합니다. 당신은 성공적으로 숨었습니다.` / 실패 `당신은 애써 숨어보려고 합니다.`
// world:hideObserved(같은 방 다른 플레이어의 숨어 관찰)는 원문대로 성공해도 방에 알린다(D3). actor.name만으로
// 문장을 만든다 — 실패 시 뒤이어 오는 world:presence{revealed}보다 먼저 도착하므로 점유자 목록에 기대지 않는다.
// - 성공 `<actor>이/가 그림자 사이로 숨었습니다.` / 실패 `<actor>이/가 애써 숨어보려고 합니다.`
// 원문 `%M%j`의 조사는 이름의 받침으로 고른다.
// world:stealthFailed(이동 중 은신 유지 실패)는 오라클(command2.c move()) 문구
// `당신은 은신술을 사용하는데 실패하였습니다.`를 쓴다.
// world:fell(본인 등반 낙상)은 오라클(command2.c move()) 문구를 쓴다.
// - hurt `당신은 구덩이에 떨어져서 <damage> 만큼의 상처를 입었습니다` / died `당신은 죽음이 다가오는것같은 느낌이 듭니다.`
// world:fellObserved(출발 방 다른 플레이어의 낙상 관찰)는 actor.name만으로 문장을 만든다. 조사는
// 이름의 받침으로 고른다.
// - 생존 `<actor>이/가 구덩이에 떨어졌습니다.` / 사망 `<actor>이/가 구덩이에 떨어져서 죽었습니다.`
// combat:upDmgResult(본인 잠력격발 결과)는 오라클(command9.c up_dmg()) 문구를 쓴다. 성공 원문은 두 문장을
// 줄바꿈으로 잇지만 로그 한 행이라 공백 하나로 잇는다(world:hid 선례).
// - 성공 `당신은 자신의 혈도를 짚으며 몸의 잠력을 격발시킵니다. 온몸으로 기가 퍼져나가는것을 느낍니다.`
// - 실패 `힘을 격발시키는데 실패했습니다.`
// combat:upDmgObserved(같은 방 다른 플레이어의 잠력격발 관찰)는 actor.name만으로 문장을 만든다. 원문 `%M이`의
// 조사는 이름의 받침으로 고른다.
// - 성공 `<actor>이/가 자신의 혈도를 짚으며 힘을 끌어들입니다.` / 실패 `<actor>이/가 잠력격발을 시도합니다.`
// combat:upDmgExpired(잠력격발 만료)는 오라클 만료 문구 `당신의 기가 빠져나갑니다.`를 쓴다.
// character:stats(스탯 스냅샷)는 로그 줄을 쓰지 않는다 — null을 돌려준다. 값은 스탯 패널이 보여 준다
// (inventory:snapshot{entry} 선례).
// 채팅 발화·채널 결과 문구는 describeChatEvent.ts가 맡는다.
// character:options(설정 목록)도 null이다. 표와 바뀐 것만 적은 줄은 gameLogRows.ts와 logTable.ts가 만든다.
// 계정 명령 결과 문구(설정/해제 결과·작별·저장 완료)는 describeAccountEvent.ts가 맡는다.
import { withJosa } from 'shared/naming'
import {
  type DebuffEffectKind,
  isWellFormedMagicObserved,
  type MagicObservedEvent,
  type ServerEvent,
  type SupportEffect,
  type SupportTarget,
  type UnveilCause,
} from 'shared/protocol'
import {
  describeAttackOutcome,
  describeHitReceived,
  describeWeaponDropped,
  joinNonNull,
  joinSegments,
} from './combatSegments'
import { describeBuffCast, describeBuffObserved, describeBuffReceived } from './buffMessages'
import { describeChatEvent } from './describeChatEvent'
import { describeAccountEvent } from './describeAccountEvent'
import { describeClassChangeEvent } from './describeClassChangeEvent'
import { describeTitleDescriptionEvent } from './describeTitleDescriptionEvent'
import { describeAliasEvent } from './describeAliasEvent'
import { describeBankEvent } from './describeBankEvent'
import { describeDoorEvent } from './describeDoorEvent'
import { describeEquipEvent } from './describeEquipEvent'
import { describeIncinerateEvent } from './describeIncinerateEvent'
import { describeTradeEvent } from './describeTradeEvent'
import { describeTalkEvent } from './describeTalkEvent'
import { describeForgeEvent } from './describeForgeEvent'
import { describeRenameRememberEvent } from './describeRenameRememberEvent'
import { describeMemoEvent } from './describeMemoEvent'
import { describeStatUpgradeEvent } from './describeStatUpgradeEvent'
import { describeSystemEvent } from './describeSystemEvent'
import { describeFingerEvent } from './describeFingerEvent'
import { describeVoteEvent } from './describeVoteEvent'
import { describeInfoEvent } from './describeInfoEvent'
import { describeItemEvent } from './describeItemEvent'
import { describeGiveEvent } from './describeGiveEvent'
import { describeMailEvent } from './describeMailEvent'
import { describeGroupEvent } from './describeGroupEvent'
import { describeDrainObserved, describeExpDrained } from './describeExpDrain'
import { describeFamilyEvent } from './describeFamilyEvent'
import { describeMarriageEvent } from './describeMarriageEvent'
import { describeHouseEvent } from './describeHouseEvent'
import { describeQuestEvent } from './describeQuestEvent'
import { describeBoardEvent } from './describeBoardEvent'
import { describeMerchantEvent } from './describeMerchantEvent'
import { describeMovementEvent } from './describeMovementEvent'
import { describeSearchTrackEvent } from './describeSearchTrackEvent'
import { describePeekStealEvent } from './describePeekStealEvent'
import { describePvpEvent } from './describePvpEvent'
import { describePvpMagicEvent } from './describePvpMagicEvent'
import { describeShopEvent } from './describeShopEvent'
import { describeSkillEvent } from './describeSkillEvent'
import { describeTeachEvent } from './describeTeachEvent'
import { formatNameList } from './groupAdjacentNames'
import { describeItemDeliveryCast, describeItemUseEvent } from './itemUseMessages'
import { obscuredRoomLines } from './obscuredRoomText'
import { teleportResistedCastText, teleportResistedReceivedText } from './teleportMessages'

type CombatRoundEvent = Extract<ServerEvent, { type: 'combat:round' }>
type CombatAttackedEvent = Extract<ServerEvent, { type: 'combat:attacked' }>
type CombatObservedEvent = Extract<ServerEvent, { type: 'combat:observed' }>
type CombatAggroEvent = Extract<ServerEvent, { type: 'combat:aggro' }>
type CombatFleeEvent = Extract<ServerEvent, { type: 'combat:flee' }>
type InventorySnapshotEvent = Extract<ServerEvent, { type: 'inventory:snapshot' }>
type MagicCastEvent = Extract<ServerEvent, { type: 'magic:cast' }>
type MagicReceivedEvent = Extract<ServerEvent, { type: 'magic:received' }>
type DebuffObservedEvent = Extract<ServerEvent, { type: 'magic:debuffObserved' }>
type ProgressTrainedEvent = Extract<ServerEvent, { type: 'progress:trained' }>

const HIDE_ATTEMPT_TEXT = '당신은 애써 숨어보려고 합니다.'
// 투명 해제 문구 — cause별 본인·방 원문. Record라 cause 값이 늘면 키 누락이 컴파일 오류로 드러난다.
const UNVEIL_TEXT: Readonly<
  Record<UnveilCause, { readonly self: string; readonly room: (actor: string) => string }>
> = {
  offensive: {
    self: '당신의 모습이 원래대로 돌아왔습니다.',
    room: (a) => `${withJosa(a, '이/가')} 모습이 나타납니다.`,
  },
  befuddle: {
    self: '당신의 모습이 보이기 시작합니다.',
    room: (a) => `${withJosa(a, '이/가')} 보이기 시작합니다.`,
  },
  blind: { self: '당신의 모습이 드러납니다.', room: (a) => `${a}의 모습니 나타나기 시작합니다.` },
  fear: { self: '당신의 모습이 드러납니다.', room: (a) => `${a}의 모습이 나타나기 시작합니다.` },
  silence: { self: '당신의 모습이 드러납니다.', room: (a) => `${a}의 모습이 나타나개 시작합니다.` },
  attack: {
    self: '당신의 모습이 서서히 드러났습니다.',
    room: (a) => `${a}의 모습이 서서히 드러났습니다.`,
  },
  skill: {
    self: '당신의 모습이 서서히 드러납니다.',
    room: (a) => `${a}의 모습이 서서히 드러납니다.`,
  },
  turnCooldown: {
    self: '당신의 모습이 나타나기 시작합니다.',
    room: (a) => `${a}의 모습이 보이기 시작합니다.`,
  },
}

/**
 * 로그 한 행의 표시 문자열. null이면 로그 줄을 쓰지 않는 이벤트다(진입 소지품 스냅샷 등).
 */
export function describeEvent(
  event: ServerEvent,
  selfCharacterId: string | null = null,
): string | null {
  if (event.type === 'world:room') {
    // 가려진 방은 `이름 (#id)` 대신 원문 문구 줄(D10). 두 줄이면 MULTILINE_EVENT_TYPES가 줄바꿈을 보존한다.
    if (event.obscured !== undefined) return obscuredRoomLines(event.obscured).join('\n')
    return `${event.name} (#${event.roomId})`
  }
  if (event.type === 'character:stats' || event.type === 'character:options') {
    return null
  }
  const systemText = describeSystemEvent(event)
  if (systemText !== undefined) return systemText
  const accountText = describeAccountEvent(event)
  if (accountText !== undefined) return accountText
  const skillText = describeSkillEvent(event)
  if (skillText !== undefined) return skillText
  const aliasText = describeAliasEvent(event)
  if (aliasText !== undefined) return aliasText
  if (event.type === 'progress:trained') {
    return describeProgressTrained(event)
  }
  const classChangeText = describeClassChangeEvent(event)
  if (classChangeText !== undefined) return classChangeText
  const titleDescriptionText = describeTitleDescriptionEvent(event)
  if (titleDescriptionText !== undefined) return titleDescriptionText
  const combatEventText = describeCombatEvent(event, selfCharacterId)
  if (combatEventText !== undefined) return combatEventText
  const itemUseText = describeItemUseEvent(event)
  if (itemUseText !== undefined) return itemUseText
  const itemText = describeItemEvent(event)
  if (itemText !== undefined) return itemText
  const giveText = describeGiveEvent(event)
  if (giveText !== undefined) return giveText
  const equipText = describeEquipEvent(event)
  if (equipText !== undefined) return equipText
  const incinerateText = describeIncinerateEvent(event)
  if (incinerateText !== undefined) return incinerateText
  const tradeText = describeTradeEvent(event)
  if (tradeText !== undefined) return tradeText
  const talkText = describeTalkEvent(event)
  if (talkText !== undefined) return talkText
  const forgeText = describeForgeEvent(event)
  if (forgeText !== undefined) return forgeText
  const renameRememberText = describeRenameRememberEvent(event)
  if (renameRememberText !== undefined) return renameRememberText
  const memoText = describeMemoEvent(event)
  if (memoText !== undefined) return memoText
  const statUpgradeText = describeStatUpgradeEvent(event)
  if (statUpgradeText !== undefined) return statUpgradeText
  const fingerText = describeFingerEvent(event)
  if (fingerText !== undefined) return fingerText
  const voteText = describeVoteEvent(event)
  if (voteText !== undefined) return voteText
  const doorText = describeDoorEvent(event)
  if (doorText !== undefined) return doorText
  const shopText = describeShopEvent(event)
  if (shopText !== undefined) return shopText
  const merchantText = describeMerchantEvent(event)
  if (merchantText !== undefined) return merchantText
  const infoText = describeInfoEvent(event, selfCharacterId)
  if (infoText !== undefined) return infoText
  const teachText = describeTeachEvent(event)
  if (teachText !== undefined) return teachText
  const bankText = describeBankEvent(event)
  if (bankText !== undefined) return bankText
  const movementText = describeMovementEvent(event)
  if (movementText !== undefined) return movementText
  const searchTrackText = describeSearchTrackEvent(event)
  if (searchTrackText !== undefined) return searchTrackText
  const peekStealText = describePeekStealEvent(event)
  if (peekStealText !== undefined) return peekStealText
  const mailText = describeMailEvent(event)
  if (mailText !== undefined) return mailText
  const groupText = describeGroupEvent(event)
  if (groupText !== undefined) return groupText
  const familyText = describeFamilyEvent(event)
  if (familyText !== undefined) return familyText
  const marriageText = describeMarriageEvent(event)
  if (marriageText !== undefined) return marriageText
  const houseText = describeHouseEvent(event)
  if (houseText !== undefined) return houseText
  const questText = describeQuestEvent(event)
  if (questText !== undefined) return questText
  const boardText = describeBoardEvent(event)
  if (boardText !== undefined) return boardText
  if (event.type === 'inventory:snapshot') {
    return describeInventorySnapshot(event)
  }
  const magicEventText = describeMagicEvent(event)
  if (magicEventText !== undefined) return magicEventText
  const worldActionText = describeWorldAction(event, selfCharacterId)
  if (worldActionText !== undefined) return worldActionText
  return describeUpDmgEvent(event) ?? JSON.stringify(event)
}

function describeUpDmgEvent(event: ServerEvent): string | undefined {
  if (event.type === 'combat:upDmgResult') {
    return event.succeeded
      ? joinSentences([
          '당신은 자신의 혈도를 짚으며 몸의 잠력을 격발시킵니다.',
          '온몸으로 기가 퍼져나가는것을 느낍니다.',
        ])
      : '힘을 격발시키는데 실패했습니다.'
  }
  if (event.type === 'combat:upDmgObserved') {
    const verb = event.succeeded
      ? '자신의 혈도를 짚으며 힘을 끌어들입니다.'
      : '잠력격발을 시도합니다.'
    return `${withJosa(event.actor.name, '이/가')} ${verb}`
  }
  if (event.type === 'combat:upDmgExpired') {
    return '당신의 기가 빠져나갑니다.'
  }
  return undefined
}

function describeCombatEvent(
  event: ServerEvent,
  selfCharacterId: string | null,
): string | null | undefined {
  if (event.type === 'combat:round') {
    return describeCombatRound(event)
  }
  if (event.type === 'combat:attacked') {
    return describeCombatAttacked(event)
  }
  if (event.type === 'combat:observed') {
    return describeCombatObserved(event)
  }
  if (event.type === 'combat:aggro') {
    return describeCombatAggro(event, selfCharacterId)
  }
  if (event.type === 'combat:drainObserved') {
    return describeDrainObserved(event)
  }
  if (event.type === 'combat:flee') {
    return describeCombatFlee(event)
  }
  return describePvpEvent(event)
}

function describeMagicEvent(event: ServerEvent): string | null | undefined {
  if (event.type === 'magic:cast') {
    return describeMagicCast(event)
  }
  if (event.type === 'magic:received') {
    return describeMagicReceived(event)
  }
  if (event.type === 'magic:observed') {
    // 스키마 refine이 보장하는 killed 불변식으로 정확한 판별 타입까지 좁힌다. 좁혀지지 않는 값(와이어로는 오지
    // 않는다)은 기본 표시(원시 JSON)로 둔다.
    return isWellFormedMagicObserved(event) ? describeMagicObserved(event) : JSON.stringify(event)
  }
  if (event.type === 'magic:debuffObserved') {
    return describeDebuffObserved(event)
  }
  if (event.type === 'magic:buffReceived') {
    return describeBuffReceived(event.effect, event.actor) ?? JSON.stringify(event)
  }
  if (event.type === 'magic:buffObserved') {
    return (
      describeBuffObserved(event.effect, event.actor.name, event.target) ?? JSON.stringify(event)
    )
  }
  return describePvpMagicEvent(event)
}

function describeWorldAction(
  event: ServerEvent,
  selfCharacterId: string | null,
): string | null | undefined {
  if (event.type === 'world:unveiled') {
    const isSelf = selfCharacterId !== null && event.actor.characterId === selfCharacterId
    const text = UNVEIL_TEXT[event.cause]
    return isSelf ? text.self : text.room(event.actor.name)
  }
  const chatText = describeChatEvent(event)
  if (chatText !== undefined) return chatText
  if (event.type === 'world:hid') {
    return joinSentences([
      HIDE_ATTEMPT_TEXT,
      event.succeeded ? '당신은 성공적으로 숨었습니다.' : null,
    ])
  }
  if (event.type === 'world:hideObserved') {
    const verb = event.succeeded ? '그림자 사이로 숨었습니다.' : '애써 숨어보려고 합니다.'
    return `${withJosa(event.actor.name, '이/가')} ${verb}`
  }
  if (event.type === 'world:stealthFailed') {
    return '당신은 은신술을 사용하는데 실패하였습니다.'
  }
  if (event.type === 'world:fell') {
    return event.outcome.kind === 'died'
      ? '당신은 죽음이 다가오는것같은 느낌이 듭니다.'
      : `당신은 구덩이에 떨어져서 ${event.outcome.damage} 만큼의 상처를 입었습니다`
  }
  if (event.type === 'world:fellObserved') {
    const verb = event.died ? '구덩이에 떨어져서 죽었습니다.' : '구덩이에 떨어졌습니다.'
    return `${withJosa(event.actor.name, '이/가')} ${verb}`
  }
  return undefined
}

function describeCombatRound(event: CombatRoundEvent): string {
  const segments = [
    event.creatureName,
    describeReceived(event.received),
    describeExpDrained(event.received),
    describeCounter(event.counter),
    event.monsterDied ? '처치' : null,
    event.youDied ? '사망' : null,
  ]
  return joinSegments(segments)
}

function describeReceived(received: CombatRoundEvent['received']): string | null {
  if (received === null) return null
  if (received.kind === 'cast') return `주문 ${received.damage}`
  return describeHitReceived(received)
}

function describeCounter(counter: CombatRoundEvent['counter']): string | null {
  if (counter === null) return null
  if (counter.fumble) return '반격 불발'
  if (!counter.hit) return '반격 빗나감'
  return `반격 ${counter.damage}`
}

function describeCombatAttacked(event: CombatAttackedEvent): string {
  const segments = [
    `당신 → ${event.targetName}`,
    describeAttackOutcome(event),
    describeWeaponDropped(event.attacks),
    event.fumble ? '실수' : null,
    event.died ? '처치' : null,
  ]
  return joinSegments(segments)
}

function describeCombatObserved(event: CombatObservedEvent): string {
  const segments = [
    `${event.attacker.name} → ${event.targetName}`,
    describeAttackOutcome(event),
    describeWeaponDropped(event.attacks),
    event.died ? '처치' : null,
  ]
  return joinSegments(segments)
}

function describeCombatAggro(event: CombatAggroEvent, selfCharacterId: string | null): string {
  const isSelf = selfCharacterId !== null && event.target.characterId === selfCharacterId
  const targetText = isSelf ? '당신을' : withJosa(event.target.name, '을/를')
  return `${withJosa(event.creature.name, '이/가')} ${targetText} 공격합니다.`
}

function describeCombatFlee(event: CombatFleeEvent): string {
  const lossSentence =
    event.expLost > 0
      ? `당신은 도망을 간 댓가로 ${event.expLost} 만큼의 경험치를 잃었습니다.`
      : null
  return joinSentences([describeFleeOutcome(event.outcome), lossSentence])
}

function describeFleeOutcome(outcome: CombatFleeEvent['outcome']): string {
  switch (outcome.kind) {
    case 'fled':
      return '당신은 줄행랑을 칩니다.'
    case 'failed':
      return '당신은 겁에 질려 다리가 떨어지지 않습니다!'
    case 'bounced':
      return outcome.reason
  }
}

function describeMagicCast(event: MagicCastEvent): string | null {
  // 아이템 경로 문구(#205 T12.3) — undefined면 CAST 문구(delivery·notice 생략과 같다)를 쓴다.
  const itemText = describeItemDeliveryCast(event)
  if (itemText !== undefined) return itemText
  switch (event.outcome) {
    case 'hit':
      return joinSentences([
        `당신은 ${event.spellName} 주문을 ${event.targetName}에게 걸었습니다.`,
        `주문이 ${event.damage}만큼의 피해를 주었습니다.`,
        event.killed ? `당신은 ${withJosa(event.targetName, '을/를')} 죽였습니다.` : null,
      ])
    case 'self':
      return joinSentences([
        `당신은 ${event.spellName} 주문을 자신에게 겁니다.`,
        `주술이 ${event.damage}만큼의 피해를 주었습니다.`,
        event.clampedToOne ? '!! 좋아요.. 죽을려면 무슨짓을 못하겠어요. !!' : null,
      ])
    case 'failed':
      return '당신의 주문이 실패했습니다.'
    case 'mage-only':
      return '도술사만이 쓸 수 있는 마법입니다.'
    case 'restored':
      if (
        event.effect.kind === 'teleport' &&
        event.effect.resisted &&
        event.target.kind === 'player'
      )
        return teleportResistedCastText(event.target.name)
      return joinSentences([
        `당신은 ${event.spellName} 주문을 ${describeSupportTarget(event.target)} 걸었습니다.`,
        describeSupportEffect(event.effect),
      ])
    case 'debuffed':
      return describeDebuffed(event)
    case 'buffed':
      return describeBuffCast(event.effect, event.target, event.extended) ?? JSON.stringify(event)
  }
}

// 디버프 효과 하나의 적용·반탄 문구. resisted가 null이면 그 주문에는 반탄 원문이 없다(스키마 refine이 막아
// 와이어로는 오지 않는다). 효과별 Record라 효과 종류가 늘면 키 누락이 컴파일 오류로 드러난다.
type DebuffWording<Text> = Record<
  DebuffEffectKind,
  { readonly applied: Text; readonly resisted: Text | null }
>

// 본인 문구(magic:cast debuffed) — 대상 이름만 받는다.
const DEBUFF_CAST_TEXT: DebuffWording<(target: string) => string> = {
  befuddle: {
    applied: (target) =>
      joinSentences([
        `당신은 흑기를 땅에 꼿으며 ${target}에게 일종인 흑안법을 걸었습니다.`,
        '주술을 걸자 갑자기 흑기에서 검은기류가 피어올라 그의 정신을 혼수상태에 빠뜨립니다.',
      ]),
    resisted: null,
  },
  blind: {
    applied: (target) =>
      joinSentences([
        `당신의 손가락을 ${target}의 눈을 향하고서 실명 주문를 외웁니다.`,
        '검은안개같은 기운이 손가락에서 나와 그의 눈을 찌르자 괴성을 지릅니다. 악~~ 내눈..',
      ]),
    resisted: null,
  },
  fear: {
    applied: (target) =>
      joinSentences([
        `당신은 지옥구술을 ${target}에게 던졌습니다.`,
        '구슬이 펑하고 터지면서 공포의 기운이 그를 둘러쌉니다.',
        '악~~~ 저리가~~ 갑자기 그가 괴성을 지르면서 공포에 떨기 시작합니다.',
      ]),
    resisted: (target) =>
      joinSentences([
        `${target}의 주위에 공포의 기운이 둘러쌉니다.`,
        '하지만, 그가 기합을 지르자 금새 그 기운이 사라졌습니다.',
      ]),
  },
  silence: {
    applied: (target) =>
      joinSentences([
        `당신은 잽싸게 쫓아가 ${target}의 목을 치면서 봉합구 주문을 외웁니다.`,
        '그는 입을 벌려 말을 하려 하지만 목소리가 들이지 않습니다.',
      ]),
    resisted: null,
  },
  charm: {
    applied: (target) =>
      joinSentences([
        `당신은 ${target}에게 거울을 비추며 이혼대법을 겁니다.`,
        '거울을 보고나자 당신을 보면서 괜히 히죽히죽 거립니다. 드디어 맛 갔군.',
      ]),
    resisted: () => '상대의 기가 당신의 주문을 반탄시킵니다.',
  },
  drainExp: {
    applied: (target) =>
      joinSentences([
        `당신은 ${target}에게 백치술의 주문을 외웁니다.`,
        '그는 갑자기 멍청해진듯 주위를 두리번 거립니다.',
        `${withJosa(target, '이/가')} 싸웠던 얼마간의 경험들을 잊어버린것 같습니다.`,
      ]),
    resisted: null,
  },
}

// 관찰자 문구(magic:debuffObserved) — 첫 %M은 시전자, 둘째 %M은 대상 이름이다.
export const DEBUFF_OBSERVED_TEXT: DebuffWording<(actor: string, target: string) => string> = {
  befuddle: {
    applied: (actor, target) =>
      joinSentences([
        `${withJosa(actor, '이/가')} 흑기를 땅에 꼿으며 혼동술의 일종인 흑안법을 ${target}에게 걸었습니다.`,
        '주술을 걸자 갑자기 흑기에서 검은기류가 피어올라 그의 정신을 혼수상태에 빠뜨립니다.',
      ]),
    resisted: null,
  },
  blind: {
    applied: (actor, target) =>
      joinSentences([
        `${withJosa(actor, '이/가')} 손가락을 ${target}의 눈을 향하고서 실명 주문를 외웠습니다.`,
        '검은안개같은 기운이 손가락에서 나와 그의 눈을 찌르자 괴성을 지릅니다. 악~~ 내눈..',
      ]),
    resisted: null,
  },
  fear: {
    applied: (actor, target) =>
      joinSentences([
        `${withJosa(actor, '이/가')} ${target}에게 지옥구술을 던졌습니다.`,
        '구슬이 펑하고 터지자 갑자기 그가 괴성을 지릅니다. 악~~~ 저리가~~',
        '그는 공포에 떨지만 당신의 눈에는 아무것도 보이지 않습니다.',
      ]),
    resisted: null,
  },
  silence: {
    applied: (actor, target) =>
      joinSentences([
        `${withJosa(actor, '이/가')} 잽싸게 쫓아가 ${target}의 목을 치면서 봉합구 주문을 외웁니다.`,
        '그는 입을 벌려 말을 하려 하지만 목소리가 들이지 않습니다.',
      ]),
    resisted: null,
  },
  charm: {
    applied: (actor, target) =>
      joinSentences([
        `${withJosa(actor, '이/가')} ${target}에게 거울을 비추며 이혼대법을 겁니다.`,
        '거울을 보고나자 당신을 보면서 괜히 히죽히죽 거립니다. 저 자식이 미쳤나?',
      ]),
    resisted: (actor, target) =>
      `${withJosa(actor, '이/가')} 이혼대법을 ${target}에게 걸려고 합니다.`,
  },
  drainExp: {
    applied: (actor, target) =>
      joinSentences([
        `${withJosa(actor, '이/가')} ${target}에게 백치술의 주문을 외웁니다.`,
        '그는 갑자기 멍청해진듯 주위를 두리번 거립니다.',
      ]),
    resisted: null,
  },
}

function describeDebuffed(event: Extract<MagicCastEvent, { outcome: 'debuffed' }>): string {
  const entry = DEBUFF_CAST_TEXT[event.effect]
  const text = event.resisted ? entry.resisted : entry.applied
  return text === null ? JSON.stringify(event) : text(event.targetName)
}

function describeDebuffObserved(event: DebuffObservedEvent): string {
  const entry = DEBUFF_OBSERVED_TEXT[event.effect]
  const text = event.resisted ? entry.resisted : entry.applied
  return text === null ? JSON.stringify(event) : text(event.actor.name, event.targetName)
}

function describeMagicReceived(event: MagicReceivedEvent): string {
  if (event.effect.kind === 'teleport' && event.effect.resisted)
    return teleportResistedReceivedText(actorSubject(event.actor))
  return joinSentences([
    `${actorSubject(event.actor)} 당신에게 ${event.spellName} 주문을 걸었습니다.`,
    describeSupportEffect(event.effect),
  ])
}

// 대상 통지의 주어 — actor가 null이면 시전자가 수신자에게 투명하다는 뜻이라 원본처럼 `누군가가`로 쓴다(#229 D20).
// "누군가"는 받침이 없는 고정 낱말이라 조사를 확정한다. 이름은 받침으로 고른다.
function actorSubject(actor: MagicReceivedEvent['actor']): string {
  return actor === null ? '누군가가' : withJosa(actor.name, '이/가')
}

// 지원 주문 대상 표시 — 조사 `에게`까지 붙인 형태다.
function describeSupportTarget(target: SupportTarget): string {
  switch (target.kind) {
    case 'self':
      return '자신에게'
    case 'player':
      return `${target.name}에게`
    case 'room':
      return '방 안의 모두에게'
  }
}

// 지원 주문 효과 문장 — kind별로 빠짐없이 분기한다(새 kind가 생기면 반환 누락이 컴파일 오류로 드러난다).
export function describeSupportEffect(effect: SupportEffect): string {
  switch (effect.kind) {
    case 'heal':
      return hpRestoredText(effect.amount)
    case 'fullHeal':
      return '체력이 모두 회복되었습니다.'
    case 'restore':
      return joinSentences([
        hpRestoredText(effect.amount),
        effect.manaRestored ? '도력이 모두 회복되었습니다.' : null,
      ])
    case 'cure':
      return CURE_TEXT[effect.status]
    case 'teleport':
      return '몸이 안개에 휩싸이며 어디론가로 이동됩니다.' // magic4.c:354
    case 'uncurse':
      return '몸에서 저주가 물러가는 것이 느껴집니다.' // magic6.c:290
  }
}

function hpRestoredText(amount: number): string {
  return `체력이 ${amount}만큼 회복되었습니다.`
}

// 해제 효과 문장 — Record라 상태 값이 늘면 키 누락이 컴파일 오류로 드러난다.
const CURE_TEXT: Record<Extract<SupportEffect, { kind: 'cure' }>['status'], string> = {
  poison: '독이 해독되었습니다.',
  disease: '병이 치료되었습니다.',
  blind: '눈이 다시 보입니다.',
}

function describeMagicObserved(event: MagicObservedEvent): string {
  const actorName = event.actor.name
  if (event.target.kind === 'self') {
    return `${withJosa(actorName, '이/가')} ${event.spellName} 주술을 자신에게 걸고 있습니다.`
  }
  if (event.target.kind === 'player') {
    return `${withJosa(actorName, '이/가')} ${event.spellName} 주문을 ${event.target.name}에게 외웁니다.`
  }
  const targetName = event.target.name
  return joinSentences([
    `${withJosa(actorName, '이/가')} ${event.spellName} 주문을 ${targetName}에게 외웁니다.`,
    event.killed
      ? `${withJosa(actorName, '이/가')} ${withJosa(targetName, '을/를')} 죽여버렸습니다.`
      : null,
  ])
}

function describeProgressTrained(event: ProgressTrainedEvent): string {
  const gained = event.levelsGained > 0 ? ` (+${event.levelsGained})` : ''
  return joinSegments([`[수련] 레벨 ${event.level}${gained}`, PRESTIGE_TEXT[event.prestige]])
}

// 승급 표시 — Record라 승급 값이 늘면 키 누락이 컴파일 오류로 드러난다. none은 표시하지 않는다.
const PRESTIGE_TEXT: Record<ProgressTrainedEvent['prestige'], string | null> = {
  invincible: '무적',
  caretaker: '초인',
  none: null,
}

// 사망 스냅샷 문구 — 오라클 사망 처리가 장비 낙하 단계에서 본인에게 출력하는 원문.
const DEATH_DROP_TEXT = '당신은 죽으면서 몇가지 물건을 떨어뜨렸습니다.'

function describeInventorySnapshot(event: InventorySnapshotEvent): string | null {
  if (event.reason === 'entry') return null
  // 사망 스냅샷 — 오라클은 낙하 여부와 무관하게 이 문구를 무조건 출력한다. 소지품 목록은 쓰지 않는다.
  if (event.reason === 'death') return DEATH_DROP_TEXT
  const carriedNames = event.items.filter((item) => !item.equipped).map((item) => item.name)
  if (carriedNames.length === 0) return '소지품: 없음.'
  return `소지품: ${formatNameList(carriedNames)}.`
}

// 여러 문장을 공백 하나로 이어 한 줄로 만든다.
function joinSentences(sentences: readonly (string | null)[]): string {
  return joinNonNull(sentences, ' ')
}
