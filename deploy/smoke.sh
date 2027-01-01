#!/usr/bin/env bash
# 운영 구성(compose.prod.yml)을 비밀 값 없이 띄워 확인한다. 사용: bash deploy/smoke.sh
# 자기 프로젝트 이름으로 띄우고, 실패해도 자기가 만든 컨테이너·볼륨·네트워크·이미지만 지운다.
# SMOKE_LOG_DIR을 주면 실패했을 때 그 폴더의 compose.log에 로그를 남긴다.
# macOS의 bash 3.2에서도 돌아야 한다.
set -euo pipefail

ROOT="$(CDPATH= cd "$(dirname "$0")/.." && pwd)"
PROJECT="muhan-smoke-$$"
# 게임 서버와 같은 URI로 붙어 복제셋 구성원의 주소도 함께 확인한다.
MONGO_URI='mongodb://mongo:27017/?replicaSet=rs0'

# ---- 보고 ----

pass() { printf 'ok - %s\n' "$1"; }

# $( … ) 안에서 부르지 않는다. 출력이 삼켜진다.
fail() {
  printf 'not ok - %s: %s\n' "$1" "$2"
  exit 1
}

# expect_equal <이름> <기대> <실제>
expect_equal() {
  if [ "$2" = "$3" ]; then
    pass "$1"
  else
    fail "$1" "기대 '$2', 실제 '$3'"
  fi
}

# expect_contains <이름> <들어 있어야 할 글> <실제>
expect_contains() {
  case "$3" in
    *"$2"*) pass "$1" ;;
    *) fail "$1" "'$2'이 없다. 실제 '$3'" ;;
  esac
}

# ---- 준비 ----

if ! docker compose version >/dev/null 2>&1; then
  echo 'Docker와 Compose 플러그인이 필요합니다.' >&2
  exit 1
fi
if ! node --version >/dev/null 2>&1; then
  echo 'Node.js가 필요합니다.' >&2
  exit 1
fi

if ! node -e "require('node:module').createRequire(process.argv[1]).resolve('ws')" \
  "$ROOT/packages/server/package.json" 2>/dev/null; then
  echo '소켓을 확인할 ws가 없습니다. 먼저 pnpm install을 돌리세요.' >&2
  exit 1
fi

# 셸에 있는 값은 --env-file보다 우선하므로 먼저 지운다.
unset SITE_ADDRESS FIREBASE_PROJECT_ID FIREBASE_WEB_API_KEY FIREBASE_AUTH_DOMAIN FIREBASE_KEY_FILE
unset MONGODB_DB_NAME LOG_LEVEL SMOKE_HTTP_PORT SMOKE_HTTPS_PORT
unset HTTP_RATE_CAPACITY HTTP_RATE_REFILL_PER_SEC
unset COMPOSE_FILE COMPOSE_PROFILES COMPOSE_PROJECT_NAME COMPOSE_ENV_FILES

WORK="$(mktemp -d)"
# 끝까지 갔을 때만 1이 된다. bash 3.2는 없는 변수를 읽고 죽어도 EXIT trap에 0을 넘긴다.
COMPLETED=0

# 모든 compose 호출은 이 함수를 거친다. --env-file을 주어 루트의 .env(운영 값)를 읽지 않는다.
dc() {
  docker compose --env-file "$WORK/smoke.env" -p "$PROJECT" \
    -f "$ROOT/compose.prod.yml" -f "$ROOT/deploy/compose.smoke.yml" "$@"
}

# prod_config <env 파일> [인자…]: 겹치지 않은 운영 파일을 읽기만 한다.
prod_config() {
  local env_file="$1"
  shift
  docker compose --env-file "$env_file" -p "$PROJECT" -f "$ROOT/compose.prod.yml" config "$@"
}

# docker inspect와 compose config의 전체 출력에는 환경 변수가 들어 있으므로 찍지 않는다.
save_logs() {
  if [ -n "${SMOKE_LOG_DIR:-}" ]; then
    mkdir -p "$SMOKE_LOG_DIR"
    {
      dc ps -a
      dc logs --no-color --timestamps
    } >"$SMOKE_LOG_DIR/compose.log" 2>&1
  else
    {
      dc ps -a
      dc logs --no-color --timestamps --tail 50
    } >&2
  fi
}

cleanup() {
  local status=$?
  set +e
  # 정리가 도중에 끊기지 않게 한다.
  trap '' HUP INT TERM
  if [ "$status" -eq 0 ] && [ "$COMPLETED" -ne 1 ]; then
    status=1
  fi
  # env 파일을 쓰기 전이면 띄운 것이 없다.
  if [ ! -f "$WORK/smoke.env" ]; then
    rm -rf "$WORK"
    exit "$status"
  fi
  if [ "$status" -ne 0 ]; then
    save_logs
  fi
  if ! dc down -v --rmi local; then
    echo "정리하지 못했습니다. 프로젝트 이름: $PROJECT" >&2
    if [ "$status" -eq 0 ]; then
      status=1
    fi
  fi
  rm -rf "$WORK"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

# 둘을 동시에 열어 서로 다른 빈 포트를 받는다.
free_ports() {
  node -e "
    const { createServer } = require('node:net')
    const servers = [createServer(), createServer()]
    let waiting = servers.length
    for (const server of servers) {
      server.listen(0, '127.0.0.1', () => {
        waiting -= 1
        if (waiting > 0) return
        console.log(servers.map((each) => each.address().port).join(' '))
        for (const each of servers) each.close()
      })
    }
  "
}

PORTS="$(free_ports)"
SMOKE_HTTP_PORT="${PORTS% *}"
SMOKE_HTTPS_PORT="${PORTS#* }"

# 키 파일은 컨테이너의 node 사용자가 읽을 수 있어야 한다. 모든 값은 가짜다.
echo '{}' >"$WORK/firebase-key.json"
chmod 644 "$WORK/firebase-key.json"
cat >"$WORK/smoke.env" <<ENV
SITE_ADDRESS=localhost
FIREBASE_PROJECT_ID=smoke-project
FIREBASE_WEB_API_KEY=smoke-web-api-key
FIREBASE_AUTH_DOMAIN=smoke-project.example.com
FIREBASE_KEY_FILE=$WORK/firebase-key.json
SMOKE_HTTP_PORT=$SMOKE_HTTP_PORT
SMOKE_HTTPS_PORT=$SMOKE_HTTPS_PORT
ENV

# ---- 도움 함수 ----

up() { dc up -d --wait --wait-timeout 300 "$@"; }

# inspect <서비스> <형식>
inspect() { docker inspect --format "$2" "$(dc ps -a -q "$1")"; }

mongo_eval() { dc exec -T mongo mongosh "$MONGO_URI" --quiet --eval "$1" </dev/null; }

# has_document <_id>: 있으면 1, 없으면 0을 찍는다.
has_document() {
  mongo_eval "print(db.getSiblingDB('muhan').smoke_check.countDocuments({ _id: '$1' }))"
}

replica_set_id() { mongo_eval 'print(rs.conf().settings.replicaSetId.toString())'; }

# request <경로> [curl 인자…]: 상태는 STATUS에, 머리글과 본문은 $WORK의 headers와 body에 담는다.
STATUS=''
request() {
  local path="$1"
  shift
  STATUS="$(curl -sS --max-time 10 --noproxy '*' --cacert "$WORK/ca.crt" \
    -D "$WORK/headers" -o "$WORK/body" -w '%{http_code}' "$@" \
    "https://localhost:$SMOKE_HTTPS_PORT$path")" || fail "GET $path" 'curl이 실패했다'
}

# header <소문자 이름>: 마지막 요청의 머리글 값을 찍는다. 없으면 아무것도 찍지 않는다.
header() {
  awk -v name="$1" '
    tolower(substr($0, 1, length(name) + 1)) == name ":" {
      sub(/^[^:]*:[ \t]*/, "")
      sub(/\r$/, "")
      print
    }
  ' "$WORK/headers"
}

# process_status <항목>: 받아 둔 /proc/1/status에서 그 항목의 첫 값을 찍는다.
process_status() { awk -v name="$1:" '$1 == name { print $2 }' "$WORK/status"; }

# ---- 확인 ----

check_transaction() {
  mongo_eval "
    const session = db.getMongo().startSession()
    session.startTransaction()
    session.getDatabase('muhan').smoke_check.insertOne({ _id: 'kept' })
    session.commitTransaction()
    session.endSession()
  " >/dev/null || fail '트랜잭션이 커밋된다' 'mongosh가 실패했다'
  expect_equal '트랜잭션이 커밋된다' 1 "$(has_document kept)"
}

check_required_values() {
  local name
  # 다 채우면 통과해야 아래의 실패가 비운 값 때문인 것을 알 수 있다.
  prod_config "$WORK/smoke.env" -q || fail '필수 값을 채우면 구성을 읽는다' 'config가 실패했다'
  for name in SITE_ADDRESS FIREBASE_PROJECT_ID FIREBASE_WEB_API_KEY FIREBASE_AUTH_DOMAIN FIREBASE_KEY_FILE; do
    sed "s|^$name=.*|$name=|" "$WORK/smoke.env" >"$WORK/blank.env"
    if prod_config "$WORK/blank.env" -q 2>"$WORK/blank.err"; then
      fail "필수 값이 비면 멈춘다 ($name)" '비어 있는데 통과했다'
    fi
    grep -q "$name" "$WORK/blank.err" || fail "필수 값이 비면 멈춘다 ($name)" '오류에 이름이 없다'
    pass "필수 값이 비면 이름을 알리고 멈춘다 ($name)"
  done
}

# 서버의 기본값이 compose와 같아, 이름이 어긋나도 기본 한도로는 드러나지 않는다.
check_rate_limit_values() {
  local values
  {
    cat "$WORK/smoke.env"
    echo 'HTTP_RATE_CAPACITY=7'
    echo 'HTTP_RATE_REFILL_PER_SEC=3'
  } >"$WORK/rate.env"
  prod_config "$WORK/rate.env" --format json >"$WORK/rate.json" ||
    fail '한도를 .env에서 받는다' 'config가 실패했다'
  values="$(node -e "
    const { services } = JSON.parse(require('node:fs').readFileSync(process.argv[1], 'utf8'))
    const { HTTP_RATE_CAPACITY, HTTP_RATE_REFILL_PER_SEC } = services.server.environment
    console.log(HTTP_RATE_CAPACITY, HTTP_RATE_REFILL_PER_SEC)
  " "$WORK/rate.json")"
  expect_equal '한도를 .env에서 받는다' '7 3' "$values"
}

check_ports() {
  local service published
  for service in mongo server; do
    expect_equal "${service}는 포트를 열지 않는다" 0 \
      "$(inspect "$service" '{{len .HostConfig.PortBindings}}')"
  done
  expect_equal 'web은 80과 443만 연다' '443/tcp 80/tcp ' \
    "$(inspect web '{{range $port, $_ := .HostConfig.PortBindings}}{{println $port}}{{end}}' |
      sed '/^$/d' | sort | tr '\n' ' ')"
  # 검사가 web의 포트를 덮으므로 겹치지 않은 운영 파일을 따로 본다.
  prod_config "$WORK/smoke.env" --format json >"$WORK/prod.json" ||
    fail '운영 파일은 web의 80과 443만 연다' 'config가 실패했다'
  published="$(node -e "
    const { services } = JSON.parse(require('node:fs').readFileSync(process.argv[1], 'utf8'))
    console.log(
      Object.entries(services)
        .flatMap(([name, { ports = [] }]) =>
          ports.map((port) => [name, port.host_ip ?? '*', port.published, port.target].join(':')),
        )
        .sort()
        .join(' '),
    )
  " "$WORK/prod.json")"
  expect_equal '운영 파일은 web의 80과 443만 연다' 'web:*:443:443 web:*:80:80' "$published"
}

# Caddy가 스스로 만든 인증서를 받아 온다.
copy_ca() {
  dc cp web:/data/caddy/pki/authorities/local/root.crt "$WORK/ca.crt" >/dev/null 2>&1
}

# wait_for_web <이름>: 받아 둔 인증서로 답할 때까지 기다린다. 인증서 검증은 끄지 않는다.
# 처음 한 번만 인증서를 받으므로, 다시 띄운 뒤에는 같은 인증서가 남았는지도 확인한다.
wait_for_web() {
  local deadline=$((SECONDS + 60))
  until { [ -s "$WORK/ca.crt" ] || copy_ca; } &&
    curl -sf --max-time 2 --noproxy '*' --cacert "$WORK/ca.crt" -o /dev/null \
      "https://localhost:$SMOKE_HTTPS_PORT/"; do
    if [ "$SECONDS" -ge "$deadline" ]; then
      fail "$1" '60초 안에 답하지 않았다'
    fi
    sleep 1
  done
  pass "$1"
}

check_static_files() {
  local asset path location policy
  request /
  expect_equal 'GET /의 상태' 200 "$STATUS"
  expect_equal 'GET /의 캐시' no-cache "$(header cache-control)"
  expect_equal 'GET /의 X-Content-Type-Options' nosniff "$(header x-content-type-options)"
  expect_equal 'GET /의 X-Frame-Options' DENY "$(header x-frame-options)"
  expect_equal 'GET /의 Referrer-Policy' strict-origin-when-cross-origin "$(header referrer-policy)"
  expect_equal 'GET /에 Cross-Origin-Opener-Policy가 없다' '' "$(header cross-origin-opener-policy)"
  expect_equal 'GET /에 Alt-Svc가 없다' '' "$(header alt-svc)"
  # 환경 변수가 web에 닿지 않아도 Caddy는 빈 값으로 뜨므로, 채워진 값을 본다.
  policy="$(header content-security-policy)"
  expect_contains 'GET /의 정책은 적지 않은 것을 막는다' "default-src 'none';" "$policy"
  expect_contains 'GET /의 정책에 게임 소켓의 주소가 있다' "connect-src 'self' wss://localhost " "$policy"
  expect_contains 'GET /의 정책에 인증 도메인이 있다' \
    'frame-src https://smoke-project.example.com;' "$policy"
  case "$policy" in
    *unsafe-inline* | *unsafe-eval*)
      fail 'GET /의 정책에 unsafe-inline과 unsafe-eval이 없다' "실제 '$policy'"
      ;;
    *) pass 'GET /의 정책에 unsafe-inline과 unsafe-eval이 없다' ;;
  esac
  grep -q '<div id="app">' "$WORK/body" || fail 'GET /의 본문' '게임 화면이 아니다'

  asset="$(sed -n 's/.*"\(\/assets\/[^"]*\.js\)".*/\1/p' "$WORK/body" | head -n 1)"
  [ -n "$asset" ] || fail '해시가 든 파일의 상태' 'index.html에서 스크립트를 찾지 못했다'
  request "$asset"
  expect_equal '해시가 든 파일의 상태' 200 "$STATUS"
  expect_equal '해시가 든 파일의 캐시' 'public, max-age=31536000, immutable' "$(header cache-control)"
  request "$asset" -H 'Accept-Encoding: gzip'
  expect_equal '글 파일을 압축해 보낸다' gzip "$(header content-encoding)"

  for path in /no-such-page /health /dev/login; do
    request "$path"
    expect_equal "${path}의 상태" 404 "$STATUS"
    if grep -q '<div id="app">' "$WORK/body"; then
      fail "${path}의 본문" '게임 화면을 돌려줬다'
    fi
  done
  request /assets/no-such-file.js
  expect_equal '없는 해시 파일의 상태' 404 "$STATUS"
  expect_equal '없는 해시 파일을 캐시하지 않는다' '' "$(header cache-control)"

  # Caddy가 스스로 답한 404와 서버로 넘긴 응답에도 같은 정책이 붙는다.
  for path in /no-such-page /auth/session; do
    request "$path"
    expect_equal "${path}의 정책이 GET /와 같다" "$policy" "$(header content-security-policy)"
  done

  STATUS="$(curl -sS --max-time 10 --noproxy '*' -D "$WORK/headers" -o /dev/null -w '%{http_code}' \
    "http://localhost:$SMOKE_HTTP_PORT/")" || fail 'HTTP를 HTTPS로 돌린다' 'curl이 실패했다'
  expect_equal 'HTTP를 HTTPS로 돌린다' 308 "$STATUS"
  location="$(header location)"
  case "$location" in
    https://localhost/*) pass 'HTTP를 돌리는 주소' ;;
    *) fail 'HTTP를 돌리는 주소' "기대 'https://localhost/…', 실제 '$location'" ;;
  esac
  expect_equal '웹 이미지에는 빌드한 파일만 있다' 'assets index.html ' \
    "$(dc exec -T web ls -A /srv </dev/null | tr '\n' ' ')"
}

check_session() {
  request /auth/session -H 'Cookie: __session=dev-seed-session-cookie'
  expect_equal 'GET /auth/session의 상태' 200 "$STATUS"
  expect_equal 'GET /auth/session의 캐시' no-store "$(header cache-control)"
  grep -q '"authenticated":true' "$WORK/body" ||
    fail '웹을 거쳐 로그인을 확인한다' '로그인하지 않은 것으로 답했다'
  pass '웹을 거쳐 로그인을 확인한다'
}

# 셋은 서로 의존하지 않고 대부분 기다리는 시간이라 함께 돌린다.
check_sockets() {
  local hold forbidden slow hold_status=0 forbidden_status=0 slow_status=0
  node "$ROOT/deploy/smoke-client.mjs" hold "$SMOKE_HTTPS_PORT" "$WORK/ca.crt" &
  hold=$!
  node "$ROOT/deploy/smoke-client.mjs" forbidden "$SMOKE_HTTPS_PORT" "$WORK/ca.crt" &
  forbidden=$!
  node "$ROOT/deploy/smoke-client.mjs" slow-header "$SMOKE_HTTPS_PORT" "$WORK/ca.crt" &
  slow=$!
  # 모두 끝난 뒤에 판정해 실패한 뒤의 로그에 다른 오류가 섞이지 않게 한다.
  wait "$hold" || hold_status=$?
  wait "$forbidden" || forbidden_status=$?
  wait "$slow" || slow_status=$?
  expect_equal '게임 소켓이 15초 쉬어도 이어진다' 0 "$hold_status"
  expect_equal '다른 Origin의 게임 소켓은 403이다' 0 "$forbidden_status"
  expect_equal '머리글을 끝내지 않은 연결을 10초 만에 닫는다' 0 "$slow_status"
}

# 이미지에 없어야 할 것을 찾아 찍는다. 살펴볼 폴더가 없으면 헛되이 통과하지 않게 그것도 찍는다.
FIND_UNWANTED='
  for dir in /app/packages/server/dist /app/packages/shared/dist /app/node_modules/.pnpm; do
    [ -d "$dir" ] || echo "없음: $dir"
  done
  for path in /app/packages/*/src \
    /app/node_modules/.pnpm/tsx@* /app/node_modules/.pnpm/vitest@* \
    /app/node_modules/.pnpm/typescript@* /app/node_modules/.pnpm/vite@*; do
    if [ -e "$path" ]; then echo "$path"; fi
  done
  find /app -name node_modules -prune -o \
    "(" -name .env -o -name ".env.*" -o -name .secrets \
      -o -name "*firebase-adminsdk*.json" ")" -print
'

check_server_image() {
  local unwanted image_env
  expect_equal '서버는 root가 아닌 사용자로 돈다' 1000 "$(dc exec -T server id -u </dev/null)"
  # 개발용 로그인은 키 파일을 읽지 않으므로 붙은 것과 읽히는 것을 따로 본다.
  dc exec -T server sh -c 'test -r "$GOOGLE_APPLICATION_CREDENTIALS"' </dev/null ||
    fail '서버가 Firebase 키 파일을 읽을 수 있다' '파일이 없거나 권한이 없다'
  pass '서버가 Firebase 키 파일을 읽을 수 있다'
  unwanted="$(dc exec -T server sh -c "$FIND_UNWANTED" </dev/null)" ||
    fail '서버 이미지에 소스, 개발 의존성, 비밀 값이 없다' '이미지를 살펴보지 못했다'
  expect_equal '서버 이미지에 소스, 개발 의존성, 비밀 값이 없다' '' "$unwanted"
  image_env="$(docker image inspect --format '{{range .Config.Env}}{{println .}}{{end}}' \
    "$(inspect server '{{.Image}}')")" || fail '서버 이미지에 로그인 설정이 없다' 'inspect가 실패했다'
  # 검사는 NODE_ENV를 덮어쓰므로 이미지의 값을 따로 본다.
  expect_equal '서버 이미지는 운영 모드다' NODE_ENV=production \
    "$(printf '%s\n' "$image_env" | grep '^NODE_ENV=')"
  # 값은 찍지 않고 이름만 견준다.
  expect_equal '서버 이미지에 로그인 설정이 없다' '' \
    "$(printf '%s\n' "$image_env" | sed -n 's/^\(FIREBASE[^=]*\)=.*/\1/p; s/^\(GOOGLE[^=]*\)=.*/\1/p')"
}

# 설정의 글자가 아니라 떠 있는 프로세스를 본다. 설정이 있어도 적용되지 않은 경우까지 드러난다.
# 기록의 자리는 앞에서 준비 검사와 check_transaction이 mongosh를 돌렸기에 볼 수 있다.
check_privileges() {
  local service none=0000000000000000
  expect_equal 'mongo에서 돌린 명령의 사용자는 mongodb다' 999 "$(dc exec -T mongo id -u </dev/null)"
  for service in mongo server web; do
    dc exec -T "$service" cat /proc/1/status </dev/null >"$WORK/status" ||
      fail "${service}의 권한을 읽는다" '/proc/1/status를 읽지 못했다'
    expect_equal "${service}에 Linux 권한이 없다" "$none $none $none" \
      "$(process_status CapPrm) $(process_status CapEff) $(process_status CapBnd)"
    expect_equal "${service}는 권한을 새로 얻지 못한다" 1 "$(process_status NoNewPrivs)"
    if [ "$service" = mongo ]; then
      expect_equal 'mongo의 첫 프로세스는 mongodb로 돈다' 999 "$(process_status Uid)"
    fi
  done
  # 있는 경로를 찍게 해, 명령이 실패하거나 기록이 아예 없을 때에도 통과하지 않게 한다.
  expect_equal 'mongosh의 기록은 DB 볼륨 밖에 남는다' /tmp/.mongodb \
    "$(dc exec -T mongo sh -c \
      'for path in /tmp/.mongodb /data/db/.mongodb; do if [ -e "$path" ]; then echo "$path"; fi; done' \
      </dev/null)"
}

check_ops_command() {
  dc exec -T server node packages/server/dist/ops/nameCheckMain.js check </dev/null ||
    fail '이미지 안에서 운영 명령이 돈다' '종료 코드가 0이 아니다'
  pass '이미지 안에서 운영 명령이 돈다'
}

# 서버 로그에서 첫 상태 줄을 찾는다. 없으면 아무것도 찍지 않고, 값이 모두 수이면 ok를, 아니면 수가 아닌
# 필드의 이름을 찍는다. JSON이 아닌 줄은 건너뛴다.
READ_HEALTH_LINE='
  const fields = [
    "uptimeSec", "tickLagMaxMs", "tickDurationMaxMs", "connections", "characters",
    "creatureLedgers", "savesWaiting", "rssMb", "heapUsedMb",
  ]
  const parse = (line) => {
    try {
      return JSON.parse(line)
    } catch {
      return null
    }
  }
  const health = require("node:fs")
    .readFileSync(process.argv[1], "utf8")
    .split("\n")
    .map(parse)
    .find((entry) => entry?.event === "server.health")
  if (health) {
    const wrong = fields.filter((name) => typeof health[name] !== "number")
    console.log(wrong.length === 0 ? "ok" : wrong.join(" "))
  }
'

# 소켓 확인 뒤, 서버를 멈추기 전에 부른다. 서버가 여기까지 한 번만 떠서 로그에 기동 한 번의 기록만 있고,
# 소켓 확인의 15초가 이미 지나 덜 기다린다. 맨 끝에 두면 check_persistence가 컨테이너를 새로 만든 뒤라
# 거의 1분을 다시 기다린다.
# 느린 컴퓨터에서는 경고로 남을 수 있어 수준과 값의 크기는 보지 않는다.
check_health_log() {
  local deadline=$((SECONDS + 75)) result=''
  while :; do
    # 로그를 받지 못한 것과 읽지 못한 것을 나눠 알리려고 파일로 받는다.
    dc logs --no-color --no-log-prefix server >"$WORK/server.log" ||
      fail '서버가 상태를 로그에 남긴다' '로그를 받지 못했다'
    result="$(node -e "$READ_HEALTH_LINE" "$WORK/server.log")" ||
      fail '서버가 상태를 로그에 남긴다' '로그를 읽지 못했다'
    [ -z "$result" ] || break
    if [ "$SECONDS" -ge "$deadline" ]; then
      fail '서버가 상태를 로그에 남긴다' '75초 안에 남기지 않았다'
    fi
    sleep 2
  done
  expect_equal '서버 상태 줄의 값이 모두 수다' ok "$result"
}

check_server_stop() {
  local started elapsed
  started=$SECONDS
  dc stop server || fail '서버를 멈춘다' 'stop이 실패했다'
  elapsed=$((SECONDS - started))
  if [ "$elapsed" -ge 60 ]; then
    fail '서버가 60초 안에 끝난다' "${elapsed}초 걸렸다"
  fi
  pass '서버가 60초 안에 끝난다'
  expect_equal '서버가 종료 코드 0으로 끝난다' 0 "$(inspect server '{{.State.ExitCode}}')"
  up || fail '서버를 다시 띄운다' 'up --wait가 실패했다'
  expect_equal '다시 띄운 서버가 준비된다' healthy "$(inspect server '{{.State.Health.Status}}')"
  check_session
}

# docs/deploy.md의 백업과 복구 명령을 그대로 돌린다. -T가 없으면 터미널 처리가 이진 내용을 망가뜨린다.
check_backup() {
  dc exec -T mongo mongodump --archive --gzip --oplog >"$WORK/backup.archive.gz" </dev/null ||
    fail '서버를 끄지 않고 백업한다' 'mongodump가 실패했다'
  [ -s "$WORK/backup.archive.gz" ] || fail '서버를 끄지 않고 백업한다' '파일이 비어 있다'
  pass '서버를 끄지 않고 백업한다'

  mongo_eval "
    const checks = db.getSiblingDB('muhan').smoke_check
    checks.deleteOne({ _id: 'kept' })
    checks.insertOne({ _id: 'after_backup' })
  " >/dev/null || fail '백업한 뒤 내용을 바꾼다' 'mongosh가 실패했다'
  expect_equal '백업한 뒤 문서를 지웠다' 0 "$(has_document kept)"
  expect_equal '백업한 뒤 문서를 넣었다' 1 "$(has_document after_backup)"

  # 서버의 메모리에 있는 상태가 되돌린 내용을 덮지 않게 먼저 멈춘다.
  dc stop server || fail '서버를 멈추고 복구한다' 'stop이 실패했다'
  expect_equal '복구하기 전에 서버가 멈춰 있다' false "$(inspect server '{{.State.Running}}')"
  dc exec -T mongo mongorestore --archive --gzip --oplogReplay --drop <"$WORK/backup.archive.gz" \
    2>"$WORK/restore.log" || {
    cat "$WORK/restore.log" >&2
    fail '서버를 멈추고 복구한다' 'mongorestore가 실패했다'
  }
  # 일부 문서만 실패하면 종료 코드가 0일 수 있다.
  grep -q ' 0 document(s) failed to restore' "$WORK/restore.log" || {
    cat "$WORK/restore.log" >&2
    fail '서버를 멈추고 복구한다' '복구하지 못한 문서가 있다'
  }
  expect_equal '복구하는 동안 서버가 멈춰 있다' false "$(inspect server '{{.State.Running}}')"
  pass '서버를 멈추고 복구한다'
  up || fail '복구한 뒤 서버를 띄운다' 'up --wait가 실패했다'
  expect_equal '복구한 뒤 서버가 준비된다' healthy "$(inspect server '{{.State.Health.Status}}')"
  check_session
  expect_equal '지운 문서가 복구된다' 1 "$(has_document kept)"
  expect_equal '백업한 뒤에 넣은 문서는 없다' 0 "$(has_document after_backup)"
}

check_persistence() {
  local before
  before="$(replica_set_id)" || fail '복제셋의 식별자를 읽는다' 'mongosh가 실패했다'
  dc stop || fail '스택을 멈춘다' 'stop이 실패했다'
  expect_equal 'mongo가 종료 코드 0으로 끝난다' 0 "$(inspect mongo '{{.State.ExitCode}}')"
  dc down || fail '스택을 내린다' 'down이 실패했다'
  up || fail '스택을 다시 올린다' 'up --wait가 실패했다'
  expect_equal '스택을 내렸다 올려도 문서가 남는다' 1 "$(has_document kept)"
  expect_equal '스택을 내렸다 올려도 복제셋이 그대로다' "$before" "$(replica_set_id)"
  wait_for_web '스택을 내렸다 올려도 인증서가 그대로다'
  check_session
}

# expect_limited <이름> [curl 인자…]: 쉬는 동안 토큰이 차므로 429가 나올 때까지 잇달아 보낸다.
expect_limited() {
  local name="$1" attempt=0
  shift
  STATUS=''
  while [ "$STATUS" != 429 ] && [ "$attempt" -lt 10 ]; do
    request /auth/session "$@"
    attempt=$((attempt + 1))
  done
  expect_equal "$name" 429 "$STATUS"
}

# 서버 컨테이너에서 웹으로 한꺼번에 보내고 상태를 모아 찍는다. 인증서는 표준 입력으로 받는다.
REQUEST_FROM_SERVER='
  const { get } = require("node:https")
  const ca = require("node:fs").readFileSync(0)
  const send = () =>
    new Promise((resolve, reject) => {
      get(
        {
          host: "web",
          servername: "localhost",
          path: "/auth/session",
          headers: { Host: "localhost" },
          ca,
          agent: false,
          timeout: 10000,
        },
        (response) => {
          response.resume()
          response.on("end", () => resolve(response.statusCode))
        },
      )
        .on("timeout", function () { this.destroy(new Error("10초 안에 답하지 않았다")) })
        .on("error", reject)
    })
  Promise.all(Array.from({ length: 30 }, send)).then(
    (statuses) => console.log([...new Set(statuses)].sort().join(" ")),
    (error) => {
      console.error(error.message)
      process.exit(1)
    },
  )
'

# 이 컴퓨터의 한도를 다 쓰므로 맨 끝에 부른다.
check_rate_limit() {
  local counts accepted limited statuses
  curl -sS -Z --parallel-max 50 --max-time 60 --noproxy '*' --cacert "$WORK/ca.crt" \
    -o /dev/null -w '%{http_code}\n' \
    "https://localhost:$SMOKE_HTTPS_PORT/auth/session?n=[1-300]" >"$WORK/statuses" ||
    fail '한도를 넘은 요청만 막는다' 'curl이 실패했다'
  counts="$(sort "$WORK/statuses" | uniq -c | awk '{ printf "%s:%s ", $2, $1 }')"
  accepted="$(grep -c '^200$' "$WORK/statuses" || true)"
  limited="$(grep -c '^429$' "$WORK/statuses" || true)"
  if [ "$((accepted + limited))" -ne 300 ] || [ "$accepted" -lt 100 ] || [ "$limited" -lt 1 ]; then
    fail '한도를 넘은 요청만 막는다' "300개의 상태가 $counts"
  fi
  pass '한도를 넘은 요청만 막는다'

  expect_limited '한도를 다 쓰면 429다'
  expect_equal '429의 Retry-After' 1 "$(header retry-after)"
  expect_equal '429의 캐시' no-store "$(header cache-control)"
  grep -q too_many_requests "$WORK/body" || fail '429의 본문' 'too_many_requests가 없다'
  pass '429의 본문'
  expect_limited '주소를 지어내도 막힌다' -H 'X-Forwarded-For: 203.0.113.7'

  request /
  expect_equal '막힌 동안에도 정적 파일은 받는다' 200 "$STATUS"

  # 모두가 웹 컨테이너의 주소 하나로 묶이면 여기서 막힌다.
  # 30개를 보내 명령이 뜨는 동안 찬 토큰 몇 개로는 통과하지 못하게 한다.
  statuses="$(dc exec -T server node -e "$REQUEST_FROM_SERVER" <"$WORK/ca.crt")" ||
    fail '주소가 다른 쪽은 막히지 않는다' '서버 컨테이너에서 웹으로 보내지 못했다'
  expect_equal '주소가 다른 쪽은 막히지 않는다' 200 "$statuses"
}

check_required_values
check_rate_limit_values
up --build || fail '스택이 준비된다' 'up --wait가 실패했다'
expect_equal '스택이 준비된다' healthy "$(inspect server '{{.State.Health.Status}}')"
check_transaction
check_ports
check_server_image
check_privileges
check_ops_command
wait_for_web '웹이 HTTPS로 답한다'
check_static_files
check_session
check_sockets
check_health_log
check_server_stop
check_backup
check_persistence
check_rate_limit
COMPLETED=1
echo '모두 통과했다.'
