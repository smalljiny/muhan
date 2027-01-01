/**
 * roomFlags — 방 상태 플래그 비트 상수의 기준(mtype.h). room.flags는 8바이트(64비트) number[]라
 * `hasFlag`(door.ts)로 읽는다(hex-string F_ISSET 전용 hexFlags.ts와 구분).
 *
 * 회복실(RHEALR)·주술 금지(RNOMAG)·realm 4종(REARTH~RWATER)·플레이어 위험방 4종(RPHARM~RPBEFU)을 여기서 단일 정의한다.
 * magic/offensiveSpell.ts(방 상성)·combat/dot.ts·combat/healthPulse.ts(위험방 DoT·재생 주기)·
 * progression/regen.ts(회복실 가산)·ws/castGates.ts(시전 게이트 ④)가 이 모듈을 import해 중복을 없앤다.
 * 제물 방(RDUMPR 1)은 items/drop.ts가 쓴다.
 * 상점 방 3종(RSHOPP·RPAWNS·RREPAI)은 상점 명령 판정이 쓴다. RDUMPR와 비트가 겹치지 않는다(mtype.h:304-308 순서 그대로).
 * moveGates.ts의 RNOKIL(11)·RSUVIV(36)·RONEPL(14)·RTWOPL(15)·RTHREE(16)와 비트 충돌 없음
 * (RNOMAG 17은 RTHREE 16 바로 위 — mtype.h 방 플래그 표 순서 그대로).
 * 상점(RSHOPP)·은행(RBANK)·우체국(RPOSTO)·전당포(RPAWNS)·수리점(RREPAI)은 world/roomView.ts가 방 뷰의 시설(`services`)로도 싣는다.
 * 어둠 방 2종(RDARKR 8·RDARKN 9)은 RREPAI 7과 RPOSTO 10 사이라 위 비트들과 겹치지 않는다(mtype.h:309-310).
 * world/roomSight.ts의 방 어둠 판정이 쓴다.
 */

/**
 * 상점 방 — RSHOPP bit 0(mtype.h:304 `Shoppe`). 품목·사의 진입 게이트. 진열 목록은 roomId+1 방(창고)에서 읽는다
 * (command7.c list·buy).
 */
export const RSHOPP = 0

/**
 * 제물 방 — RDUMPR bit 1(mtype.h:305 `Dump`). 버린 물건을 바닥에 두지 않고 없애며 제물 보상(gold+10·exp+2,
 * `모두` 버리기는 물건마다 gold+10)을 준다(command2.c:1336-1340 drop, drop_all_rom). items/drop.ts가 판정한다.
 */
export const RDUMPR = 1

/** 전당포 방 — RPAWNS bit 2(mtype.h:306 `Pawn Shoppe`). 팔아의 진입 게이트이고 가치는 RPAWNS·RREPAI 중 하나면 통과한다(command7.c sell·value). */
export const RPAWNS = 2

/** 수리점 방 — RREPAI bit 7(mtype.h:308 `Repair Shoppe`). 수리의 진입 게이트(command8.c repair). 가치도 이 방에서 허용한다(command7.c value). */
export const RREPAI = 7

/** 늘 어두운 방 — RDARKR bit 8(mtype.h:309 `Room is dark always`). 빛 없으면 방 표시를 가린다(room.c:521). */
export const RDARKR = 8

/** 밤에 어두운 방 — RDARKN bit 9(mtype.h:310 `Room is dark at night`). 21시~5시(`t<6 || t>20`)에 어둡다(room.c:522). */
export const RDARKN = 9

/** 우체국 방 — RPOSTO bit 10(mtype.h). 우편 명령의 진입 게이트(post.c:39·143·182). 기준 월드에서 방 1040 하나다. */
export const RPOSTO = 10

/** 순간이동 금지 방 — RNOTEL bit 12(mtype.h:313 `Cannot teleport to this room`). 공간이동 목적지에서 뺀다(magic4.c:309). */
export const RNOTEL = 12

/** 회복실 방 — RHEALR bit 13(mtype.h). 재생 +100 가산(player.c:592-593)과 `LT_HEALS` interval /3 가속. */
export const RHEALR = 13

/** 주술 금지 방 — RNOMAG bit 17(mtype.h:318). 주문 시전 거부(magic1.c:73-75 cast 게이트 ④). */
export const RNOMAG = 17

/** 영구 흔적 방 — RPTRAK bit 18(mtype.h:319 `Permanent tracks in room`). 이동·가·도망이 흔적을 덮어쓰지 않는다(command2.c:495). */
export const RPTRAK = 18

/** 땅 realm 방 — REARTH bit 19(mtype.h). EARTH 강화·WIND 약화(상성). */
export const REARTH = 19
/** 바람 realm 방 — RWINDR bit 20(mtype.h). WIND 강화·EARTH 약화. */
export const RWINDR = 20
/** 불 realm 방 — RFIRER bit 21(mtype.h). FIRE 강화·WATER 약화. */
export const RFIRER = 21
/** 물 realm 방 — RWATER bit 22(mtype.h). WATER 강화·FIRE 약화. */
export const RWATER = 22

/** 플레이어 가해 방 — RPHARM bit 24(mtype.h). 위험방 DoT 분기(player.c Branch C)의 유일한 진입 게이트. */
export const RPHARM = 24
/** 플레이어 독 방 — RPPOIS bit 25(mtype.h). 방문 틱마다 독을 부여하는 독 source(player.c F_SET PPOISN). */
export const RPPOIS = 25
/** 플레이어 mp 드레인 방 — RPMPDR bit 26(mtype.h). 틱마다 mp를 MIN(mpCurrent,3) 감소시킨다. */
export const RPMPDR = 26
/** 플레이어 혼란 방 — RPBEFU bit 27(mtype.h). LT_ATTCK 쿨다운 부여(combat-state 담당, #99 보류). */
export const RPBEFU = 27

/** 물약 금지 방 — RNOPOT bit 31(mtype.h:332 `no potion room`). 마셔 명령 7단계 거부(magic1.c:606-609). */
export const RNOPOT = 31

/**
 * 주문 지속 강화 방 — RPMEXT bit 32(mtype.h:333 "Player magic spell extend"). 버프 시전 시 방 플래그가
 * 세팅돼 있으면 dur에 RPMEXT 보너스(표준 +800, detect/fly +600)를 가산한다(magic5-8.c
 * `F_ISSET(ply_ptr->parent_rom, RPMEXT)`). computeBuffDur input.rpmext의 방 판정 소스(#85 G5).
 */
export const RPMEXT = 32

/** 투표소 방 — RELECT bit 34(mtype.h:335). 투표 명령의 진입 게이트(command11.c:202-205). 기준 월드에서 방 1999 하나다. */
export const RELECT = 34

/** 대장간 방 — RFORGE bit 35(mtype.h:336 "무기 제련소"). 제련·무기만들기의 진입 게이트(command7.c:683·887). */
export const RFORGE = 35

/** 패거리 전용 방 — RONFML bit 38(mtype.h:339 `Only Family`). 봐 출구 엿보기 거부("그 방은 볼 수가 없습니다.", command2.c:80). */
export const RONFML = 38

/** 은행 방 — RBANK bit 39(mtype.h:340 `Bank`). 은행 명령(잔액·입금·출금·보관물·받아)의 진입 게이트(bank.c). 기준 월드에서 방 11·1027 두 곳이다. */
export const RBANK = 39

/** 사유지 방 — RONMAR bit 40(mtype.h:341 주석은 `결혼한 사람만 갈수 있음`이지만 판정은 집 번호를 본다, command2.c:534). 봐 출구 엿보기 거부(command2.c:80). */
export const RONMAR = 40

/** 결혼식장 방 — RMARRI bit 41(mtype.h:342). 결혼 명령의 진입 게이트. 기준 월드 방 3299 `예식장`. */
export const RMARRI = 41
