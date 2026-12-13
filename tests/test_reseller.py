"""A reseller (Sandikart) lists our products on its own site and sends orders by API; we deliver
to its customer and collect nothing at the door. It sees its 20%-off prices (never below cost),
pays delivery on every order (the free-delivery offer is the shop's, not its), an order sent
twice is made once, stock and investor profit move like any sale, its site is told about every
change by a signed webhook, it can cancel until the parcel leaves, and staff see what it owes
and record its payments."""
import os as _os, pathlib as _pl
REPO = _os.environ.get("JT_REPO") or str(_pl.Path(__file__).resolve().parents[1])
SHOT = str(_pl.Path(__file__).resolve().parent / "_out"); _os.makedirs(SHOT, exist_ok=True)
CHROME = _os.environ.get("PW_CHROMIUM") or None
import os, json, time, hmac, hashlib, tempfile, subprocess, threading, urllib.request, urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright

PORT, HPORT = 4625, 4626
BASE = f"http://127.0.0.1:{PORT}"; DATA = tempfile.mkdtemp(prefix="jt_reseller_")
HOOKS = []   # what Sandikart's site received: (headers, raw body)
class Site(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        raw = self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode()
        HOOKS.append((dict(self.headers), raw)); self.send_response(200); self.end_headers(); self.wfile.write(b"ok")
hsrv = ThreadingHTTPServer(("127.0.0.1", HPORT), Site); threading.Thread(target=hsrv.serve_forever, daemon=True).start()

os.environ["YOBAL_MAP_LOOKUP"] = "off"
subprocess.run(["pkill", "-9", "-f", "[n]ode server.js"], capture_output=True); time.sleep(1)
srv = subprocess.Popen(["node", "server.js"], cwd=REPO, env=dict(os.environ, DATA_DIR=DATA, PORT=str(PORT)),
                       stdout=subprocess.PIPE, stderr=subprocess.STDOUT); time.sleep(4)
def call(p, b=None, t=None, m=None, key=None, inv=None):
    data = json.dumps(b).encode() if b is not None else None
    h = {"Content-Type": "application/json"}
    if t: h["Authorization"] = "Bearer " + t
    if key: h["Authorization"] = "Bearer " + key
    if inv: h["X-Investor-Token"] = inv
    r = urllib.request.Request(BASE + p, data=data, headers=h, method=m or ("POST" if data is not None else "GET"))
    try: res = urllib.request.urlopen(r); return {"_status": res.status, **json.loads(res.read())}
    except urllib.error.HTTPError as e: return {"_status": e.code, **json.loads(e.read() or b"{}")}
fails = []
def chk(l, ok, x=""):
    print(("  PASS  " if ok else "  FAIL  ") + l + (("  -> " + str(x)) if x else ""))
    if not ok: fails.append(l)
def stock(tok, pid): return next(p for p in call("/api/admin/products", t=tok)["products"] if p["id"] == pid)["stock"]
def order_row(tok, num): return next(o for o in call("/api/admin/orders", t=tok)["orders"] if o["order_number"] == num)
def verified(h, raw, secret):
    p = dict(kv.split("=", 1) for kv in h.get("X-Jeddah-Signature", "").split(","))
    want = hmac.new(secret.encode(), f"{p['t']}.{raw}".encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(want, p.get("v1", "")) and abs(time.time() - int(p["t"])) < 300
try:
    tok = call("/api/admin/login", {"username": "owner", "password": "jeddah2026"})["token"]
    call("/api/admin/settings", {"free_delivery_over": "2000"}, tok)
    zone = call("/api/zones")["zones"][0]; zfee = zone["fee"]
    A = call("/api/admin/products", {"name_en": "Ajwa Dates", "cat": "dates", "price": 400, "cost": 200, "stock": 20, "is_active": 1}, tok)["id"]
    B = call("/api/admin/products", {"name_en": "Miswak", "cat": "islamic", "price": 100, "cost": 95, "stock": 50, "is_active": 1}, tok)["id"]
    iv = call("/api/admin/investors", {"name": "Investor", "phone": "2207770011", "password": "pass1"}, tok)
    call("/api/admin/investments", {"investor_id": iv["id"], "product_id": A, "qty_funded": 20, "cost_per_unit": 200, "investor_pct": 50}, tok)

    # ---- staff add Sandikart
    rs = call("/api/admin/resellers", {"name": "Sandikart", "discount_pct": 20, "phone": "7001234",
        "webhook_url": f"http://127.0.0.1:{HPORT}/hook"}, tok)
    key, secret = rs.get("api_key", ""), rs.get("webhook_secret", "")
    chk("adding a reseller gives an API key and a webhook secret once", key.startswith("jtr_") and len(secret) > 20, rs)
    lst = call("/api/admin/resellers", t=tok)
    chk("…which are never shown again", key not in json.dumps(lst) and secret not in json.dumps(lst))
    chk("a webhook must be https", call("/api/admin/resellers", {"name": "X", "discount_pct": 10, "webhook_url": "http://evil.example/h"}, tok).get("_status") == 400)

    # ---- the API
    chk("no key: refused", call("/api/reseller/v1/products").get("_status") == 401)
    chk("wrong key: refused", call("/api/reseller/v1/products", key="jtr_wrong").get("_status") == 401)
    prods = {p["product_id"]: p for p in call("/api/reseller/v1/products", key=key)["products"]}
    chk("catalogue: Ajwa D400 → D320 for Sandikart", prods[A]["retail_price"] == 400 and prods[A]["your_price"] == 320, prods.get(A))
    chk("…never below what it cost us (Miswak cost D95)", prods[B]["your_price"] == 95, prods.get(B))
    chk("…with stock, and no cost price shown", prods[A]["stock"] == 20 and "cost" not in json.dumps(prods[A]))
    q = call("/api/reseller/v1/quote", {"items": [{"product_id": A, "qty": 7}], "delivery": {"zone_id": zone["id"]}}, key=key)
    chk("quote: 7 × D320 + delivery, even over the free-delivery limit", q.get("subtotal") == 2240 and q.get("delivery_fee") == zfee and q.get("total") == 2240 + zfee, q)

    o = call("/api/reseller/v1/orders", {"reference": "SK-1001", "items": [{"product_id": A, "qty": 2}, {"product_id": B, "qty": 1}],
        "customer": {"name": "Awa Njie", "phone": "+2207012345"},
        "delivery": {"zone_id": zone["id"], "address": "Blue gate", "area": "Westfield"}}, key=key)
    od = o.get("order", {})
    chk("order accepted: 2 × D320 + D95 + delivery", o["_status"] == 201 and od["subtotal"] == 735 and od["total"] == 735 + zfee, o)
    again = call("/api/reseller/v1/orders", {"reference": "SK-1001", "items": [{"product_id": A, "qty": 2}],
        "customer": {"name": "Awa Njie", "phone": "+2207012345"}, "delivery": {"zone_id": zone["id"]}}, key=key)
    chk("the same reference again returns the first order", again["_status"] == 200 and again.get("duplicate") and again["order"]["order_number"] == od["order_number"])
    chk("stock taken once", stock(tok, A) == 18 and stock(tok, B) == 49, (stock(tok, A), stock(tok, B)))
    oos = call("/api/reseller/v1/orders", {"reference": "SK-1002", "items": [{"product_id": A, "qty": 99}],
        "customer": {"name": "X", "phone": "1"}, "delivery": {"zone_id": zone["id"]}}, key=key)
    chk("out of stock: 409, nothing ordered", oos["_status"] == 409 and oos.get("code") == "out_of_stock" and stock(tok, A) == 18, oos)
    chk("no location: refused", call("/api/reseller/v1/orders", {"reference": "SK-1003", "items": [{"product_id": A, "qty": 1}],
        "customer": {"name": "X", "phone": "1"}}, key=key)["_status"] == 400)

    row = order_row(tok, od["order_number"])
    chk("in the admin: a reseller order, on account, nothing to collect", row["channel"] == "reseller" and row["reseller_name"] == "Sandikart"
        and row["reseller_ref"] == "SK-1001" and row["payment_method"] == "account", (row["channel"], row.get("reseller_name"), row["payment_method"]))
    itok = call("/api/investor/login", {"phone": "2207770011", "password": "pass1"})["token"]
    inv = call("/api/investor/dashboard", inv=itok)["totals"]
    chk("the investor earns on the price Sandikart pays (2 × (320 − 200) × 50%)", inv["revenue"] == 640 and inv["profit"] == 120, inv)
    chk("staff can't edit a reseller order's items", call(f"/api/admin/orders/{row['id']}/items", {"items": [{"id": A, "qty": 3}]}, tok, "PUT")["_status"] == 400)

    # ---- updates to Sandikart's site
    HOOKS.clear()
    call(f"/api/admin/orders/{row['id']}", {"status": "confirmed"}, tok, "PATCH"); time.sleep(1.5)
    hk = [json.loads(b) for h, b in HOOKS]
    chk("confirming tells Sandikart's site", any(x["order"]["status"] == "confirmed" and x["order"]["reference"] == "SK-1001" for x in hk), hk[:1])
    chk("…signed with its webhook secret", HOOKS and verified(HOOKS[-1][0], HOOKS[-1][1], secret))
    g = call("/api/reseller/v1/orders/SK-1001", key=key)
    chk("it can look the order up by its reference", g["order"]["status"] == "confirmed" and g["order"]["total"] == 735 + zfee)

    # ---- account and payments
    acc = call("/api/reseller/v1/account", key=key)
    chk("its account: owes the order total", acc["owed"] == 735 + zfee and acc["balance"] == 735 + zfee, acc)
    pay = call(f"/api/admin/resellers/{rs['id']}/payments", {"amount": 500, "method": "wave"}, tok)
    chk("staff record a payment; the balance drops", pay["balance"] == 235 + zfee, pay)

    # ---- cancel
    o2 = call("/api/reseller/v1/orders", {"reference": "SK-1004", "items": [{"product_id": A, "qty": 1}],
        "customer": {"name": "Musa", "phone": "7000000"}, "delivery": {"zone_id": zone["id"]}}, key=key)["order"]
    c = call("/api/reseller/v1/orders/SK-1004/cancel", {}, key=key)
    chk("it can cancel before the parcel leaves; the stock comes back", c.get("ok") and c["order"]["status"] == "cancelled" and stock(tok, A) == 18, c.get("order", {}).get("status"))
    chk("a cancelled order isn't owed", call("/api/reseller/v1/account", key=key)["owed"] == 735 + zfee)
    call(f"/api/admin/orders/{row['id']}", {"status": "out_for_delivery"}, tok, "PATCH")
    late = call("/api/reseller/v1/orders/SK-1001/cancel", {}, key=key)
    chk("…but not once it has left", late["_status"] == 409 and late.get("code") == "too_late")
    chk("another reseller's order is invisible", call("/api/reseller/v1/orders/" + o2["order_number"], key="jtr_nope")["_status"] == 401)

    # ---- Yobal: the courier collects nothing, and delivered doesn't mark it paid
    call("/api/admin/settings", {"delivery_provider": "yobal", "yobal_mode": "test"}, tok)
    y = call("/api/reseller/v1/orders", {"reference": "SK-1005", "items": [{"product_id": A, "qty": 1}],
        "customer": {"name": "Fatou", "phone": "+2207011111"}, "delivery": {"lat": 13.4446, "lng": -16.6789, "address": "Westfield"}}, key=key)["order"]
    chk("with Yobal on, delivery is Yobal's price", y["delivery"]["provider"] == "yobal" and y["delivery_fee"] > 0, y["delivery"])
    yr = order_row(tok, y["order_number"])
    call(f"/api/admin/orders/{yr['id']}", {"status": "confirmed"}, tok, "PATCH")
    yr = order_row(tok, y["order_number"])
    chk("Yobal courier booked to collect D0", yr["yobal_delivery_id"] and yr["yobal_cod"] == 0, (yr["yobal_delivery_id"], yr["yobal_cod"]))
    for step in ("assigned", "picked_up", "delivered"): call(f"/api/admin/orders/{yr['id']}/yobal", {"action": "event", "step": step}, tok)
    yr = order_row(tok, y["order_number"])
    chk("delivered by Yobal: delivered, still on account (not 'paid')", yr["status"] == "delivered" and yr["payment_status"] != "paid", (yr["status"], yr["payment_status"]))
    yv = call("/api/reseller/v1/orders/SK-1005", key=key)["order"]
    chk("its site sees it delivered", yv["status"] == "delivered")
    call("/api/admin/settings", {"delivery_provider": "own"}, tok)

    # ---- switched off / new key
    nk = call(f"/api/admin/resellers/{rs['id']}/key", {}, tok)
    chk("a new key works and the old one stops", call("/api/reseller/v1/account", key=key)["_status"] == 401 and call("/api/reseller/v1/account", key=nk["api_key"])["_status"] == 200)
    key = nk["api_key"]
    call(f"/api/admin/resellers/{rs['id']}", {"active": False}, tok, "PATCH")
    chk("switched off: its key is refused", call("/api/reseller/v1/products", key=key)["_status"] == 401)
    call(f"/api/admin/resellers/{rs['id']}", {"active": True}, tok, "PATCH")
    gd = urllib.request.urlopen(BASE + "/reseller-api")
    chk("the developer guide is online", gd.status == 200 and b"/orders" in gd.read())

    # ---- the partner stock link (Sandikart books its own Yobal courier; sends only ids + qty)
    def ps(b, k=None): return call("/api/partner/stock", b, key=k or key)
    a0, b0 = stock(tok, A), stock(tok, B)
    bal0 = call("/api/reseller/v1/account", key=key)["owed"]
    chk("partner link: wrong key → 401 'Wrong key'", ps({"ref": "SK-2000", "reason": "sale", "items": [{"id": A, "variant_id": 0, "qty": 1}]}, "jtr_bad") == {"_status": 401, "ok": False, "error": "Wrong key"})
    s1 = ps({"ref": "SK-2000", "reason": "sale", "items": [{"id": A, "variant_id": 0, "qty": 2}, {"id": B, "variant_id": 0, "qty": 1}]})
    chk("sale: 200, stock down, new levels returned", s1["_status"] == 200 and s1["ok"] and stock(tok, A) == a0 - 2 and stock(tok, B) == b0 - 1
        and {"id": A, "variant_id": 0, "stock": a0 - 2} in s1["items"], s1)
    s1b = ps({"ref": "SK-2000", "reason": "sale", "items": [{"id": A, "variant_id": 0, "qty": 2}]})
    chk("same ref + sale again: OK, nothing taken twice", s1b["_status"] == 200 and s1b["ok"] and stock(tok, A) == a0 - 2, s1b)
    pr = order_row(tok, s1["order_number"])
    chk("…recorded as a Sandikart order he collects: 2×320 + 95, no delivery", pr["channel"] == "reseller" and pr["delivery_method"] == "pickup"
        and pr["delivery_provider"] == "reseller" and pr["delivery_fee"] == 0 and pr["total"] == 735 and pr["payment_method"] == "account", (pr["total"], pr["delivery_method"], pr["delivery_provider"]))
    chk("…and on his bill", call("/api/reseller/v1/account", key=key)["owed"] == bal0 + 735)
    big = ps({"ref": "SK-2001", "reason": "sale", "items": [{"id": B, "variant_id": 0, "qty": 1}, {"id": A, "variant_id": 0, "qty": 500}]})
    chk("not enough stock: 409, the whole request refused", big["_status"] == 409 and big["ok"] is False and big["error"].startswith("Not enough stock for Ajwa")
        and stock(tok, B) == b0 - 1, big)
    dup = ps({"ref": "SK-2002", "reason": "sale", "items": [{"id": A, "variant_id": 0, "qty": a0 - 3}, {"id": A, "variant_id": 0, "qty": 2}]})
    chk("the same product twice counts together against stock", dup["_status"] == 409 and stock(tok, A) == a0 - 2, dup)
    chk("unknown product: refused, nothing changed", ps({"ref": "SK-2003", "reason": "sale", "items": [{"id": B, "variant_id": 0, "qty": 1}, {"id": 99999, "variant_id": 0, "qty": 1}]})["_status"] == 400 and stock(tok, B) == b0 - 1)
    chk("bad qty: refused", ps({"ref": "SK-2004", "reason": "sale", "items": [{"id": A, "variant_id": 0, "qty": 0}]})["_status"] == 400)
    chk("cancel with no sale: 404", ps({"ref": "SK-9999", "reason": "cancel", "items": []})["_status"] == 404)
    c1 = ps({"ref": "SK-2000", "reason": "cancel", "items": [{"id": A, "variant_id": 0, "qty": 2}]})
    chk("cancel: stock comes back, off his bill", c1["_status"] == 200 and c1["ok"] and stock(tok, A) == a0 and stock(tok, B) == b0
        and call("/api/reseller/v1/account", key=key)["owed"] == bal0, c1)
    c2 = ps({"ref": "SK-2000", "reason": "cancel", "items": [{"id": A, "variant_id": 0, "qty": 2}]})
    chk("cancel again: OK, nothing added twice", c2["_status"] == 200 and stock(tok, A) == a0)
    s3 = ps({"ref": "SK-2005", "reason": "sale", "items": [{"id": A, "variant_id": 0, "qty": 1}]})
    call(f"/api/admin/orders/{order_row(tok, s3['order_number'])['id']}", {"status": "delivered"}, tok, "PATCH")
    chk("cancel after it was collected: 409, stock unchanged", ps({"ref": "SK-2005", "reason": "cancel", "items": []})["_status"] == 409 and stock(tok, A) == a0 - 1)

    # ---- the admin screen
    with sync_playwright() as pw:
        br = pw.chromium.launch(**({'executable_path': CHROME} if CHROME else {}))
        pg = br.new_page(viewport={"width": 1280, "height": 900}); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("dialog", lambda d: d.accept())
        pg.goto(BASE + "/admin", wait_until="networkidle"); pg.evaluate(f"sessionStorage.setItem('jt_token','{tok}')")
        pg.reload(wait_until="networkidle"); pg.wait_for_timeout(1500)
        pg.evaluate("document.querySelector('.navbtn[data-view=resellers]').click()"); pg.wait_for_timeout(900)
        txt = pg.inner_text("#rsList")
        chk("Resellers page shows Sandikart and what it owes", "Sandikart" in txt and "20% off" in txt, txt[:160].replace("\n", " | "))
        pg.click(f"[data-rs-stmt='{rs['id']}']"); pg.wait_for_timeout(800)
        st = pg.inner_text(f"#rsMore{rs['id']}")
        chk("Statement lists its orders and payment", "SK-1001" in st and "they owe" in st.lower(), st[:120].replace("\n", " | "))
        pg.screenshot(path=SHOT + "/reseller_page.png", full_page=False)
        pg.click("[data-subtabs=resellers] [data-sub=add]"); pg.fill("#rs_name", "Test Shop"); pg.fill("#rs_pct", "15"); pg.click("#rs_add"); pg.wait_for_timeout(1000)
        chk("adding one shows the key to hand over, once", pg.is_visible("#rsKeys") and pg.input_value("#rsk_key").startswith("jtr_"))
        pg.screenshot(path=SHOT + "/reseller_keys.png")
        pg.evaluate("document.querySelector('.navbtn[data-view=orders]').click()"); pg.wait_for_timeout(1000)
        chk("orders show the reseller and its reference", "Sandikart · SK-1001" in pg.inner_text("#ordList"))
        chk("no page errors", not errs, errs[:3])
        br.close()
finally:
    srv.kill(); hsrv.shutdown()
print("\nALL PASS" if not fails else f"\n{len(fails)} FAILED: {fails}")
raise SystemExit(1 if fails else 0)
