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

/**
 * world 디렉터리의 번들 rooms.json과 rooms/r#####.json을 같은 id로 대조한다.
 * @param {string} worldDir rooms.json과 rooms/를 담은 디렉터리
 * @returns {{differing: number[], onlyInFiles: number[], onlyInBundle: number[], fileCount: number, bundleCount: number}}
 *   id 배열은 모두 오름차순
 */
function findRoomFileMismatches(worldDir) {
  const bundle = new Map(readJson(path.join(worldDir, 'rooms.json')).map((r) => [r.id, r]));
  const roomsDir = path.join(worldDir, 'rooms');
  const fileNames = fs.readdirSync(roomsDir).filter((f) => ROOM_FILE_PATTERN.test(f));

  const differing = [];
  const onlyInFiles = [];
  const seen = new Set();
  for (const name of fileNames) {
    const fileRoom = readJson(path.join(roomsDir, name));
    seen.add(fileRoom.id);
    const bundleRoom = bundle.get(fileRoom.id);
    if (bundleRoom === undefined) {
      onlyInFiles.push(fileRoom.id);
    } else if (!util.isDeepStrictEqual(fileRoom, bundleRoom)) {
      differing.push(fileRoom.id);
    }
  }
  const onlyInBundle = [...bundle.keys()].filter((id) => !seen.has(id));

  return {
    differing: differing.sort(byNumber),
    onlyInFiles: onlyInFiles.sort(byNumber),
    onlyInBundle: onlyInBundle.sort(byNumber),
    fileCount: fileNames.length,
    bundleCount: bundle.size,
  };
}

// 분류 한 줄: 앞 MAX_LISTED_IDS개 id와 총 개수
function formatCategory(label, ids) {
  const shown = ids.slice(0, MAX_LISTED_IDS).join(', ');
  const rest = ids.length > MAX_LISTED_IDS ? ` 외 ${ids.length - MAX_LISTED_IDS}개` : '';
  return `- ${label} (총 ${ids.length}개): ${ids.length ? shown + rest : '없음'}`;
}

/**
 * findRoomFileMismatches 결과를 사람이 읽을 메시지로 만든다.
 * @param {ReturnType<typeof findRoomFileMismatches>} result
 * @returns {string}
 */
function formatRoomFileMismatches(result) {
  return [
    `방별 방 파일과 번들 rooms.json이 어긋난다 (방별 파일 ${result.fileCount}개, 번들 ${result.bundleCount}개).`,
    formatCategory('내용이 다른 방', result.differing),
    formatCategory('방별 파일에만 있는 방', result.onlyInFiles),
    formatCategory('번들에만 있는 방', result.onlyInBundle),
    `저장소 루트에서 재생성: ${REGEN_COMMAND}`,
  ].join('\n');
}

module.exports = { findRoomFileMismatches, formatRoomFileMismatches };
