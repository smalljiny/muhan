/**
 * items 배럴 — 아이템 타입 taxonomy·착용 슬롯 매핑의 공개 인터페이스.
 *
 * 오라클(mtype.h)의 object 타입(0~14)·착용 wearflag(1~20) 상수, 무기 판정(isWeapon),
 * 착용 명령 라우팅(routeWearCommand)·다중슬롯 해석(resolveSlot)를 노출한다.
 */
export {
  // object 타입 상수(0~14)
  SHARP,
  THRUST,
  BLUNT,
  POLE,
  MISSILE,
  ARMOR,
  POTION,
  SCROLL,
  WAND,
  CONTAINER,
  MONEY,
  KEY,
  LIGHTSOURCE,
  MISC,
  CONTAINER2,
  isWeapon,
  // 착용 슬롯 상수(wearflag 1~20)
  BODY,
  ARMS,
  LEGS,
  NECK1,
  NECK2,
  HANDS,
  HEAD,
  FEET,
  FINGER1,
  FINGER2,
  FINGER3,
  FINGER4,
  FINGER5,
  FINGER6,
  FINGER7,
  FINGER8,
  HELD,
  SHIELD,
  FACE,
  WIELD,
  MAXWEAR,
  routeWearCommand,
  resolveSlot,
  type WearCommand,
} from './taxonomy.js'

export {
  // object 플래그 비트 상수(mtype.h)
  ONOMAG,
  OGOODO,
  OEVILO,
  OENCHA,
  OSIZE1,
  OSIZE2,
  ORENCH,
  OWEARS,
  ONOMAL,
  ONOFEM,
  OCLSEL,
  ONSHAT,
  OMARRI,
  OEVENT,
  OWHELD,
  ONEWEV,
  // 종족 상수(RACE)
  DWARF,
  ELF,
  HALFELF,
  HOBBIT,
  HUMAN,
  ORC,
  HALFGIANT,
  GNOME,
  // 성별 상수
  MALE,
  FEMALE,
  // 게이트 predicate
  genderAllowed,
  alignmentAllowed,
  classAllowed,
  oclselBlocks,
  sizeAllowed,
  isCursed,
  isPersonalBound,
  isMarriageGated,
  needsRandEnchant,
} from './flags.js'

export {
  // object 템플릿 인덱스(objnum → ObjectTemplate)
  buildObjectTemplateIndex,
  loadObjectTemplates,
  type ObjectStats,
  type ObjectTemplate,
  type ObjectTemplateIndex,
} from './objectTemplate.js'

export {
  // 착용 장비 파생 스탯 변환(EffectiveStatContext 기여 부분집합)
  projectEquipStats,
  type EquippedPair,
  type EquipStatContribution,
} from './equipStats.js'

export {
  // 인스턴스↔템플릿 결합(EquippedPair 단일 출처) — 미해석은 호출자가 판단한다
  pairObject,
  pairObjects,
  // 인스턴스 속성 → ObjectStats 투영(description·shotscur 제외)
  projectStats,
} from './objectPairing.js'

export {
  // 인벤 스코프 이름 리졸버(오라클 study 2단 탐색 — find_obj 인벤 → ready 착용 스캔)
  resolveCarriedObject,
  // 착용품 지목 — 이름(슬롯 순서·가시성 게이트, 오라클 remove_obj)·id(게이트 없음)
  resolveWornObjectVisible,
  resolveWornObjectById,
  type CarriedObjectResolver,
} from './carriedTargetResolver.js'

export {
  // 방어구 착용 다층 게이트·슬롯 배치(오라클 command3.c wear)
  wearGate,
  // 무기 장착(ready)·쥠(hold) 다층 게이트(오라클 command3.c ready/hold)
  readyGate,
  holdGate,
  // 단일 착용 AC 소각 술어(오라클 `check_ac > 151`)
  isWearAcBurn,
  // 게이트별 거부 코드 목록(문구 표·테스트의 단일 출처)
  WEAR_GATE_REJECT_CODES,
  READY_GATE_REJECT_CODES,
  HOLD_GATE_REJECT_CODES,
  type WearGateRejectCode,
  type ReadyGateRejectCode,
  type HoldGateRejectCode,
  type WearBurnCode,
  type ReadyBurnCode,
  type BounceCode,
  type GateRejection,
  type GateOutcome,
  type WearActor,
  type WearParams,
  type ReadyParams,
  type HoldParams,
  type WearOutcome,
  type ReadyOutcome,
  type HoldOutcome,
} from './wear.js'

export {
  // 캐릭터 문서 → 착용 주체 어댑터(성별 미설정 = 여성, 미혼), ONEWEV 소유 일치(keys[2])
  toWearActor,
  isBoundOwner,
} from './wearActor.js'

export {
  // rand_enchant 확률 순수 함수(오라클 object.c) — draw>98→+3(2%)·>90→+2·>50→+1·≤50→무변화
  randEnchant,
  type EnchantResult,
} from './enchant.js'

export {
  // 소비 아이템 magic 배달 seam(오라클 magic1.c drink/readscroll/zap) — splno=magicpower-1, gated=false
  deliverConsumable,
  type ConsumeContext,
  type ConsumeOutcome,
  type DeliverConsumableParams,
} from './consume.js'
