"""Yobal Express carries home deliveries: checkout shows Yobal's price for the customer's spot,
a cash-on-delivery order books the courier as soon as it is placed (online payments once paid), Yobal's signed webhooks move the order along, and the
weekly statement adds up. A stand-in Yobal business API runs here, checks the API key and
records every booking, the way OneSac's joint test did against the real one."""
import os as _os, pathlib as _pl
# Portable paths: run from anywhere, against the repository this file sits in.
REPO = _os.environ.get("JT_REPO") or str(_pl.Path(__file__).resolve().parents[1])
SHOT = str(_pl.Path(__file__).resolve().parent / "_out"); _os.makedirs(SHOT, exist_ok=True)
CHROME = _os.environ.get("PW_CHROMIUM") or None   # None = Playwright's own browser
import os, json, time, hmac, hashlib, tempfile, subprocess, threading, urllib.request, urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright

PORT, YPORT = 4614, 4631
BASE = f"http://127.0.0.1:{PORT}"; DATA = tempfile.mkdtemp(prefix="jt_yobal_")
KEY, HOOK = "yb_live_testkey123", "whsec_yobal_test"
SHOP = (13.4180, -16.6870)

# ---------------- stand-in Yobal Express business API ----------------
SEEN = []          # every request: (method, path, body, auth)
DELIVERIES = {}
class Yobal(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def reply(self, code, body):
        b = json.dumps(body).encode(); self.send_response(code)
        self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b)))
        self.end_headers(); self.wfile.write(b)
    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0); body = json.loads(self.rfile.read(n) or b"{}")
        auth = self.headers.get("Authorization", ""); SEEN.append(("POST", self.path, body, auth))
        if auth != "Bearer " + KEY: return self.reply(401, {"statusCode": 401, "message": "Invalid API key"})
        if self.path == "/v1/business/quotes":
            d = body["dropoff"]
            if d["lat"] > 13.85: return self.reply(422, {"statusCode": 422, "error": "outside_service_area", "message": "This address is outside our service area"})
            return self.reply(200, {"quoteId": f"q_{len(SEEN)}", "fareButut": 6500, "distanceKm": 3.4, "etaMinutes": 25, "expiresAt": "2099-01-01T00:00:00Z"})
        if self.path == "/v1/business/deliveries":
            ref = body["externalRef"]
            for d in DELIVERIES.values():
                if d["externalRef"] == ref: return self.reply(200, d)
            did = f"d_{len(DELIVERIES)+1}"
            DELIVERIES[did] = {"deliveryId": did, "externalRef": ref, "status": "searching", "deliveryCode": "4821",
                               "trackingUrl": f"http://yobal.example/t/{did}", "fareButut": body["fareButut"]}
            return self.reply(201, DELIVERIES[did])
        if self.path.endswith("/cancel"): return self.reply(200, {"status": "cancelled"})
        self.reply(404, {"message": "not found"})
ysrv = ThreadingHTTPServer(("127.0.0.1", YPORT), Yobal); threading.Thread(target=ysrv.serve_forever, daemon=True).start()

os.environ["YOBAL_MAP_LOOKUP"]="off"   # never ask OpenStreetMap from a test
subprocess.run(["pkill","-9","-f","[n]ode server.js"],capture_output=True); time.sleep(1)
srv=subprocess.Popen(["node","server.js"],cwd=REPO,env=dict(os.environ,DATA_DIR=DATA,PORT=str(PORT)),
                     stdout=subprocess.PIPE,stderr=subprocess.STDOUT); time.sleep(4)
def api(p,b=None,t=None,m=None):
    data=json.dumps(b).encode() if b is not None else None
    r=urllib.request.Request(BASE+p,data=data,headers={"Content-Type":"application/json",
        **({"Authorization":"Bearer "+t} if t else {})},method=m or ("POST" if data is not None else "GET"))
    try: return json.loads(urllib.request.urlopen(r).read())
    except urllib.error.HTTPError as e: return {"_status": e.code, **json.loads(e.read() or b"{}")}
def hook(evt, secret=HOOK, age=0):
    raw = json.dumps(evt); t = str(int(time.time()) - age)
    sig = hmac.new(secret.encode(), f"{t}.{raw}".encode(), hashlib.sha256).hexdigest()
    r = urllib.request.Request(BASE+"/api/webhooks/yobal", data=raw.encode(), method="POST",
        headers={"Content-Type":"application/json","Yobal-Signature":f"t={t},v1={sig}"})
    try: res = urllib.request.urlopen(r); return res.status, json.loads(res.read())
    except urllib.error.HTTPError as e: return e.code, {}
fails=[]
def chk(l,ok,x=""):
    print(("  PASS  " if ok else "  FAIL  ")+l+(("  → "+str(x)) if x else ""))
    if not ok: fails.append(l)
def order(tok, n): return next(o for o in api("/api/admin/orders", t=tok)["orders"] if o["order_number"] == n)
try:
    tok=api("/api/admin/login",{"username":"owner","password":"jeddah2026"})["token"]
    pid=api("/api/admin/products",{"name_en":"Ajwa Dates","cat":"dates","price":400,"cost":200,"stock":50,"is_active":1},tok)["id"]
    zone=api("/api/zones")["zones"][0]
    # --- every area is placed automatically, from its name — staff never type a map point
    time.sleep(1)
    zs={z["name_en"]:z for z in api("/api/admin/zones",t=tok)["zones"]}
    chk("Serrekunda is placed at its centre automatically", zs["Serrekunda"]["point_src"]=="list" and abs(zs["Serrekunda"]["lat"]-13.438)<1e-6, zs["Serrekunda"])
    bf=zs["Bakau / Fajara"]
    chk("an area covering two places sits between them", bf["point_src"]=="list" and abs(bf["lat"]-13.474)<1e-6 and abs(bf["lng"]+16.687)<1e-6, (bf["lat"],bf["lng"]))
    chk("a vague area like Other (Greater Banjul) is left unplaced", zs["Other (Greater Banjul)"]["point_src"]=="none" and zs["Other (Greater Banjul)"]["lat"] is None)
    tz=api("/api/admin/zones",{"name_en":"Tanji","fee":300},tok)["id"]; time.sleep(.5)
    tzr=next(z for z in api("/api/admin/zones",t=tok)["zones"] if z["id"]==tz)
    chk("a newly added area is placed by itself", tzr["point_src"]=="list" and abs(tzr["lat"]-13.353)<1e-6, tzr)
    uz=api("/api/admin/zones",{"name_en":"Nowhereville","fee":300},tok)["id"]; time.sleep(.5)
    chk("a name that isn't a known place stays unplaced", next(z for z in api("/api/admin/zones",t=tok)["zones"] if z["id"]==uz)["point_src"]=="none")
    api(f"/api/admin/zones/{tz}",None,tok,"DELETE"); api(f"/api/admin/zones/{uz}",None,tok,"DELETE")

    # --- switched off (the default): nothing changes for the shop
    o0=api("/api/orders",{"customer_name":"Own Courier","customer_phone":"7000001","delivery_method":"home","delivery_zone_id":zone["id"],
        "delivery_address":"Gate 4","payment_method":"cod","items":[{"id":pid,"qty":1}]})
    chk("with Yobal off, orders keep the zone fee and own couriers", o0["delivery_fee"]==zone["fee"] and o0.get("delivery_provider")=="own" and not SEEN, o0)
    chk("…and the shop is told so", api("/api/settings")["delivery_provider"]=="own")

    api("/api/admin/settings",{"delivery_provider":"yobal","yobal_mode":"live","yobal_api_url":f"http://127.0.0.1:{YPORT}/v1/business",
        "yobal_api_key":KEY,"yobal_webhook_secret":HOOK,"yobal_pickup_lat":str(SHOP[0]),"yobal_pickup_lng":str(SHOP[1]),"free_delivery_over":"2500"},tok)
    s=api("/api/admin/settings",t=tok)
    chk("the API key and webhook secret are never shown back", s["yobal_api_key"]=="••••••••" and s["yobal_webhook_secret"]=="••••••••")
    chk("…nor reach the public settings", "yobal_api_key" not in json.dumps(api("/api/settings")))
    chk("settings give the webhook address to hand to Yobal", s.get("yobal_webhook_url","").endswith("/api/webhooks/yobal"), s.get("yobal_webhook_url"))
    chk("a zone centre outside The Gambia is refused", api(f"/api/admin/zones/{zone['id']}",{"lat":"51.5","lng":"-0.12"},tok,"PATCH").get("_status")==400)
    api(f"/api/admin/zones/{zone['id']}",{"lat":"13.4549","lng":"-16.5790"},tok,"PATCH")
    t=api("/api/admin/yobal/test",{},tok)
    chk("Test the connection gets a real Yobal price", t.get("fare")==65 and t.get("mode")=="live", t)

    # --- checkout in a real phone browser, with the location shared
    with sync_playwright() as pw:
        br=pw.chromium.launch(**({'executable_path': CHROME} if CHROME else {}))
        ctx=br.new_context(viewport={"width":390,"height":860},is_mobile=True,has_touch=True,
                           geolocation={"latitude":13.4400,"longitude":-16.6800},permissions=["geolocation"])
        pg=ctx.new_page(); errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(BASE,wait_until="networkidle"); pg.wait_for_timeout(1200)
        pg.evaluate(f"addToCart({pid},2,0)"); pg.evaluate("openCheckout()"); pg.wait_for_timeout(600)
        pg.fill("#coName","Awa Njie"); pg.fill("#coPhone","7012345"); pg.evaluate("coNext()"); pg.wait_for_timeout(500)
        chk("checkout offers Use my location", pg.is_visible("#coGps"))
        opts=pg.evaluate("[...document.querySelectorAll('#coZone option')].map(o=>o.textContent)")
        chk("zone names no longer carry the old fixed fee", all("D" not in o for o in opts[1:]), opts[:3])
        chk("the location is a search box, not a long list", pg.is_visible("#coLoc") and not pg.is_visible("#coZone"))
        chk("the area-list link is hidden at checkout by default", pg.locator("#coZoneShow").count()==0)
        pg.click("#coLoc"); pg.type("#coLoc","serre",delay=40); pg.wait_for_timeout(900)
        lst=pg.inner_text("#coLocList")
        chk("typing shows matching delivery areas in a list", "delivery areas" in lst.lower() and "Serrekunda" in lst, lst.replace("\n"," | "))
        pg.locator("#coLocList [data-pl]", has_text="Serrekunda").first.dispatch_event("mousedown"); pg.wait_for_timeout(800)
        line=pg.inner_text("#coYbPrice")
        chk("picking an area shows Yobal's price for it", "D65" in line and "Yobal" in line and pg.input_value("#coLoc")=="Serrekunda", line)
        pg.fill("#coLoc",""); pg.type("#coLoc","westf",delay=40); pg.wait_for_timeout(1000)
        lst=pg.inner_text("#coLocList")
        chk("…and places such as landmarks", "places" in lst.lower() and "Westfield Junction" in lst, lst.replace("\n"," | "))
        pg.screenshot(path=SHOT+"/place_search.png")
        pg.locator("#coLocList [data-pl]", has_text="Westfield Junction").first.dispatch_event("mousedown"); pg.wait_for_timeout(900)
        picked=pg.evaluate("({lat:coData.lat,zone:coData.zoneId,kind:coData.placeKind})")
        chk("picking a place uses its exact spot and finds its delivery area itself", abs(picked["lat"]-13.4446)<1e-6 and picked["zone"] and picked["kind"]=="place", picked)
        line=pg.inner_text("#coYbPrice")
        chk("…priced by Yobal for that spot", "D65" in line and "Share your location" not in line, line)
        pg.click("#coGps"); pg.wait_for_timeout(900)
        line=pg.inner_text("#coYbPrice")
        chk("sharing the location gives the exact price", "D65" in line and pg.input_value("#coLoc")=="My current location", (line, pg.input_value("#coLoc")))
        pg.fill("#coAddr","Blue gate near the mosque"); pg.screenshot(path=SHOT+"/yobal_checkout.png")
        pg.evaluate("coNext()"); pg.wait_for_timeout(400)
        pg.evaluate("document.querySelector('[data-pay=cod]').click()"); pg.wait_for_timeout(200)
        chk("the summary uses Yobal's price", pg.evaluate("deliveryFee()")==65)
        pg.evaluate("coNext()"); pg.wait_for_timeout(300)
        with pg.expect_response(lambda r: r.url.endswith("/api/orders")) as resp: pg.evaluate("placeOrder()")
        o1=resp.value.json(); pg.wait_for_timeout(500)
        chk("the order is charged Yobal's price", o1.get("delivery_fee")==65 and o1.get("total")==865 and o1.get("delivery_provider")=="yobal", o1)
        row=order(tok,o1["order_number"])
        chk("…from the customer's own location", abs(row["delivery_lat"]-13.44)<1e-6 and row["delivery_loc_src"]=="gps", (row["delivery_lat"],row["delivery_loc_src"]))
        chk("…citing the quote they were shown", row["yobal_quote_id"].startswith("q_") and row["yobal_fare"]==65)
        time.sleep(.8)
        chk("a cash-on-delivery order books the Yobal courier as soon as it is placed", any(p.endswith("/deliveries") and b["externalRef"]==o1["order_number"] for _,p,b,_ in SEEN))

        # --- confirming it afterwards changes nothing
        r=api(f"/api/admin/orders/{o1['id']}",{"status":"confirmed"},tok,"PATCH")
        chk("confirming the order keeps that one booking", r.get("yobal",{}).get("ok") is True and len(DELIVERIES)==1, r.get("yobal"))
        bk=[b for m,p,b,a in SEEN if p.endswith("/deliveries")][-1]
        chk("…with the shop's API key", [a for m,p,b,a in SEEN if p.endswith("/deliveries")][-1]=="Bearer "+KEY)
        chk("…by order number, at the quoted fare", bk["externalRef"]==o1["order_number"] and bk["fareButut"]==6500 and bk["quoteId"]==row["yobal_quote_id"], bk)
        chk("…cash on delivery for the full total, billed to the shop", bk["codButut"]==86500 and bk["payer"]=="business", (bk["codButut"],bk["payer"]))
        chk("…picking up at the shop and dropping at the customer's spot", abs(bk["pickup"]["lat"]-SHOP[0])<1e-6 and abs(bk["dropoff"]["lat"]-13.44)<1e-6 and bk["dropoff"]["approximate"] is False)
        chk("…with Gambian phone numbers in full", bk["dropoff"]["contactPhone"]=="+2207012345", bk["dropoff"]["contactPhone"])
        from datetime import datetime, timezone
        ready=datetime.fromisoformat(bk["readyAt"].replace("Z","+00:00"))
        chk("…ready now, so Yobal looks for a courier straight away", abs((ready-datetime.now(timezone.utc)).total_seconds())<120, bk["readyAt"])
        row=order(tok,o1["order_number"])
        chk("the order holds Yobal's delivery and code", row["yobal_delivery_id"]=="d_1" and row["yobal_code"]=="4821" and row["yobal_status"]=="searching")
        api(f"/api/admin/orders/{o1['id']}",{"status":"packed"},tok,"PATCH")
        chk("moving to Packed does not book twice", len(DELIVERIES)==1)
        tr=api(f"/api/track?ref={o1['order_number']}&phone=7012345")["order"]
        chk("Track your order shows the customer their delivery code", tr["yobal"]["code"]=="4821", tr.get("yobal"))

        # --- Yobal's webhooks
        d=lambda st,**k: {"deliveryId":"d_1","externalRef":o1["order_number"],"status":st,"trackingUrl":"http://yobal.example/t/d_1",**k}
        chk("a forged signature is refused", hook({"id":"e0","type":"delivery.delivered","delivery":d("delivered")},secret="wrong")[0]==401)
        chk("an old signature is refused", hook({"id":"e0b","type":"delivery.delivered","delivery":d("delivered")},age=600)[0]==401)
        chk("…and neither touched the order", order(tok,o1["order_number"])["status"]=="packed")
        st,b=hook({"id":"e1","type":"delivery.courier_assigned","delivery":d("courier_assigned",courier={"name":"Lamin S.","phone":"+2207712345"})})
        row=order(tok,o1["order_number"])
        chk("courier assigned: the shop sees who is coming", st==200 and row["yobal_courier_name"]=="Lamin S." and row["yobal_courier_phone"]=="+2207712345", b)
        chk("the same event twice is applied once", hook({"id":"e1","type":"delivery.courier_assigned","delivery":d("courier_assigned")})[1].get("outcome")=="duplicate")
        # The customer has a (test) WhatsApp chat with the shop, and website orders are notified too.
        api("/api/admin/whatsapp/settings",{"notify_scope":"all"},tok)
        WA="2207012345"
        api("/api/admin/whatsapp/simulate",{"phone":WA,"text":"hi"},tok)
        hook({"id":"e2","type":"delivery.picked_up","delivery":d("picked_up")})
        chk("picked up: the order is Out for delivery", order(tok,o1["order_number"])["status"]=="out_for_delivery")
        time.sleep(.5)
        msgs=api(f"/api/admin/whatsapp/messages?phone={WA}",t=tok)["messages"]
        otw=[m for m in msgs if m.get("direction")=="out" and "on the way" in (m.get("body") or "")]
        body=otw[-1]["body"] if otw else ""
        chk("the On the way WhatsApp gives the customer the delivery code and the live link", "4821" in body and "http://yobal.example/t/d_1" in body, body[:240].replace("\n"," | ") if body else [(m.get("direction"),m.get("status"),(m.get("body") or "")[:60]) for m in msgs][-6:])
        rep=api("/api/admin/whatsapp/simulate",{"phone":WA,"text":o1["order_number"]},tok)["messages"]
        trk=" ".join(m.get("body") or "" for m in rep if m.get("direction")=="out")
        chk("asking the WhatsApp assistant to track the order shows the code and the live link", "4821" in trk and "yobal.example/t/d_1" in trk, trk[-240:].replace("\n"," | "))
        pg.evaluate("closeAll()"); pg.goto(BASE+"/#track="+o1["order_number"]); pg.wait_for_timeout(600)
        pg.fill("#tkPhone","7012345"); pg.click("#tkGo"); pg.wait_for_timeout(900)
        txt=pg.inner_text("#tkResult")
        chk("the tracking page shows the code and the courier", "4821" in txt and "Lamin S." in txt, txt[:160].replace("\n"," | "))
        pg.screenshot(path=SHOT+"/yobal_tracking.png")
        hook({"id":"e3","type":"delivery.delivered","delivery":d("delivered")})
        row=order(tok,o1["order_number"])
        chk("delivered: the order is Delivered and paid, with its delivery date", row["status"]=="delivered" and row["payment_status"]=="paid" and bool(row["delivered_at"]), (row["status"],row["payment_status"],row["delivered_at"]))
        tr=api(f"/api/track?ref={o1['order_number']}&phone=7012345")["order"]
        chk("once delivered, the code is no longer shown", tr["yobal"]["code"]=="")

        # --- admin page draws it
        apg=ctx.new_page(); aerr=[]; apg.on("pageerror", lambda e: aerr.append(str(e)))
        apg.goto(BASE+"/admin",wait_until="networkidle"); apg.evaluate(f"sessionStorage.setItem('jt_token','{tok}')")
        apg.reload(wait_until="networkidle"); apg.wait_for_timeout(1500)
        apg.evaluate("document.querySelector('.navbtn[data-view=orders]').click()"); apg.wait_for_timeout(800)
        box=apg.inner_text("#ordList")
        chk("a delivered order no longer offers to send the code", apg.locator("[data-yb-share]").count()==0)
        share=apg.evaluate("""yobalShareLink({id:9,status:'out_for_delivery',yobal_status:'picked_up',yobal_code:'4821',customer_phone:'7012345',
            customer_name:'Awa Njie',order_number:'JT-2026-0009',yobal_tracking_url:'http://yobal.example/t/d_1'})""")
        chk("staff can send the code and live link to the customer on WhatsApp in one tap",
            "https://wa.me/2207012345?text=" in share and "4821" in share and "yobal.example%2Ft%2Fd_1" in share, share[:200])
        chk("the admin order shows Yobal's panel, code and fare", "Yobal Express" in box and "4821" in box and "D65" in box, box[:160].replace("\n"," | "))
        apg.evaluate("document.querySelector('.navbtn[data-view=settings]').click()"); apg.wait_for_timeout(900)
        apg.evaluate("setTab('delivery')"); apg.wait_for_timeout(300)   # Yobal lives on the Delivery tab
        chk("Settings has the Yobal Express section", apg.is_visible("#s_delivery_provider") and apg.input_value("#s_delivery_provider")=="yobal")
        chk("…and the weekly statement", "Yobal pays the shop" in apg.inner_text("#ybStmt"), apg.inner_text("#ybStmt")[:120])
        # an area's fee and map point, saved through the screen exactly as the owner would
        apg.evaluate("setTab('delivery')"); apg.wait_for_timeout(300)
        zid=str(zone["id"])
        chk("the areas table has no map boxes to type into", apg.locator("[data-zlat]").count()==0 and apg.locator("[data-zhere]").count()==0)
        chk("…it says each point was found automatically", "Automatic" in apg.inner_text("#zoneRows") and "Not placed" in apg.inner_text("#zoneRows"))
        apg.fill(f"[data-zf='{zid}']","120"); apg.click(f"[data-zone-save='{zid}']"); apg.wait_for_timeout(900)
        zz=next(z for z in api("/api/admin/zones",t=tok)["zones"] if z["id"]==zone["id"])
        chk("an area's fee saves from the Delivery settings, its point untouched", zz["fee"]==120 and zz["lat"] is not None, zz)
        chk("…without saving the rest of the settings form by accident", api("/api/admin/settings",t=tok)["delivery_provider"]=="yobal")
        # the owner can bring the area list back at checkout from Settings → Delivery
        apg.select_option("#s_checkout_area_list","1"); apg.click(".set-save button[type=submit]"); apg.wait_for_timeout(1200)
        chk("the area-list switch saves from the admin", api("/api/admin/settings",t=tok)["checkout_area_list"]=="1")
        sp=ctx.new_page(); sp.goto(BASE,wait_until="networkidle"); sp.wait_for_timeout(900)
        sp.evaluate(f"addToCart({pid},1,0)"); sp.evaluate("openCheckout()"); sp.wait_for_timeout(400)
        sp.fill("#coName","Test"); sp.fill("#coPhone","7012345"); sp.evaluate("coNext()"); sp.wait_for_timeout(400)
        chk("…and then the link shows at checkout", sp.is_visible("#coZoneShow"))
        sp.evaluate("closeAll(); cart=[]; updateCart()"); sp.close()
        api("/api/admin/settings",{"checkout_area_list":"0"},tok)
        api(f"/api/admin/zones/{zone['id']}",{"fee":zone["fee"],"lat":"13.4549","lng":"-16.5790"},tok,"PATCH")
        apg.screenshot(path=SHOT+"/yobal_admin_settings.png", full_page=False)
        chk("no JavaScript errors", not errs and not aerr, (errs+aerr)[:3])
        br.close()

    # --- free delivery: the customer pays nothing, the shop still owes Yobal's fare
    o2=api("/api/orders",{"customer_name":"Big Basket","customer_phone":"7000002","delivery_method":"home","delivery_zone_id":zone["id"],
        "delivery_address":"Shop 3, "+"behind the big mango tree past the second mosque, "*6,"payment_method":"cod","items":[{"id":pid,"qty":7}]})
    r2=order(tok,o2["order_number"])
    chk("over the free-delivery amount the customer pays no delivery", o2["delivery_fee"]==0 and o2["total"]==2800, o2)
    chk("…but the shop owes Yobal the fare, priced from the zone centre", r2["yobal_fare"]==65 and r2["delivery_loc_src"]=="zone", (r2["yobal_fare"],r2["delivery_loc_src"]))
    api(f"/api/admin/orders/{o2['id']}",{"status":"confirmed"},tok,"PATCH")
    b2=[b for m,p,b,a in SEEN if p.endswith("/deliveries")][-1]
    chk("…and the zone-centre drop-off is marked approximate", b2["dropoff"]["approximate"] is True)
    chk("a long address is trimmed to Yobal's 160 characters, not refused", b2["externalRef"]==o2["order_number"] and len(b2["dropoff"]["landmark"])==160, len(b2["dropoff"]["landmark"]))

    # --- cancelled before pickup: the courier is called off
    api(f"/api/admin/orders/{o2['id']}",{"status":"cancelled"},tok,"PATCH")
    chk("cancelling the order calls the Yobal courier off", any(p.endswith("/d_2/cancel") for _,p,_,_ in SEEN) and order(tok,o2["order_number"])["yobal_status"]=="cancelled")

    # --- outside Yobal's area: the sale still goes through, on the shop's own couriers
    o3=api("/api/orders",{"customer_name":"Far Away","customer_phone":"7000003","delivery_method":"home","delivery_zone_id":zone["id"],
        "delivery_lat":"13.90","delivery_lng":"-15.0","delivery_address":"Basse","payment_method":"cod","items":[{"id":pid,"qty":1}]})
    r3=order(tok,o3["order_number"])
    chk("outside Yobal's area the order is kept, on the zone fee and own couriers", o3["delivery_fee"]==zone["fee"] and r3["delivery_provider"]=="own" and "outside" in r3["yobal_error"], (o3["delivery_fee"],r3["delivery_provider"],r3["yobal_error"]))
    # --- a place picked from the search finds its delivery area by itself
    near=api("/api/delivery/quote",{"lat":13.4446,"lng":-16.6789})
    chk("a place in Greater Banjul is matched to the nearest delivery area", near.get("zone_id") and near.get("provider")=="yobal", near)
    far=api("/api/delivery/quote",{"lat":13.31,"lng":-14.215})
    chk("a place upcountry falls into the Upcountry area", "Upcountry" in (far.get("zone_name") or ""), far)
    pl=api("/api/places?q=westf")["places"]
    chk("the place search finds landmarks", any(p["name"]=="Westfield Junction" for p in pl), pl[:2])
    q=api("/api/delivery/quote",{"zone_id":zone["id"],"lat":13.90,"lng":-15.0})
    chk("…and checkout says so", q.get("provider")=="own" and q.get("reason")=="outside", q)

    # --- paid online: booked only once the payment lands, and the courier collects nothing
    api("/api/admin/settings",{"modempay_webhook_secret":"whsec_modem_test"},tok)
    o6=api("/api/orders",{"customer_name":"Paid Online","customer_phone":"7000006","delivery_method":"home","delivery_zone_id":zone["id"],
        "delivery_address":"Gate 6","payment_method":"online","items":[{"id":pid,"qty":1}]})
    time.sleep(.8)
    booked6=lambda: [b for m,p,b,a in SEEN if p.endswith("/deliveries") and b["externalRef"]==o6["order_number"]]
    chk("an online-payment order is not booked before it is paid", not booked6())
    raw=json.dumps({"event":"charge.succeeded","id":"evt_o6","payload":{"amount":o6["total"],"metadata":{"order_id":o6["id"]}}})
    sig=hmac.new(b"whsec_modem_test",raw.encode(),hashlib.sha512).hexdigest()
    rq=urllib.request.Request(BASE+"/api/webhooks/modempay",data=raw.encode(),headers={"Content-Type":"application/json","x-modem-signature":sig})
    urllib.request.urlopen(rq).read(); time.sleep(.8)
    chk("…once the payment lands the courier is booked, collecting nothing", len(booked6())==1 and booked6()[0]["codButut"]==0, booked6())

    # --- ordered cash on delivery (so booked at once), then paid online: the courier must not collect again
    o7=api("/api/orders",{"customer_name":"Paid Later","customer_phone":"7000007","delivery_method":"home","delivery_zone_id":zone["id"],
        "delivery_address":"Gate 7","payment_method":"cod","items":[{"id":pid,"qty":1}]})
    time.sleep(.8)
    booked7=lambda: [b for m,p,b,a in SEEN if p.endswith("/deliveries") and b["externalRef"].startswith(o7["order_number"])]
    first7=order(tok,o7["order_number"])["yobal_delivery_id"]
    chk("a cash-on-delivery order is booked collecting the full total", len(booked7())==1 and booked7()[0]["codButut"]==round(o7["total"]*100), booked7())
    raw=json.dumps({"event":"charge.succeeded","id":"evt_o7","payload":{"amount":o7["total"],"metadata":{"order_id":o7["id"]}}})
    sig=hmac.new(b"whsec_modem_test",raw.encode(),hashlib.sha512).hexdigest()
    rq=urllib.request.Request(BASE+"/api/webhooks/modempay",data=raw.encode(),headers={"Content-Type":"application/json","x-modem-signature":sig})
    urllib.request.urlopen(rq).read(); time.sleep(.8)
    chk("…paid online afterwards: that courier is called off and rebooked to collect nothing",
        any(p.endswith(f"/{first7}/cancel") for _,p,_,_ in SEEN) and len(booked7())==2 and booked7()[-1]["codButut"]==0, booked7())

    # --- a failed delivery leaves the order open for staff, and Book again works
    o4=api("/api/orders",{"customer_name":"Retry","customer_phone":"7000004","delivery_method":"home","delivery_zone_id":zone["id"],
        "delivery_address":"Gate","payment_method":"cod","items":[{"id":pid,"qty":1}]})
    api(f"/api/admin/orders/{o4['id']}",{"status":"confirmed"},tok,"PATCH")
    did=order(tok,o4["order_number"])["yobal_delivery_id"]
    hook({"id":"e9","type":"delivery.failed","delivery":{"deliveryId":did,"status":"failed","reason":"No courier available"}})
    r4=order(tok,o4["order_number"])
    chk("no courier found: Yobal marks it failed and the order stays open", r4["yobal_status"]=="failed" and r4["status"]=="confirmed" and "No courier" in r4["yobal_error"])
    chk("Book again books a new courier", api(f"/api/admin/orders/{o4['id']}/yobal",{"action":"book"},tok).get("ok") is True)
    chk("Use own courier hands it back to the shop", api(f"/api/admin/orders/{o4['id']}/yobal",{"action":"own"},tok).get("ok") is True and order(tok,o4["order_number"])["delivery_provider"]=="own")

    # --- the weekly statement
    st=api("/api/admin/yobal/statement",t=tok)
    chk("the weekly statement counts the delivered order", st["deliveries"]==1 and st["cash_collected"]==865 and st["fares"]==65 and st["yobal_pays_shop"]==800, st)

    # --- a courier's "delivered" now does everything staff's does
    cid=api("/api/admin/users",{"username":"rider1","name":"Rider One","password":"rider-pass-1","role":"staff","permissions":["delivery"]},tok).get("id")
    o5=api("/api/orders",{"customer_name":"Pickup Test","customer_phone":"7000005","delivery_method":"pickup","payment_method":"cod","items":[{"id":pid,"qty":1}]})
    api(f"/api/admin/orders/{o5['id']}",{"courier_id":cid},tok,"PATCH")
    rtok=api("/api/admin/login",{"username":"rider1","password":"rider-pass-1"}).get("token")
    api(f"/api/admin/deliveries/{o5['id']}",{"action":"delivered","mark_paid":True},rtok,"PATCH")
    r5=order(tok,o5["order_number"])
    chk("a courier marking it delivered stamps the delivery date too", r5["status"]=="delivered" and r5["payment_status"]=="paid" and bool(r5["delivered_at"]), (r5["status"],r5["delivered_at"]))
finally:
    srv.kill(); ysrv.shutdown()
print("\nALL PASS" if not fails else f"\n{len(fails)} FAILED: {fails}")
raise SystemExit(1 if fails else 0)
