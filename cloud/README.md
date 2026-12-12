# 웨어캐스트 클라우드 배포

**기말 프로젝트 실행은 [첫 화면의 실행 안내](../README.md)를 따라 주세요.** 로컬 실행에는 이 폴더의 설정과 배포 과정이 필요하지 않습니다.

이 폴더는 계정과 피팅 서버를 클라우드로 이전하기 위한 코드와 테스트입니다. 배포 설정에 있는 주소는 개발 당시 사용한 주소입니다. 별도로 배포하는 경우에는 본인이 관리하는 주소와 계정 설정을 사용하세요.

통합 구성에서는 Python 서버가 가입, 로그인, 옷 등록, 추천과 피팅 요청을 처리한다. 계정과 세션은 Cloudflare D1에 저장한다. 옷장과 룩북은 기존처럼 로그인한 기기의 브라우저 저장소를 사용한다.

## 무료 검증

프로젝트 루트에서 다음 명령을 실행한다.

```sh
python -B tests/cloud_accounts.py
python -B tests/public_server.py
node --no-warnings --loader ./tests/cloud_worker.mjs tests/cloud_worker.mjs
npx wrangler@4.172.1 deploy --config wrangler.jsonc --dry-run --containers-rollout=none
```

첫 테스트는 별도의 임시 계정으로 가입하고, Python 서버를 재시작한 뒤 세션과 재로그인을 확인한다. 이어서 상품컷을 피팅에 전달한다. 테스트의 AI 호출은 고정 응답을 사용한다. Docker 엔진이 준비된 컴퓨터에서는 마지막 명령에서 `--containers-rollout=none`을 빼면 이미지 빌드도 검사할 수 있다.

## 운영 전환

1. Workers Paid 플랜과 이미지 편집이 가능한 프로젝트용 OpenAI API 키를 준비한다. 키는 Cloudflare Worker 비밀값 `OPENAI_API_KEY`에 등록한다. 소셜 로그인을 이미 운영하고 있다면 해당 공급자의 `WEARCAST_*_CLIENT_ID`와 `WEARCAST_*_CLIENT_SECRET`도 비밀값으로 설정한다.
2. Cloudflare 계정에 빈 D1 데이터베이스 `wearcast-accounts`를 만들고 반환된 `database_id`를 루트 설정의 `ACCOUNTS` 바인딩에 지정한다.
3. 기존 가입자가 있다면 전환 시간 동안 기존 서버의 계정 쓰기를 중지한다. 다음 명령은 개인 폴더에 새 SQL 파일을 만들며 가입자 ID, 비밀번호 검증값과 유효한 세션을 보존한다. 출력 파일은 비공개로 취급한다.

```powershell
$exportFile = Join-Path $env:TEMP ('wearcast-accounts-' + [guid]::NewGuid() + '.sql')
python -B cloud/export_accounts.py "$env:LOCALAPPDATA/Wearcast/accounts.sqlite3" "$exportFile"
npx wrangler@4.172.1 d1 execute wearcast-accounts --config wrangler.jsonc --remote --file "$exportFile"
```

4. 원본과 D1의 가입자 수, 기존 테스트 계정의 ID를 확인한 뒤 Docker가 실행되는 배포 환경에서 `npx wrangler@4.172.1 deploy --config wrangler.jsonc`를 실행한다. 계정 이전 파일은 확인이 끝나면 삭제한다.
5. 기존 터널 없이 친구용 공개 주소에서 가입, 기존 계정 로그인, 새 옷 등록, 실제 AI 피팅을 확인한다. 이후 이 주소는 클라우드에서 운영하며 노트북의 공유 실행 파일을 켤 필요가 없다.

[Cloudflare Containers 요금](https://developers.cloudflare.com/containers/platform/pricing/) · [ChatGPT와 API 결제](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform)
