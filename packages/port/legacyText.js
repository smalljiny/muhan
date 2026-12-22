'use strict';
/*
 * legacyText.js — 원본 글을 원본 단말 화면에 보이던 글자로 푸는 순수 함수.
 * 원본 제작자가 줄 편집으로 남긴 백스페이스와 ANSI 제어열이 디스크의 글에 그대로 있다.
 * 백스페이스 규칙은 클라이언트의 같은 이름 함수(packages/client/src/components/legacyText.ts)와 같다.
 * 이 패키지는 의존성 없는 CommonJS라 가져오지 못하므로 따로 둔다. 다른 점은 줄바꿈을 남기는 것,
 * 빈 결과를 공백 한 칸으로 두는 것, 서식 문자를 지우지 않는 것이다.
 */

const ESC = '\u001B';
const BACKSPACE = '\b';
// ANSI 제어열(CSI). ESC를 정규식에 바로 적으면 no-control-regex에 걸려 상수로 끼워 넣는다.
const CSI_RE = new RegExp(`${ESC}\\[[0-9;]*[A-Za-z]`, 'g');
const CONTROL_RE = /(?!\n)\p{Cc}/u;
const DROPPED_CONTROL_RE = /(?![\n\b])\p{Cc}/gu;

/** 화면 칸 수 — 원본 EUC-KR 바이트 폭과 같다. ASCII는 1칸, 그 밖은 2칸이다. */
function cellWidth(char) {
  return char.charCodeAt(0) < 0x80 ? 1 : 2;
}

/**
 * 한 줄의 백스페이스를 푼다. 커서만 한 칸 왼쪽으로 가고(첫 칸에서 멈춘다) 뒤 글자가 앞 글자를 덮는다.
 * 반쪽만 덮인 글자의 나머지 칸은 공백이 된다.
 */
function applyBackspaces(line) {
  if (!line.includes(BACKSPACE)) return line;
  // 칸마다 글자 하나. 2칸 글자의 오른쪽 칸은 빈 문자열이다.
  const cells = [];
  let column = 0;
  for (const char of line) {
    if (char === BACKSPACE) {
      column = Math.max(0, column - 1);
      continue;
    }
    const end = column + cellWidth(char);
    if (cells[column] === '') cells[column - 1] = ' ';
    if (cells[end] === '') cells[end] = ' ';
    cells[column] = char;
    if (end - column === 2) cells[column + 1] = '';
    column = end;
  }
  return cells.join('');
}

/**
 * 원본 글을 정리한다. 제어열을 통째로 지운 뒤(ESC만 먼저 지우면 `[31m`이 남는다) 줄바꿈과 백스페이스 밖의
 * 제어 문자를 지우고, 줄마다 백스페이스를 푼다. 다 지워진 글은 공백 한 칸이다. 원본 화면에서도 보이는
 * 글자가 없었고, 빈 이름은 이벤트 검증에서 거부된다.
 */
function cleanLegacyText(text) {
  if (!CONTROL_RE.test(text)) return text;
  const printable = text.replace(CSI_RE, '').replace(DROPPED_CONTROL_RE, '');
  return printable.split('\n').map(applyBackspaces).join('\n') || ' ';
}

module.exports = { cleanLegacyText };
