'use strict';
/*
 * 방별 방 파일(rooms/r#####.json)과 번들 rooms.json의 일치 검사.
 *
 * 변환기는 같은 방을 두 곳에 쓴다. 한쪽만 다시 커밋하면 둘이 어긋난다(#289).
 * 이 모듈은 world 디렉터리를 읽기만 하고 변환기를 실행하지 않는다.
 * 비교는 파싱 뒤 깊은 비교라 키 순서·공백 차이는 어긋남으로 보지 않는다.
 */
const fs = require('fs');
const path = require('path');
const util = require('util');

const ROOM_FILE_PATTERN = /^r\d{5}\.json$/;
const REGEN_COMMAND = 'node packages/port/convertWorld.js legacy/muhan data/world';
const MAX_LISTED_IDS = 20;

const byNumber = (a, b) => a - b;

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// 배열에서 2회 이상 나오는 id를 오름차순으로
function duplicatesOf(ids) {
  const counts = new Map();
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts].filter(([, n]) => n > 1).map(([id]) => id).sort(byNumber);
}

function expectedFileName(id) {
  return `r${String(id).padStart(5, '0')}.json`;
}

/**
 * world 디렉터리의 번들 rooms.json과 rooms/r#####.json을 같은 id로 대조한다.
 * 번들에 같은 id가 둘 이상이면 내용 비교는 마지막 항목과 한다(duplicateBundleIds가 따로 잡는다).
 * @param {string} worldDir rooms.json과 rooms/를 담은 디렉터리
 * @returns {{differing: number[], onlyInFiles: number[], onlyInBundle: number[],
 *   nameMismatches: {file: string, id: number}[], duplicateFileIds: number[],
 *   duplicateBundleIds: number[], fileCount: number, bundleCount: number}}
 *   id 배열은 모두 오름차순, nameMismatches는 파일명 오름차순, bundleCount는 합치기 전 번들 배열 길이
 */
function findRoomFileMismatches(worldDir) {
  const bundleRooms = readJson(path.join(worldDir, 'rooms.json'));
  const bundle = new Map(bundleRooms.map((r) => [r.id, r]));
  const roomsDir = path.join(worldDir, 'rooms');
  const fileNames = fs.readdirSync(roomsDir).filter((f) => ROOM_FILE_PATTERN.test(f));

  // 같은 id 방별 파일이 여럿이어도 id는 한 번만 싣는다(중복은 duplicateFileIds가 따로 잡는다)
  const differing = new Set();
  const onlyInFiles = new Set();
  const nameMismatches = [];
  const fileIds = [];
  for (const name of fileNames) {
    const fileRoom = readJson(path.join(roomsDir, name));
    fileIds.push(fileRoom.id);
    if (name !== expectedFileName(fileRoom.id)) {
      nameMismatches.push({ file: name, id: fileRoom.id });
    }
    const bundleRoom = bundle.get(fileRoom.id);
    if (bundleRoom === undefined) {
      onlyInFiles.add(fileRoom.id);
    } else if (!util.isDeepStrictEqual(fileRoom, bundleRoom)) {
      differing.add(fileRoom.id);
    }
  }
  const seen = new Set(fileIds);
  const onlyInBundle = [...bundle.keys()].filter((id) => !seen.has(id));

  return {
    differing: [...differing].sort(byNumber),
    onlyInFiles: [...onlyInFiles].sort(byNumber),
    onlyInBundle: onlyInBundle.sort(byNumber),
    nameMismatches: nameMismatches.sort((a, b) => a.file.localeCompare(b.file)),
    duplicateFileIds: duplicatesOf(fileIds),
    duplicateBundleIds: duplicatesOf(bundleRooms.map((r) => r.id)),
    fileCount: fileNames.length,
    bundleCount: bundleRooms.length,
  };
}

// 분류 한 줄: 앞 MAX_LISTED_IDS개 항목(id 또는 표시 문자열)과 총 개수
function formatCategory(label, ids) {
  const shown = ids.slice(0, MAX_LISTED_IDS).join(', ');
  const rest = ids.length > MAX_LISTED_IDS ? ` 외 ${ids.length - MAX_LISTED_IDS}개` : '';
  return `- ${label} (총 ${ids.length}개): ${ids.length ? shown + rest : '없음'}`;
}

/**
 * findRoomFileMismatches 결과를 사람이 읽을 메시지로 만든다.
 * 새 분류(nameMismatches·duplicateFileIds·duplicateBundleIds)가 없으면 빈 배열로 다룬다.
 * @param {ReturnType<typeof findRoomFileMismatches>} result
 * @returns {string}
 */
function formatRoomFileMismatches(result) {
  const nameMismatches = (result.nameMismatches ?? []).map(({ file, id }) => `${file}(id ${id})`);
  return [
    `방별 방 파일과 번들 rooms.json이 어긋난다 (방별 파일 ${result.fileCount}개, 번들 ${result.bundleCount}개).`,
    formatCategory('내용이 다른 방', result.differing),
    formatCategory('방별 파일에만 있는 방', result.onlyInFiles),
    formatCategory('번들에만 있는 방', result.onlyInBundle),
    formatCategory('파일명과 id가 다른 방별 파일', nameMismatches),
    formatCategory('방별 파일 둘 이상에 나오는 id', result.duplicateFileIds ?? []),
    formatCategory('번들에 둘 이상 나오는 id', result.duplicateBundleIds ?? []),
    `저장소 루트에서 재생성: ${REGEN_COMMAND}`,
  ].join('\n');
}

module.exports = { findRoomFileMismatches, formatRoomFileMismatches };
