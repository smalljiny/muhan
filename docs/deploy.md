# 서버 한 대에 배포하기

운영 구성(`compose.prod.yml`)으로 게임을 띄우고, 갱신하고, 백업하고, 되돌리는 방법이다. 명령은 모두 서버에 받은 저장소의 루트에서 돌린다.

> 운영 서버에서는 `-f compose.prod.yml` 없이 `docker compose`를 돌리지 않는다. 빠뜨리면 개발용 구성이 떠서 누구나 들어올 수 있는 개발용 로그인이 열린다.

## 구성

```
브라우저 ── 443 ──▶ web (Caddy) ─┬─ 정적 파일
                                └─ /game, /auth/session ──▶ server (Node) ──▶ mongo (복제셋 rs0)
```

| 서비스 | 일 | 바깥에 여는 포트 |
|---|---|---|
| `web` | HTTPS, 정적 파일, 게임 서버로 넘기기 | TCP 80, 443 |
| `server` | 게임 서버. 상태가 메모리에 있어 하나만 띄운다 | 없음 |
| `mongo` | 한 대짜리 복제셋. 비밀번호 없이 안쪽 네트워크에만 둔다 | 없음 |

| 볼륨 | 내용 | 지우면 |
|---|---|---|
| `mongo_data` | 계정과 캐릭터를 비롯한 모든 저장 데이터 | **게임의 모든 기록이 사라진다** |
| `caddy_data` | 인증서와 그 키 | 인증서를 다시 발급받는다. 자주 되풀이하면 발급 횟수 제한에 걸린다 |
| `mongo_config` | MongoDB의 설정 폴더 | 다시 만들어진다 |
| `caddy_config` | Caddy가 저장한 설정 | 다시 만들어진다 |

> `docker compose -f compose.prod.yml down -v`는 위의 볼륨을 모두 지운다. 운영 서버에서는 `-v`를 쓰지 않는다.

## 준비물

- 서버를 가리키는 도메인. 인증서를 받으려면 기동하기 전에 DNS가 서버를 가리켜야 한다. IPv6 주소(AAAA 레코드)는 [첫 배포](#기동)에서 로그의 주소를 확인하기 전에는 등록하지 않는다. Docker의 네트워크 구성에 따라 IPv6로 온 사람이 모두 주소 하나로 보일 수 있다.
- 바깥에서 닿는 TCP 포트 80과 443
- Docker Engine 25 이상과 Compose 플러그인 2.24.4 이상
- 서버에 받은 저장소. 이 구성이 들어간 릴리스의 태그로 옮겨 쓴다(`v0.3.0`까지는 없다). 파일은 기본 권한(`umask 022`)으로 받는다.
- x86 서버라면 AVX를 지원하는 CPU. 없으면 MongoDB 7이 뜨지 않는다. 이미지를 서버에서 빌드하므로 그만큼의 메모리와 디스크도 필요하다. 권장값은 아직 재지 않았다.
- Firebase 프로젝트와 서비스 계정 키 파일. 콘솔에서 할 일은 [README의 구글 로그인 설정](../README.md#시작하기)을 따른다.

Firebase 콘솔의 승인된 도메인에 게임의 주소(`SITE_ADDRESS`와 같은 값)를 더한다. 운영에 쓰는 프로젝트에서는 `localhost`를 지운다.

### 키 파일

키 파일은 저장소 밖에 둔다. 컨테이너에는 서버에 있는 파일의 주인과 권한이 그대로 보이므로, 게임 서버의 사용자(UID 1000)만 읽게 한다.

```bash
sudo chown 1000:1000 /<저장소 밖의 폴더>/<키 파일>.json
sudo chmod 400 /<저장소 밖의 폴더>/<키 파일>.json
```

## 값 채우기

```bash
cp deploy/env.example .env
chmod 600 .env
```

`.env`는 커밋되지 않고 이미지에도 들어가지 않는다. 필수 값이 비어 있으면 compose가 그 이름을 알리고 멈춘다.

| 변수 | 필수 | 값의 꼴 | 설명 |
|---|---|---|---|
| `SITE_ADDRESS` | 예 | `game.example.com` | 게임의 주소 하나. `https://`와 포트는 적지 않는다. 소문자로, 한글 도메인은 `xn--` 꼴로 적는다. 브라우저가 보내는 꼴과 다르면 로그인과 접속이 거부된다 |
| `FIREBASE_PROJECT_ID` | 예 | `<프로젝트 ID>` | 웹 앱의 `projectId` |
| `FIREBASE_WEB_API_KEY` | 예 | `<웹 API 키>` | 웹 앱의 `apiKey` |
| `FIREBASE_AUTH_DOMAIN` | 예 | `<인증 도메인>` | 웹 앱의 `authDomain`. `https://`는 적지 않는다 |
| `FIREBASE_KEY_FILE` | 예 | `/<저장소 밖의 폴더>/<키 파일>.json` | 키 파일의 절대 경로 |
| `MONGODB_DB_NAME` | 아니요 | `muhan` | DB 이름. 비우면 `muhan`이다 |
| `LOG_LEVEL` | 아니요 | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` 가운데 하나. 비우면 `info`다 |
| `HTTP_RATE_CAPACITY` | 아니요 | `120` | 한 주소(IP)에서 한꺼번에 받는 요청 수. 1 이상의 정수. 비우면 `120`이다 |
| `HTTP_RATE_REFILL_PER_SEC` | 아니요 | `2` | 그 뒤로 한 주소에서 1초에 더 받는 수. 1 이상의 정수. 비우면 `2`다 |

한 사람이 게임에 들어올 때 요청을 두 번에서 네 번 보낸다. 게임 안의 명령은 세지 않는다. 학교나 PC방처럼 여럿이 주소 하나를 쓰는 곳에서 막히면 두 값을 늘린다. `.env`를 고친 뒤 `docker compose -f compose.prod.yml up -d`로 게임 서버를 다시 띄워야 하며, 그때 접속이 모두 끊긴다.

## 기동

```bash
docker compose -f compose.prod.yml up -d --build
docker compose -f compose.prod.yml ps
```

`mongo`와 `server`가 `healthy`이고 `web`이 떠 있으면 된다. 첫 배포 때는 사람이 다음을 확인한다.

1. `https://<SITE_ADDRESS>`가 인증서 경고 없이 열린다.
2. 구글로 로그인된다. 안 되면 브라우저 콘솔에서 `Content Security Policy` 오류를 본다. 막힌 주소가 나오면 `deploy/Caddyfile`의 정책에 더하고 `web`을 다시 빌드한다.
3. 캐릭터를 만들고 게임에 들어가 움직인다.
4. `docker compose -f compose.prod.yml stop server`와 `up -d`를 돌리고 다시 들어가, 위치와 물건이 남았는지 본다.
5. 서로 다른 곳(예: 집의 인터넷과 휴대전화의 통신망)에서 접속해, `server` [로그](#로그)의 `/auth/session`이나 `/game` 요청에 적힌 `remoteAddress`가 실제 접속한 쪽의 주소인지 본다. `/health`의 `127.0.0.1`은 컨테이너의 상태 확인이다. 모두 Docker 쪽 주소 하나로 보이면 모두가 요청 한도 하나를 나눠 쓴다.

`mongo`만 멈추거나 다시 띄울 일이 있으면 항상 `stop server`로 게임 서버를 먼저 멈춘다. 게임 서버는 DB가 돌아올 때까지 저장을 들고 기다렸다가 쓰지만, 그 사이 꺼지거나 죽으면 쓰지 못한 저장을 잃는다.

`mongo`가 이미 내려가 있으면 게임 서버를 먼저 끄지 말고 `docker compose -f compose.prod.yml up -d --wait mongo`로 `mongo`부터 살린다. 게임 서버를 먼저 끄면 30초 뒤 남은 저장이 버려진다. 무엇을 버렸는지는 `server` [로그](#로그)에 남는다.

게임 서버를 끌 때 `mongo`가 연결은 받고 답하지 않아도 서버는 60초 안에 스스로 끝난다. 이때 버려지는 저장은 다음과 같고, 역시 로그에 남는다.

- **답을 받지 못한 저장**: 남은 저장을 쓰기 시작하고 30초가 지난 뒤에는 쓰기 하나를 10초까지만 기다린다. 넘으면 그 저장과 남은 저장을 버린다. 답을 받지 못한 저장은 실제로 저장됐는지 알 수 없다.
- **끝나지 않은 은행 작업**: 은행 작업을 5초까지만 기다린다. 그래도 끝나지 않으면 그 캐릭터와 은행 계좌의 저장하지 않은 변경을 쓰지 않는다. 결과를 모르는 채 쓰면 은행과 캐릭터의 금화가 어긋날 수 있기 때문이다. 다른 캐릭터와 물건의 저장은 그대로 쓰므로, 은행 작업이 멈춘 동안 그 캐릭터가 금화나 물건을 주고받거나 사고팔았다면 한쪽만 저장될 수 있다. 로그에 나온 캐릭터는 금화와 물건을 확인한다.

DB가 느려도 쓰기가 저마다 10초 안에 끝나면 버리지 않고 계속 쓴다. 그래서 저장이 많이 남았으면 60초를 넘겨 강제로 꺼질 수 있다. 그때는 무엇을 잃었는지 기록이 남지 않는다.

## 갱신

갱신하면 게임 서버가 다시 떠서 접속이 모두 끊긴다. 서버는 남은 저장을 마친 뒤 끝난다. 클라이언트는 스스로 다시 붙지 않는다. 화면의 버전도 바뀌므로 접속해 있던 사람은 갱신이 끝난 뒤 새로 고쳐야 한다.

1. [백업](#백업)한다.
2. 새 릴리스의 태그로 옮긴다.
3. 기반 이미지를 새로 받아 빌드한다. 이때까지는 게임이 돈다.
4. 게임 서버를 멈춘다. 새 이미지를 받은 `mongo`가 먼저 다시 만들어지므로, 게임 서버가 떠 있으면 그동안 로그인과 은행 같은 명령이 실패하고, 그 사이 게임 서버가 꺼지면 저장을 잃는다.
5. 남길 로그가 있으면 [파일로 받는다](#로그). 다시 띄우면 사라진다.
6. 다시 띄운다.

```bash
git fetch --tags
git checkout v<버전>
docker compose -f compose.prod.yml pull mongo
docker compose -f compose.prod.yml build --pull
docker compose -f compose.prod.yml stop server
# 남길 로그가 있으면 여기서 파일로 받는다.
docker compose -f compose.prod.yml up -d
```

`up -d --build`만으로는 이미 받은 기반 이미지를 계속 쓴다. MongoDB, Caddy, Node.js의 보안 수정을 받으려면 새 릴리스가 없어도 가끔 `pull mongo`부터 네 줄을 돌린다.

갱신할 때마다 옛 이미지와 빌드 캐시가 쌓인다. 새 버전이 잘 도는 것을 본 뒤 `docker image prune`과 `docker builder prune`으로 지운다. 이 서버의 다른 프로젝트 것도 함께 지워진다. 볼륨을 지우는 명령(`docker volume prune`, `--volumes`)은 쓰지 않는다.

### 되돌리기

DB는 앞 버전으로 함께 되돌아가지 않는다. 새 버전이 저장하는 내용의 꼴이 바뀌지 않았으면 앞 릴리스의 태그로 옮겨 다시 빌드하고 띄운다. 갱신할 때와 같은 까닭으로 게임 서버를 먼저 멈춘다.

```bash
git checkout v<앞 버전>
docker compose -f compose.prod.yml build
docker compose -f compose.prod.yml stop server
docker compose -f compose.prod.yml up -d
```

꼴이 바뀌어 앞 버전이 읽지 못하면 갱신하기 전의 백업도 되돌린다. 앞 버전이 새 내용 위에서 먼저 뜨지 않게 아래 순서를 지킨다. 백업한 뒤의 플레이 기록은 사라진다.

1. [복구](#복구)의 `stop server`와 `mongorestore`까지 돌린다. 게임 서버는 멈춘 채로 둔다.
2. 앞 릴리스의 태그로 옮긴다.
3. `docker compose -f compose.prod.yml build`와 `up -d`를 차례로 돌린다.

## 백업

서버를 끄지 않고 돌린다. 백업을 시작한 뒤의 변경도 담아 한 시점의 내용이 된다. 아직 DB에 쓰지 않고 서버의 메모리에만 있는 최근 변경은 담기지 않는다.

```bash
(umask 077; docker compose -f compose.prod.yml exec -T mongo mongodump --archive --gzip --oplog > "/<저장소 밖의 폴더>/muhan-$(date +%Y%m%d-%H%M%S).archive.gz")
```

- 계정 정보가 들어 있으므로 저장소 밖에, 다른 사람이 읽지 못하게 둔다.
- 괄호를 빼지 않는다. `umask 077`이 셸에 남으면 그 뒤에 받은 소스를 이미지 안의 서버가 읽지 못해 뜨지 않는다.
- 종료 코드가 0인지 확인한다. 실패해도 쓰다 만 파일이 남는다.
- 하루에 한 번 이상 돌리고 다른 서버나 저장소에 옮겨 두기를 권한다. 이 구성은 백업을 자동으로 하지 않는다.

## 복구

게임 서버를 먼저 멈춘다. 켜 둔 채 복구하면 서버의 메모리에 있는 상태가 되돌린 내용을 덮는다.

```bash
docker compose -f compose.prod.yml stop server
docker compose -f compose.prod.yml exec -T mongo mongorestore --archive --gzip --oplogReplay --drop < <백업 파일>
docker compose -f compose.prod.yml up -d
```

`--drop`은 백업에 있는 컬렉션을 지우고 백업의 내용으로 다시 만든다. 백업한 뒤의 기록은 사라지므로, 지금의 내용이 필요하면 먼저 한 번 더 백업한다. 백업에 없는 컬렉션은 그대로 남는다.

`mongorestore`의 마지막 줄에 `0 document(s) failed to restore`가 나왔는지 확인한다.

### 새 서버에서 복구

서버를 새로 마련했으면 [준비물](#준비물)과 [값 채우기](#값-채우기)를 마친 뒤, 게임을 열기 전에 DB만 띄워 복구한다.

```bash
docker compose -f compose.prod.yml up -d --wait mongo
docker compose -f compose.prod.yml exec -T mongo mongorestore --archive --gzip --oplogReplay --drop < <백업 파일>
docker compose -f compose.prod.yml up -d --build
```

## 로그

```bash
docker compose -f compose.prod.yml logs -f server
```

`server` 자리에 `web`이나 `mongo`를 쓸 수 있다. 서비스마다 10MB 파일 다섯 개까지만 남고 오래된 것부터 지워진다.

`server`의 요청 로그에는 접속한 쪽의 IP가 `remoteAddress`로 남는다. 한도를 넘어 막힌 요청도 상태 429로 남는다. `LOG_LEVEL`이 `warn`이나 그 위면 요청 로그가 남지 않는다.

갱신이나 `down`으로 컨테이너를 새로 만들면 앞 컨테이너의 로그는 사라진다. 남길 로그가 있으면 그 전에 파일로 받는다. `stop server`로 멈춘 뒤에 받으면 끌 때의 기록까지 담긴다. 접속한 사람의 정보가 들어 있을 수 있으므로 백업처럼 저장소 밖에, 다른 사람이 읽지 못하게 둔다.

관리 명령(`*방송`, `*누구`, `*제한`)을 친 기록도 `server` 로그에만 있다. 누가 누구를 제한했는지 나중에 볼 것이면 함께 받아 둔다. `LOG_LEVEL`이 `warn`이면 권한이 없는 시도만 남고, 그보다 높으면 아무것도 남지 않는다.

```bash
(umask 077; docker compose -f compose.prod.yml logs --no-color --timestamps server > "/<저장소 밖의 폴더>/server-$(date +%Y%m%d-%H%M%S).log")
```

### 서버 상태

`server`는 약 1분마다 자기 상태를 한 줄로 남긴다. 줄에는 수와 시간만 있다. 앞 명령은 모두, 뒤 명령은 월드 틱(게임을 1초마다 한 번 돌리는 일)이 1초 이상 늦거나 걸린 1분만 고른다.

```bash
docker compose -f compose.prod.yml logs --no-log-prefix server | grep '"event":"server.health"'
docker compose -f compose.prod.yml logs --no-log-prefix server | grep '"event":"server.health"' | grep '"level":40'
```

| 볼 것 | 뜻 |
|---|---|
| 새 줄이 2분 넘게 생기지 않는다 | 월드가 멈췄거나 서버가 막혔다. 뜬 뒤 첫 줄은 1분쯤 지나 나온다. `월드 틱 재기 콜백 실행 실패`가 대신 남으면 게임은 돌고 기록만 실패한 것이다 |
| `tickDurationMaxMs`가 1000 이상 | 틱 안의 일이 오래 걸렸다 |
| `tickLagMaxMs`만 1000 이상 | 틱 밖에서 막혔다. 바로 앞 줄의 `tickDurationMaxMs`가 2000 이상이면 그 틱의 영향일 수 있다 |
| `savesWaiting`이 몇 분째 0이 아니다 | 저장이 밀린다. DB에 닿는지 본다. 지금 쓰는 하나는 세지 않으므로 0과 1을 오가도 밀리는 것일 수 있고, 0이라고 DB가 멀쩡하다는 뜻은 아니다 |
| `creatureLedgers`가 사람 수와 상관없이 며칠째 늘기만 한다 | 지우지 않는 원장이 쌓일 수 있다 |
| `rssMb`, `heapUsedMb`가 며칠째 늘기만 한다 | 메모리가 샐 수 있다 |

`connections`는 열린 게임 소켓의 수, `characters`는 월드에 있는 캐릭터의 수다. 캐릭터를 고르는 사람은 `connections`에만, 끊겨서 다시 붙기를 기다리는 사람은 `characters`에만 들어 둘이 다를 수 있다. `uptimeSec`은 서버가 뜬 뒤의 초다.

`LOG_LEVEL`이 `warn`이면 뒤 명령이 고르는 줄만 남고, 그보다 높으면 남지 않는다.

## 운영 명령

이미지에는 `tsx`가 없으므로 빌드한 파일을 바로 돌린다. DB 연결 값은 컨테이너에 이미 있다.

```bash
docker compose -f compose.prod.yml exec server node packages/server/dist/ops/familyMain.js list
```

| 개발 명령 | 파일 | 하는 일 |
|---|---|---|
| `ops:vote` | `voteAgendaMain.js` | 투표 안건을 올리고 센다([`vote-ballot.md`](specs/vote-ballot.md)) |
| `ops:family` | `familyMain.js` | 패거리를 만들고 두목을 정한다([`family-guild.md`](specs/family-guild.md)) |
| `ops:house` | `houseMain.js` | 집 번호를 준다([`private-house.md`](specs/private-house.md)) |
| `ops:account` | `accountMain.js` | 계정의 역할을 보고 바꾼다. 게임 안의 관리 명령을 쓸 사람을 여기서 정한다([`admin-commands.md`](specs/admin-commands.md#운영-명령-opsaccount)) |
| `ops:names` | `nameCheckMain.js` | 겹치는 캐릭터 이름을 찾는다 |

인자 없이 돌리면 사용법이 나온다. 사용법이나 미리 보기만 찍고 끝나면 종료 코드가 1이며 실패가 아니다.

투표 안건 파일은 컨테이너에 넣은 뒤 그 경로를 준다. 권한이 그대로 옮겨지므로 `node` 사용자가 읽을 수 있게 먼저 바꾼다.

```bash
chmod 644 <안건 파일>
docker compose -f compose.prod.yml cp <안건 파일> server:/tmp/agenda.txt
docker compose -f compose.prod.yml exec server node packages/server/dist/ops/voteAgendaMain.js set /tmp/agenda.txt
```

여기까지는 미리 보기다. 내용이 맞으면 끝에 `--yes`를 붙여 다시 돌린다. `--yes`는 안건을 바꾸면서 **이전 투표를 모두 지운다.**

## 구성의 검사

`compose.prod.yml`, `Dockerfile`, `deploy/`를 고치면 개발하는 컴퓨터에서 돌린다. Docker와 Node.js 24가 필요하다. CI에서도 `deploy-smoke` job으로 돈다.

```bash
pnpm install
bash deploy/smoke.sh
```

가짜 값과 빈 포트로 스택을 따로 띄워 확인하고 자기가 만든 것만 지운다. 실제 도메인의 인증서 발급과 구글 로그인은 확인하지 못하므로 첫 배포 때 사람이 본다.

## 아직 없는 것

- 브라우저가 HTTPS로만 붙게 하는 머리글(HSTS). 첫 배포에서 HTTPS가 잘 되는 것을 본 뒤에 켠다. 켜면 브라우저가 정한 기간 동안 기억하므로 바로 되돌릴 수 없다.
- 정적 파일까지 포함한 바깥 요청의 접근 로그
- 메트릭을 모아 보는 화면과 경보
- 무중단 배포
- 배포 뒤 옛 스크립트를 찾는 열린 화면의 처리. 갱신한 뒤 새로 고치지 않은 화면은 오류가 날 수 있다.
