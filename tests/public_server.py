"""Public-mode HTTP smoke test. Only the external AI HTTP responses are replaced."""
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from io import BytesIO
import json
import os
from pathlib import Path
import sys
from threading import Thread
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import wearcast_fitting as app

origin = "https://wearcast.508ticket.com"
pic = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aTXsAAAAASUVORK5CYII="
def fixture(req, timeout):
    assert req.get_header("Authorization") == "Bearer unit-test-only"
    if req.full_url.endswith("/images/edits"):
        assert b'image[]' in req.data
        return BytesIO(json.dumps({"data":[{"b64_json":pic.split(",")[1]}]}).encode())
    assert req.full_url.endswith("/responses")
    name = json.loads(req.data)["text"]["format"]["name"]
    if name == "outfits":
        report = {"criteria":[{"mode":"include","purpose":"산책","choices":[{"slot":"top","numbers":[1]}]}],
                  "relaxed_walk":False,"outfits":[dict.fromkeys(app.STYLE_SLOTS,0)|{"top":1,"bottom":1,"shoes":1,
                  "title":"가벼운 코디","best_for":"가볍게 걸을 때","reason":"걷기 편한 조합이에요."}]}
    else:
        assert name == "garment_review"
        report={"identifiable":True,"keepName":True,"issues":[],"category":"상의","color":"화이트","name":"흰 티셔츠",
                "season":"여름","details":"흰색 반팔 티셔츠"}
    return BytesIO(json.dumps({"output":[{"content":[{"type":"output_text","text":json.dumps(report)}]}]}).encode())

def run():
    with ThreadingHTTPServer(("127.0.0.1",0),app.FittingHandler) as server:
        server.public_origin=origin
        server.subscription=None
        th=Thread(target=server.serve_forever,daemon=True)
        th.start()
        def call(method,path,payload=None,host="container",site=origin):
            conn=HTTPConnection("127.0.0.1",server.server_port,timeout=8)
            try:
                conn.request(method,path,json.dumps(payload) if payload is not None else None,
                             {"Host":host,"Origin":site,"Content-Type":"application/json","X-Wearcast-Request":"try-on"})
                res=conn.getresponse()
                raw=res.read()
                return res.status,raw if path=="/" else json.loads(raw)
            finally: conn.close()
        try:
            with patch.dict(os.environ,{"OPENAI_API_KEY":"unit-test-only"}), patch.object(app,"urlopen",fixture):
                status,html=call("GET","/")
                assert status==200 and origin.encode() in html and b"unit-test-only" not in html
                assert call("GET","/api/try-on/status")[1]["stylist"]
                assert call("POST","/api/try-on/key",{"key":"ignored"})[0]==403
                assert call("POST","/api/recommend",{},site="https://508ticket.com")[0]==403
                assert call("GET","/health",host="508ticket.com")[0]==403
                items=[{"id":"t","category":"상의","name":"흰 티셔츠"},{"id":"b","category":"하의","name":"치노 반바지"},{"id":"s","category":"신발","name":"러닝화"}]
                weather={"date":"2026-12-10","season":"여름","origin":"forecast","sky":"맑음","climate":"더위","temp":29,"humidity":60}
                with ThreadPoolExecutor(max_workers=3) as pool:
                    reqs=[pool.submit(call,"POST",path,body) for path,body in [
                      ("/api/recommend",{"note":"여행지에서 걷고 싶어","weather":weather,"items":items}),
                      ("/api/wardrobe/product-photo",{"image":pic,"category":"상의","role":"정면","name":"흰 티셔츠"}),
                      ("/api/try-on",{"provider":"api","model":pic,"pieces":[{"name":"흰 티셔츠","category":"상의","image":pic}]})]]
                    style,wardrobe,fit=[r.result() for r in reqs]
                assert style[0]==200 and style[1]["outfits"][0]["ids"]==["t","b","s"],style
                assert wardrobe[0]==200 and wardrobe[1]["image"]==pic,wardrobe
                assert fit[0]==200 and fit[1]["image"].endswith(pic.split(",")[1]),fit
                print("PASS cloud origin, home, status, recommendation, wardrobe and fitting with offline AI fixtures")
        finally:
            server.shutdown()
            th.join()
if __name__=="__main__":
    run()
