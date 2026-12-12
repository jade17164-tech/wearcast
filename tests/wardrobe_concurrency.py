"""Exercise actual Wearcast HTTP admission and cancellation without paid AI requests."""
import http.client
import importlib.util
import json
from pathlib import Path
import sys
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from http.server import ThreadingHTTPServer
from unittest.mock import patch

path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "wearcast_fitting.py"
sys.path.insert(0, str(path.resolve().parent))
spec = importlib.util.spec_from_file_location("wearcast_under_test", path)
app = importlib.util.module_from_spec(spec)
spec.loader.exec_module(app)

def run():
    started = {name: threading.Event() for name in ("fit", "preview", "shirt", "coat", "shoes")}
    finish = {name: threading.Event() for name in started}
    tokens = {name: str(uuid.uuid4()) for name in started}
    tokens["preview"] = "preview-" + tokens["preview"]
    def generate(data, *args):
        name = data["name"]
        started[name].set()
        while not finish[name].wait(.05):
            app.check_cancelled(args[-1])
        return name if name in ("fit", "preview") else {"image":name}

    with ThreadingHTTPServer(("127.0.0.1", 0), app.FittingHandler) as server:
        server.subscription = "test"
        host = "127.0.0.1:" + str(server.server_port)
        def post(route, data, token):
            conn = http.client.HTTPConnection(host, timeout=15)
            try:
                conn.request("POST", route, json.dumps(data), {"Content-Type":"application/json",
                    "Origin":"http://" + host, "X-Wearcast-Request":"try-on", "X-Wearcast-Fit":token})
                res = conn.getresponse()
                return res.status, json.loads(res.read())
            finally:
                conn.close()
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with patch.object(app, "checked_studio_photo", generate), patch.object(app, "render_subscription", generate), patch.object(app, "render_outfit_preview", generate), ThreadPoolExecutor(max_workers=6) as pool:
                def submit(name):
                    route = {"fit":"/api/try-on","preview":"/api/outfit-preview"}.get(name, "/api/wardrobe/product-photo")
                    return pool.submit(post, route, {"name": name, "requestId":tokens[name]}, tokens[name])
                fit = submit("fit")
                try:
                    assert started["fit"].wait(3), f"fitting did not start: {fit.result() if fit.done() else 'waiting'}"
                    preview = submit("preview")
                    if not started["preview"].wait(3):
                        raise AssertionError(f"preview blocked during fitting: {preview.result() if preview.done() else 'waiting'}")
                    shirt, coat = submit("shirt"), submit("coat")
                    for name, task in (("shirt", shirt), ("coat", coat)):
                        if not started[name].wait(3):
                            raise AssertionError(f"{name} blocked during fitting: {task.result() if task.done() else 'waiting'}")
                    shoes = submit("shoes")
                    assert not started["shoes"].wait(.25), "registration limit exceeded"
                    assert post("/api/try-on/cancel", {"requestId":tokens["coat"]}, tokens["coat"])[0] == 200
                    assert coat.result()[0] == 409
                    assert started["shoes"].wait(3), "next registration never started"
                    extra = "preview-" + str(uuid.uuid4())
                    assert post("/api/outfit-preview", {"name":"preview","requestId":extra}, extra)[0] == 429
                    assert post("/api/try-on", {"name":"fit"}, str(uuid.uuid4()))[0] == 429
                    assert post("/api/try-on/cancel", {"requestId":tokens["preview"]}, tokens["preview"])[0] == 200
                    assert preview.result()[0] == 409
                    assert not fit.done()
                    started["preview"].clear()
                    tokens["preview"] = "preview-" + str(uuid.uuid4())
                    preview = submit("preview")
                    assert started["preview"].wait(3)
                    for name, task in (("preview", preview), ("shoes", shoes), ("shirt", shirt), ("fit", fit)):
                        finish[name].set()
                        assert task.result() == (200, {"image":name})
                    print("PASS: fitting and two wardrobe checks overlap; cancelling one frees its slot without affecting either sibling.")
                finally:
                    for event in finish.values():
                        event.set()
        finally:
            server.shutdown()
            thread.join()

if __name__ == "__main__":
    run()
