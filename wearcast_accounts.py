"""Email and social sign-in for Wearcast."""
import base64
from collections import deque
from contextlib import closing, contextmanager
import hashlib
import hmac
from http.cookies import SimpleCookie, CookieError
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import threading
import time
from urllib.error import URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import Request, urlopen

DURATION = 7 * 24 * 3600
PAGE = Path(__file__).with_name("wearcast-auth.html")
PROVIDERS = {
    "google": ("https://accounts.google.com/o/oauth2/v2/auth", "https://oauth2.googleapis.com/token",
               "https://openidconnect.googleapis.com/v1/userinfo", "openid"),
    "kakao": ("https://kauth.kakao.com/oauth/authorize", "https://kauth.kakao.com/oauth/token",
              "https://kapi.kakao.com/v2/user/me", ""),
    "naver": ("https://nid.naver.com/oauth2.0/authorize", "https://nid.naver.com/oauth2.0/token",
              "https://openapi.naver.com/v1/nid/me", ""),
}


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def provider_keys(name):
    prefix = "WEARCAST_" + name.upper()
    local_file = Path(os.environ.get("LOCALAPPDATA") or Path.home()/".local"/"share") / "Wearcast"/"oauth.json"
    try:
        entry = json.loads(local_file.read_text(encoding="utf-8-sig"))[name]
        if not isinstance(entry, dict):
            entry = {}
    except (OSError, ValueError, KeyError, TypeError):
        entry = {}
    return (os.environ.get(prefix + "_CLIENT_ID") or entry.get("client_id", ""),
            os.environ.get(prefix + "_CLIENT_SECRET") or entry.get("client_secret", ""))


def enabled(name):
    client, secret = provider_keys(name)
    return bool(client and (secret or name == "kakao"))


def password_hash(value, salt):
    return hashlib.scrypt(value.encode(), salt=salt, n=2**15, r=8, p=3, maxmem=64*1024*1024)


def fetch_json(request):
    with urlopen(request, timeout=12) as response:
        return json.load(response)


class Accounts:
    def __init__(self, filename=None, invite=None, *, cloud=False):
        self.cloud = cloud
        root = Path(os.environ.get("LOCALAPPDATA") or Path.home()/".local"/"share") / "Wearcast"
        if not cloud:
            self.path = Path(filename or os.environ.get("WEARCAST_ACCOUNTS_DB") or root/"accounts.sqlite3")
            self.path.parent.mkdir(parents=True, exist_ok=True)
        self.invite = invite
        self.lock = threading.Lock()
        self.attempts = {}
        self.hash_slots = threading.BoundedSemaphore(4)
        self.run(("""
                CREATE TABLE IF NOT EXISTS users (
                    id TEXT PRIMARY KEY, provider TEXT NOT NULL, subject TEXT NOT NULL,
                    salt BLOB, verifier BLOB, UNIQUE(provider, subject))""", ()), ("""
                CREATE TABLE IF NOT EXISTS sessions (
                    token TEXT PRIMARY KEY, user_id TEXT NOT NULL, expiry INTEGER NOT NULL)""", ()), ("""
                CREATE TABLE IF NOT EXISTS oauth (
                    state TEXT PRIMARY KEY, browser TEXT NOT NULL, provider TEXT NOT NULL,
                    callback TEXT NOT NULL, verifier TEXT NOT NULL, invited INTEGER NOT NULL, expiry INTEGER NOT NULL)""", ()))

    def run(self, *statements):
        """Run all statements atomically. Both stores accept the original SQLite schema."""
        if self.cloud:
            batch = [[sql, [list(v) if isinstance(v, bytes) else v for v in args]]
                     for sql, args in statements]
            request = Request("http://wearcast-db.internal/batch",
                              data=json.dumps(batch).encode(),
                              headers={"Content-Type": "application/json"})
            return fetch_json(request)
        with self.db() as db:
            db.row_factory = sqlite3.Row
            return [[dict(row) for row in db.execute(sql, args)] for sql, args in statements]

    @contextmanager
    def db(self):
        with closing(sqlite3.connect(self.path, timeout=8)) as conn, conn:
            yield conn

    def admitted(self, key):
        now = time.monotonic()
        with self.lock:
            for old in list(self.attempts):
                if self.attempts[old][-1] <= now - 300:
                    del self.attempts[old]
            hits = self.attempts.setdefault(key, deque())
            while hits and hits[0] <= now - 300:
                hits.popleft()
            if len(hits) >= 16:
                return False
            hits.append(now)
            return True

    def session_user(self, token):
        if not token:
            return None
        rows, = self.run(("SELECT user_id FROM sessions WHERE token=? AND expiry>?",
                          (digest(token), time.time())))
        return rows[0]["user_id"] if rows else None

    def new_session(self, user, previous):
        token = secrets.token_urlsafe(32)
        now = int(time.time())
        self.run(("DELETE FROM sessions WHERE token=? OR expiry<=?", (digest(previous), now)),
                 ("INSERT INTO sessions VALUES(?,?,?)", (digest(token), user, now+DURATION)))
        return token

    def invited(self, value):
        return not self.invite or (isinstance(value, str) and hmac.compare_digest(value.encode(), self.invite.encode()))

    def email_user(self, email, password, signup):
        if signup:
            user, salt = secrets.token_hex(16), secrets.token_bytes(16)
            rows, = self.run(("INSERT INTO users VALUES(?,?,?,?,?) ON CONFLICT(provider,subject) DO NOTHING RETURNING id",
                              (user, "email", email, salt, password_hash(password, salt))))
            return user if rows else None
        rows, = self.run(("SELECT id,salt,verifier FROM users WHERE provider='email' AND subject=?", (email,)))
        actual = password_hash(password, bytes(rows[0]["salt"]) if rows else b"wearcast-dummy00")
        return rows[0]["id"] if rows and hmac.compare_digest(actual, bytes(rows[0]["verifier"])) else None

    def start_social(self, name, origin, invited):
        state, browser, verifier = (secrets.token_urlsafe(40) for _ in range(3))
        callback = origin + "/auth/callback/" + name
        self.run(("DELETE FROM oauth WHERE expiry<=?", (time.time(),)),
                 ("INSERT INTO oauth VALUES(?,?,?,?,?,?,?)",
                  (digest(state), digest(browser), name, callback, verifier, int(invited), int(time.time())+600)))
        endpoint, _, _, scope = PROVIDERS[name]
        fields = dict(client_id=provider_keys(name)[0], redirect_uri=callback, response_type="code", state=state)
        if scope:
            fields["scope"] = scope
        if name == "google":
            fields.update(code_challenge_method="S256", code_challenge=base64.urlsafe_b64encode(
                hashlib.sha256(verifier.encode()).digest()).decode().rstrip("="))
        return endpoint + "?" + urlencode(fields), browser

    def finish_social(self, name, origin, state, browser, code):
        callback = origin + "/auth/callback/" + name
        rows, = self.run(("DELETE FROM oauth WHERE state=? AND browser=? AND provider=? AND callback=? AND expiry>? RETURNING verifier,invited",
                          (digest(state), digest(browser), name, callback, time.time())))
        if not rows or not code:
            raise ValueError()
        row = rows[0]
        _, token_url, profile_url, _ = PROVIDERS[name]
        client, secret = provider_keys(name)
        fields = dict(grant_type="authorization_code", code=code, client_id=client, redirect_uri=callback)
        if secret:
            fields["client_secret"] = secret
        if name == "naver":
            fields["state"] = state
        if name == "google":
            fields["code_verifier"] = row["verifier"]
        token = fetch_json(Request(token_url, data=urlencode(fields).encode(), headers={"Accept":"application/json"}))["access_token"]
        profile = fetch_json(Request(profile_url, headers={"Authorization":"Bearer " + token}))
        subject = (profile.get("response") or {}).get("id") if name == "naver" else profile.get("sub" if name == "google" else "id")
        if not isinstance(subject, (int, str)) or not str(subject):
            raise ValueError()
        statements = []
        if row["invited"]:
            statements.append(("INSERT OR IGNORE INTO users(id,provider,subject) VALUES(?,?,?)",
                               (secrets.token_hex(16), name, str(subject))))
        statements.append(("SELECT id FROM users WHERE provider=? AND subject=?", (name, str(subject))))
        users = self.run(*statements)[-1]
        if not users:
            raise PermissionError()
        return users[0]["id"]


class AccountRoutes:
    def session_cookie(self, name="wc_session"):
        try:
            jar = SimpleCookie(self.headers.get("Cookie", ""))
            return jar[name].value if name in jar else ""
        except CookieError:
            return ""

    def cookie_header(self, name, token, seconds):
        secure = "; Secure" if self.account_origin().startswith("https://") else ""
        return ("Set-Cookie", f"{name}={token}; Path=/; Max-Age={seconds}; HttpOnly; SameSite=Lax{secure}")

    def auth_reply(self, status, data=None, headers=(), html=False):
        body = data if html else json.dumps(data or {}, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8" if html else "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        for key, value in headers:
            self.send_header(key, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def account_origin(self):
        return getattr(self.server, "public_origin", "") or "http://" + self.headers["Host"]

    def account_user(self):
        return self.server.accounts.session_user(self.session_cookie())

    def session_headers(self, user):
        token = self.server.accounts.new_session(user, self.session_cookie())
        return self.cookie_header("wc_session", token, DURATION)

    def auth_get(self):
        store = self.server.accounts
        url = urlsplit(self.path)
        if url.path in ("/auth", "/auth/"):
            if self.account_user():
                self.auth_reply(303, headers=[("Location", "/")])
            else:
                self.auth_reply(200, PAGE.read_bytes(), html=True)
        elif url.path == "/api/auth/options":
            self.auth_reply(200, {"providers":[p for p in PROVIDERS if enabled(p)], "invite":bool(store.invite)})
        elif url.path.startswith("/auth/callback/"):
            name = url.path.rsplit("/",1)[-1]
            query = parse_qs(url.query)
            headers = [self.cookie_header("wc_oauth", "", 0)]
            target = "/auth?error=social"
            if name in PROVIDERS and enabled(name):
                try:
                    user = store.finish_social(name, self.account_origin(), query.get("state",[""])[0],
                                               self.session_cookie("wc_oauth"), query.get("code",[""])[0])
                    headers.append(self.session_headers(user))
                    target = "/"
                except PermissionError:
                    target = "/auth?type=signup&error=invite"
                except (OSError, URLError, ValueError, KeyError, TypeError):
                    pass
            self.auth_reply(303, headers=[*headers, ("Location",target)])
        else:
            return False
        return True

    def auth_post(self):
        store = self.server.accounts
        if self.headers.get("Origin") != self.account_origin():
            return self.auth_reply(403)
        if self.headers.get_content_type() != "application/json":
            return self.auth_reply(415)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 4096:
                raise ValueError()
            self.connection.settimeout(10)
            data = json.loads(self.rfile.read(size))
            if not isinstance(data, dict):
                raise ValueError()
        except (ValueError, OSError):
            return self.auth_reply(400)
        if self.path == "/api/auth/logout":
            store.run(("DELETE FROM sessions WHERE token=?", (digest(self.session_cookie()),)))
            return self.auth_reply(200, headers=[self.cookie_header("wc_session", "", 0)])
        origin = self.account_origin()
        visitor = self.headers.get("Cf-Connecting-Ip") if (store.cloud or origin.endswith(".trycloudflare.com")) else self.client_address[0]
        if not store.admitted(visitor or self.client_address[0]):
            return self.auth_reply(429, {"error":"요청이 많아요. 5분 뒤 다시 시도해 주세요."})
        signup = data.get("signup") is True
        invited = store.invited(data.get("invite", ""))
        if (self.path == "/api/auth/signup" or signup) and not invited:
            return self.auth_reply(403, {"error":"친구에게 받은 초대 코드를 확인해 주세요."})
        if self.path == "/api/auth/social":
            name = data.get("provider")
            if not isinstance(name,str) or name not in PROVIDERS or not enabled(name):
                return self.auth_reply(503, {"error":"아직 연결되지 않은 로그인 방식이에요."})
            redirect, browser = store.start_social(name, origin, invited)
            return self.auth_reply(200, {"url":redirect}, [self.cookie_header("wc_oauth",browser,600)])
        if self.path not in ("/api/auth/signup","/api/auth/login"):
            return self.auth_reply(404)
        signup = self.path.endswith("/signup")
        email, password = data.get("email"), data.get("password")
        if not isinstance(email,str) or not isinstance(password,str):
            return self.auth_reply(400)
        email = email.strip().lower()
        if len(email)>254 or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+",email):
            return self.auth_reply(400, {"error":"이메일 주소를 확인해 주세요."})
        if not 1 <= len(password) <= 128 or (signup and len(password)<10):
            return self.auth_reply(400, {"error":"비밀번호는 10~128자로 입력해 주세요."})
        if not store.hash_slots.acquire(blocking=False):
            return self.auth_reply(429, {"error":"잠시 뒤 다시 시도해 주세요."})
        try:
            user = store.email_user(email, password, signup)
        finally:
            store.hash_slots.release()
        if not user:
            message = "이 이메일로 가입할 수 없어요. 기존 계정으로 로그인해 보세요." if signup else "이메일이나 비밀번호를 확인해 주세요."
            return self.auth_reply(409 if signup else 401, {"error":message})
        return self.auth_reply(200, headers=[self.session_headers(user)])
