"""Entrypoint for the cloud container. The desktop launcher runs independently."""
import os
from http.server import ThreadingHTTPServer
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from wearcast_fitting import Accounts, FittingHandler


class CloudHandler(FittingHandler):
    def do_GET(self):
        if self.path == "/health" and self.local_host():
            return self.reply(200, {"service":"wearcast"})
        return super().do_GET()


def main():
    site = "https://wearcast.jade17164.workers.dev"
    if os.environ.get("WEARCAST_PUBLIC_ORIGIN", site) != site:
        raise SystemExit("웨어캐스트 공개 주소 설정을 확인해 주세요.")
    store = os.environ.get("WEARCAST_ACCOUNTS_STORE", "d1")
    if store not in ("sqlite", "d1") or (store == "sqlite" and not os.environ.get("WEARCAST_ACCOUNTS_DB")):
        raise SystemExit("공개 서버의 계정 저장소를 설정해 주세요.")
    accounts = Accounts(cloud=store == "d1")
    with ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("WEARCAST_PORT", "8080"))), CloudHandler) as server:
        server.public_origin = site
        server.accounts = accounts
        server.account_required = True
        server.subscription = None
        server.serve_forever()


if __name__ == "__main__":
    main()
