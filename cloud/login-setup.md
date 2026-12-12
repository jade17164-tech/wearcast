# 웨어캐스트 소셜 로그인 연결

공유 링크를 열면 누구나 이메일 주소와 비밀번호로 가입할 수 있다. 가입하거나 로그인하면 개인 옷장과 AI 피팅을 이용할 수 있다.

각 서비스의 개발자 콘솔에 `Wearcast` 앱을 등록한다. 서비스 URL은 `https://wearcast.jade17164.workers.dev`이다. 아래 콜백 주소는 인증을 마친 사용자가 웨어캐스트로 돌아오는 주소다.

| 서비스 | 앱 설정 | 등록할 전체 콜백 주소 |
| --- | --- | --- |
| Google | Google Auth Platform에서 동의 화면을 설정하고 클라이언트 유형으로 ‘웹 애플리케이션’을 선택한다. ‘승인된 리디렉션 URI’에 주소를 입력한다. | `https://wearcast.jade17164.workers.dev/auth/callback/google` |
| 카카오 | 카카오 로그인 사용 설정을 켜고 ‘앱 → 플랫폼 키 → REST API 키’에서 카카오 로그인 리다이렉트 URI를 등록한다. 새 REST API 키에는 기본 활성화된 클라이언트 시크릿도 함께 사용한다. | `https://wearcast.jade17164.workers.dev/auth/callback/kakao` |
| 네이버 | 애플리케이션 등록에서 ‘네이버 로그인’과 ‘PC 웹’을 선택한다. 서비스 URL과 Callback URL을 입력한다. ‘개발 중’인 앱은 친구 계정을 멤버로 추가해 테스트하고, 일반 공개를 위해 사전 검수를 신청한다. | `https://wearcast.jade17164.workers.dev/auth/callback/naver` |

친구용 공개 주소가 같으면 노트북 뒤쪽의 터널 주소가 바뀌어도 위 콜백 주소를 계속 사용한다.

Windows에서는 개발자 콘솔에서 받은 값을 피팅 서버를 실행하는 노트북의 개인 폴더 `%LOCALAPPDATA%\Wearcast\oauth.json`에 저장한다. 아래 빈 문자열에 본인 앱의 값을 입력한다. 카카오의 `client_id`에는 REST API 키를 입력한다. 셋 중 하나만 먼저 연결할 수 있다. 저장한 다음 공개 로그인 화면을 새로고침하고 해당 버튼으로 로그인해 옷장이 열리는지 확인한다.

```json
{
  "google": {"client_id": "", "client_secret": ""},
  "kakao": {"client_id": "", "client_secret": ""},
  "naver": {"client_id": "", "client_secret": ""}
}
```

환경 변수 `WEARCAST_GOOGLE_CLIENT_ID`, `WEARCAST_GOOGLE_CLIENT_SECRET` 등으로도 설정할 수 있다. 카카오와 네이버는 각각 `KAKAO`, `NAVER`를 사용한다. 계정과 세션은 기본적으로 `%LOCALAPPDATA%\Wearcast\accounts.sqlite3`에 저장한다. 옷장과 룩북은 해당 브라우저에서 계정별로 저장한다. 이메일과 서로 다른 소셜 계정은 각각 독립된 계정이다.

개발자 설정과 안내는 [Google](https://developers.google.com/identity/protocols/oauth2/web-server), [카카오](https://developers.kakao.com/docs/latest/ko/kakaologin/rest-api), [네이버](https://developers.naver.com/docs/login/api/api.md)에서 확인할 수 있다.
