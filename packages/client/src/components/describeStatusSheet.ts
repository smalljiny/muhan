// 건강(health)·정보(info) 결과 이벤트 info:result의 로그 한 행 문구를 만드는 순수 함수
// (status-health-info-commands 스펙 §3.4). describeInfoEvent가 action으로 위임한다. 원문은
// legacy/muhan/src/command4.c의 printf다 — health(:30-108), info(:234-311)·info_2(:319-384).
//
// 변환 규칙: 줄 배열을 `\n`으로 이어 한 행으로 만들고, 원문 처음·끝의 `\n`은 로그 행 구분이 대신한다. 줄 끝 채움
// 공백은 지우지 않는다. 숫자 `%-Nd`·ASCII `%-Ns`는 padEnd, `%2d`는 padStart, `%d`·`%lu`·`%ld`는 채움 없음. 한글이
// 들어가는 폭 지정은 정보의 직업 `%-20s` 하나라 그것만 padLegacy(EUC-KR 바이트 폭)로 채운다. ANSI 색은 그리지
// 않는다. 정보는 두 화면을 한 행에 그리고 [엔터] 프롬프트(:305)는 그리지 않는다(D4).
import { classLabel, displayTitle, raceLabel } from 'shared/protocol'
import type { ServerEvent } from 'shared/protocol'

import { padLegacy } from './legacyPad'

type InfoResultEvent = Extract<ServerEvent, { type: 'info:result' }>
type HealthResult = Extract<InfoResultEvent, { action: 'health' }>
type InfoSheetResult = Extract<InfoResultEvent, { action: 'info' }>
type ActiveEffect = InfoSheetResult['effects'][number]
type HealthMarkers = HealthResult['markers']

// 상태 표지 — 켜진 것마다 원본 순서로 덧붙인다. 앞뒤 공백이 있어 둘이 이어지면 공백 둘이다.
const HEALTH_MARKER_LABELS: readonly (readonly [keyof HealthMarkers, string])[] = [
  ['hidden', ' *은신* '], // command4.c:54
  ['poisoned', ' *중독* '], // command4.c:59
  ['charmed', ' *최면* '], // command4.c:65
  ['silenced', ' *벙어리* '], // command4.c:71
  ['diseased', ' *질병* '], // command4.c:77
]

// 건강 경험치 줄 라벨 — 초인은 향상치(:96), 그 밖은 목표치(:100).
const EXP_LABELS: Readonly<Record<HealthResult['expLabel'], string>> = {
  advance: '[향상치]', // command4.c:96
  goal: '[목표치]', // command4.c:100
}

// 성향 문구 alstr — 앞 공백, good은 끝 공백까지 원문 그대로다.
const ALIGNMENT_TEXT: Readonly<Record<InfoSheetResult['alignmentBand'], string>> = {
  evil: ' (악합니다)', // command4.c:252
  neutral: ' (평범합니다)', // command4.c:254
  good: ' (선합니다) ', // command4.c:256
}

/** 현재 주문 효과 라벨 — command4.c:355-368 순서·문구 그대로(은둔감지·주문감지는 카탈로그 이름과 다른 원문 라벨). */
export const ACTIVE_EFFECT_LABELS: Readonly<Record<ActiveEffect, string>> = Object.freeze({
  bless: '성현진', // command4.c:355
  light: '발광', // command4.c:356
  protect: '수호진', // command4.c:357
  invisible: '은둔법', // command4.c:358
  detectInvisible: '은둔감지', // command4.c:359
  detectMagic: '주문감지', // command4.c:360
  levitate: '부양술', // command4.c:361
  resistFire: '방열진', // command4.c:362
  fly: '비상술', // command4.c:363
  resistMagic: '보마진', // command4.c:364
  knowAlignment: '선악감지', // command4.c:365
  resistCold: '방한진', // command4.c:366
  breatheWater: '수생술', // command4.c:367
  earthShield: '지방호', // command4.c:368
})

// 빈 목록 문구(:342·:370)
const NONE_TEXT = '없음.'

const SECONDS_PER_MINUTE = 60
const SECONDS_PER_HOUR = 3_600
const SECONDS_PER_DAY = 86_400

// 접속시간 줄(:270-276) — 원본의 `>` 비교 그대로라 꼭 3600초·86400초에는 윗단위가 빠진다.
function playTimeLine(seconds: number): string {
  const days = seconds > SECONDS_PER_DAY ? `${Math.floor(seconds / SECONDS_PER_DAY)}일 ` : ''
  const hours =
    seconds > SECONDS_PER_HOUR
      ? `${Math.floor((seconds % SECONDS_PER_DAY) / SECONDS_PER_HOUR)}시간 `
      : ''
  const minutes = Math.floor((seconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE)
  return `접속시간 : ${days}${hours}${minutes}분`
}

// 임무 줄 — 1번부터 이어서 완료한 개수(:377-380)
function questLine(progress: number): string {
  return progress === 0
    ? '당신은 현재 달성한 임무가 없습니다.' // :379
    : `당신은 현재 임무 ${progress}까지 달성하였습니다.` // :380
}

// `%-Nd`·ASCII `%-Ns`
function left(value: number | string, width: number): string {
  return String(value).padEnd(width)
}

// `%2d%%`
function percent(value: number): string {
  return `${String(value).padStart(2)}%`
}

// 이름들을 `, `로 잇고 끝을 `.`로, 없으면 `없음.`(:341-350·:369-374)
function listText(names: readonly string[]): string {
  return names.length === 0 ? NONE_TEXT : `${names.join(', ')}.`
}

/** 건강(점수) 결과 네 줄(command4.c:50-106). */
export function describeHealth(event: HealthResult): string {
  const markers = HEALTH_MARKER_LABELS.filter(([key]) => event.markers[key])
    .map(([, label]) => label)
    .join('')
  const hp = `${event.hpCurrent}/${event.hpMax}`
  const mp = `${event.mpCurrent}/${event.mpMax}`
  return [
    `${event.name} : ${displayTitle(event.title, event.class, event.level, false)} (레벨 ${event.level})${markers}`, // :50-79
    ` [체  력] ${left(hp, 16)} [도  력] ${left(mp, 16)}[방어력]: ${event.defense}`, // :86-92
    ` ${EXP_LABELS[event.expLabel]} ${left(event.expValue, 16)} [  돈  ] ${event.gold}냥`, // :95-102
    ` 당신은 ${event.description}서 있습니다.`, // :106
  ].join('\n')
}

/** 정보 결과 24줄 — info·info_2 두 화면을 한 행으로 그린다(command4.c:262-379). */
export function describeInfoSheet(event: InfoSheetResult): string {
  const [strength, dexterity, constitution, intelligence, piety] = event.stats
  const [sharp, thrust, blunt, pole, missile] = event.weaponProficiency
  const [earth, wind, fire, water] = event.realmProficiency
  const chaos = event.chaos ? '악' : '선'
  const effects = event.effects.map((effect) => ACTIVE_EFFECT_LABELS[effect])
  return [
    `[이  름] ${event.name}        [칭  호] ${displayTitle(event.title, event.class, event.level, false)}`, // :262
    '',
    `[레  벨] ${left(event.level, 20)}       [종  족] ${raceLabel(event.race)}`, // :264
    `[직  업] ${padLegacy(classLabel(event.class), 20)}       [성  향] ${chaos} ${ALIGNMENT_TEXT[event.alignmentBand]}`, // :266
    playTimeLine(event.playedSeconds), // :270-276
    '',
    `[  힘  ] ${left(strength, 2)}      [민  첩] ${left(dexterity, 2)}      [맷  집] ${left(constitution, 2)}`, // :278
    `[지  식] ${left(intelligence, 2)}      [신앙심] ${left(piety, 2)}`, // :280
    '',
    `[체  력] ${left(event.hpCurrent, 5)}/${left(event.hpMax, 5)}          [경험치] ${event.experience} ( ${event.expRemaining}의 경험치가 필요합니다. )`, // :283
    `[도  력] ${left(event.mpCurrent, 5)}/${left(event.mpMax, 5)}          [  돈  ] ${left(event.gold, 7)}`, // :286
    `[방어력] ${left(event.defense, 5)}                [소지품 무게] ${event.weight} 근 (총 ${event.itemCount}개).`, // :288
    '',
    '## 무기사용능력 ##', // :291
    '',
    `[ 도 ] ${percent(sharp)}         [ 검 ] ${percent(thrust)}         [ 봉 ] ${percent(blunt)}`, // :292
    `[ 창 ] ${percent(pole)}         [ 궁 ] ${percent(missile)}`, // :295
    '',
    '## 주 술  계 열 ##:', // :298
    `[ 땅 ] ${percent(earth)}      [바람] ${percent(wind)}    [ 불 ] ${percent(fire)}   [ 물 ] ${percent(water)}`, // :300
    '', // 프롬프트(:305)를 빼고 info_2 첫 줄바꿈(:336)과 합친 빈 줄 하나
    `주문: ${listText(event.spells)}`, // :336-352
    `당신의 현주문: ${listText(effects)}`, // :354-375
    questLine(event.questProgress), // :377-380
  ].join('\n')
}
