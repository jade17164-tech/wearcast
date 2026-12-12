"""Exercise the production Python entrypoint twice using disposable account data."""
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import runpy
import socket
import subprocess
import sys
import tempfile
import time
from urllib.request import Request
import urllib.request

import public_server as fixtures

ROOT = Path(__file__).resolve().parents[1]
SITE = "https://wearcast.jade17164.workers.dev"


def serve():
    original = urllib.request.urlopen

    def test_service(request, timeout):
        if request.full_url == "http://wearcast-db.internal/batch":
            request = Request(os.environ["WEARCAST_TEST_D1"] + "/batch", data=request.data,
                              headers={"Content-Type": "application/json"})
            return original(request, timeout=timeout)
        return fixtures.fixture(request, timeout)

    import wearcast_accounts
    wearcast_accounts.urlopen = fixtures.app.urlopen = urllib.request.urlopen = test_service
    runpy.run_path(str(ROOT / "cloud/server.py"), run_name="__main__")


def verify():
    with tempfile.TemporaryDirectory() as folder:
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        env = dict(os.environ, WEARCAST_PUBLIC_ORIGIN=SITE, WEARCAST_PORT=str(port),
                   WEARCAST_ACCOUNTS_DB=str(Path(folder) / "accounts.sqlite3"),
                   WEARCAST_ACCOUNTS_STORE="d1" if os.environ.get("WEARCAST_TEST_D1") else "sqlite",
                   OPENAI_API_KEY="unit-test-only")
        cookie, user = "", "guest"

        def request(path, data=None):
            nonlocal cookie
            conn = HTTPConnection("127.0.0.1", port, timeout=12)
            try:
                conn.request("GET" if data is None else "POST", path,
                             None if data is None else json.dumps(data),
                             {"Host":"container", "Origin":SITE, "Cookie":cookie,
                              "Content-Type":"application/json", "X-Wearcast-Request":"try-on",
                              "X-Wearcast-Account":user})
                response = conn.getresponse()
                token = response.getheader("Set-Cookie")
                if token:
                    assert "Secure" in token and "HttpOnly" in token
                    cookie = token.split(";", 1)[0]
                body = response.read()
                if "application/json" in response.getheader("Content-Type", ""):
                    body = json.loads(body)
                return response.status, body
            finally:
                conn.close()

        credentials = {"email":"cloud-test@example.invalid", "password":"wearcast-fixture-only"}
        for first_start in (True, False):
            proc = subprocess.Popen([sys.executable, "-B", __file__, "serve"], cwd=ROOT, env=env,
                                    stdout=subprocess.DEVNULL)
            try:
                for _ in range(80):
                    assert proc.poll() is None, "server exited during startup"
                    try:
                        if request("/health")[0] == 200:
                            break
                    except OSError:
                        pass
                    time.sleep(.1)
                else:
                    raise AssertionError("server did not become healthy")
                if first_start:
                    assert b'emailForm' in request("/auth?type=signup")[1]
                    assert request("/api/try-on", {})[0] == 401
                    assert request("/api/auth/signup", credentials)[0] == 200
                    user = request("/api/auth/me")[1]["id"]
                    assert user and len(user) == 32
                    assert request("/api/auth/signup", credentials)[0] == 409
                else:
                    assert request("/api/auth/me") == (200, {"id":user})
                    assert request("/api/auth/logout", {})[0] == 200
                    assert request("/api/auth/me")[1]["id"] is None
                    assert request("/api/auth/login", credentials)[0] == 200
                    assert request("/api/auth/me")[1]["id"] == user
                    assert request("/api/try-on/status")[1]["provider"] == "api"
                    status, product = request("/api/wardrobe/product-photo", {
                        "image":fixtures.pic, "name":"흰 티셔츠", "category":"상의", "role":"정면"})
                    assert status == 200, (status, product)
                    status, result = request("/api/try-on", {"provider":"api", "model":fixtures.pic,
                        "pieces":[{"name":"흰 티셔츠", "category":"상의", "image":product["image"]}]})
                    assert status == 200 and result["image"].endswith(fixtures.pic.split(",")[1])
            finally:
                proc.terminate()
                proc.wait(timeout=10)
        print("PASS signup, server restart, session, logout/login, product photo to fitting (AI fixture)")


if __name__ == "__main__":
    if sys.argv[1:] == ["serve"]:
        serve()
    else:
        verify()
