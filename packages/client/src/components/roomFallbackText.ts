// 방 정보가 비었거나 모를 때 화면에 쓰는 문구. 방 패널(RoomPanel), 인접 지도(ExitMap), 지역 지도(RegionMapPicture), 로그의 방 띠(RoomBand)가 함께 쓴다.

/** 빈 방 이름·설명 대체 문구. 서버가 채우면 월드 데이터를 오염시키므로 표시 계층이 담당한다(OQ2·OQ2'). */
export const UNNAMED_ROOM = '이름 없는 곳'
export const NO_DESCRIPTION = '설명이 없다.'

/**
 * 방이나 지역의 이름을 적는 문구. 안 가 본 곳은 null이고, 이름이 없는 방은 빈 문자열이다. 끝에 공백이 붙은 이름이 있어
 * 떼고 적는다.
 */
export const placeText = (place: string | null): string =>
  place === null ? '안 가 본 곳' : place.trim() || UNNAMED_ROOM

/**
 * 가시 출구가 0개인 방의 정식 카피 — 데이터 결손 대체가 아니다(위 두 상수와 범주가 다르다).
 * 빈 `exits` 배열은 그 자체로 정확한 표현이라 서버가 채울 성질이 아니고, OQ2 결정 범위 밖이다.
 */
export const NO_EXIT = '나갈 곳이 없다.'

/** 그림에서 모르는 곳을 나타내는 글. */
export const UNKNOWN_MARK = '?'
