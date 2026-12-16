"""Promo prices: one admin table to set a promo price on any product or size, with an end date.
The shop shows the old price crossed out, orders are charged the promo price, the promo switches
off by itself after its end date, and "End promotion now" puts normal prices back."""
import os as _os, pathlib as _pl
REPO = _os.environ.get("JT_REPO") or str(_pl.Path(__file__).resolve().parents[1])
SHOT = str(_pl.Path(__file__).resolve().parent / "_out"); _os.makedirs(SHOT, exist_ok=True)
CHROME = _os.environ.get("PW_CHROMIUM") or None
import os, json, time, tempfile, shutil, subprocess, urllib.request, datetime
from playwright.sync_api import sync_playwright
PORT = 4629
BASE = f"http://127.0.0.1:{PORT}"; DATA = tempfile.mkdtemp(prefix="jt_promo_")
subprocess.run(["pkill", "-9", "-f", "[n]ode server.js"], capture_output=True); time.sleep(1)
def boot():
    return subprocess.Popen(["node", "server.js"], cwd=REPO, env=dict(os.environ, DATA_DIR=DATA, PORT=str(PORT)),
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
srv = boot(); time.sleep(4)
def api(p, b=None, t=None, m=None):
    r = urllib.request.Request(BASE + p, data=json.dumps(b).encode() if b is not None else None,
        headers={"Content-Type": "application/json", **({"Authorization": "Bearer " + t} if t else {})},
        method=m or ("POST" if b is not None else "GET"))
    try: return json.loads(urllib.request.urlopen(r).read())
    except urllib.error.HTTPError as e: return {"_status": e.code, **json.loads(e.read() or b"{}")}
fails = []
def chk(l, ok, x=""):
    print(("  PASS  " if ok else "  FAIL  ") + l + (("  -> " + str(x)) if x else ""))
    if not ok: fails.append(l)
def shop(pid): return next(p for p in api("/api/products")["products"] if p["id"] == pid)
def row(d, pid, vid=0): return next(r for r in d["rows"] if r["pid"] == pid and r["vid"] == vid)
future = (datetime.date.today() + datetime.timedelta(days=10)).isoformat()
try:
    tok = api("/api/admin/login", {"username": "owner", "password": "jeddah2026"})["token"]
    api("/api/admin/settings", {"free_delivery_over": "99999"}, tok)
    chai = api("/api/admin/products", {"name_en": "Chai Seeds", "cat": "herbs", "price": 200, "cost": 90, "stock": 50, "is_active": 1}, tok)["id"]
    sesame = api("/api/admin/products", {"name_en": "Sesame Seeds", "cat": "herbs", "price": 150, "cost": 60, "stock": 50, "is_active": 1}, tok)["id"]
    api(f"/api/admin/products/{chai}/variants", {"sizes": [{"label_en": "70g", "price": 200, "stock": 30}, {"label_en": "1kg", "price": 1000, "stock": 5}]}, tok, "PUT")
    d = api("/api/admin/promo", t=tok)
    v70 = row(d, chai, next(r["vid"] for r in d["rows"] if r["pid"] == chai and r["size"] == "70g"))["vid"]
    v1k = next(r["vid"] for r in d["rows"] if r["pid"] == chai and r["size"] == "1kg")
    chk("promo table lists each size, and plain products once", row(d, sesame)["price"] == 150 and row(d, chai, v1k)["price"] == 1000)

    # --- rules ---
    bad = api("/api/admin/promo", {"until": future, "items": [{"pid": sesame, "vid": 0, "price": 150, "promo": 150}]}, tok)
    chk("a promo price must be lower than the normal price", bad.get("_status") == 400, bad)
    past = api("/api/admin/promo", {"until": "2020-01-01", "items": [{"pid": sesame, "vid": 0, "price": 150, "promo": 100}]}, tok)
    chk("an end date in the past is refused", past.get("_status") == 400, past)
    cashier = api("/api/admin/users", {"username": "cash1", "password": "cashier123", "role": "cashier", "perms": ["pos"]}, tok)
    ctok = api("/api/admin/login", {"username": "cash1", "password": "cashier123"}).get("token")
    if ctok:
        no = api("/api/admin/promo", {"until": future, "items": [{"pid": sesame, "vid": 0, "price": 150, "promo": 1}]}, ctok)
        chk("staff without the products permission can't change prices", no.get("_status") == 403, no)

    # --- the flyer: Chai 70g 200→150, Sesame normal price raised to 200 with promo 150 ---
    d = api("/api/admin/promo", {"until": future, "items": [{"pid": chai, "vid": v70, "price": 200, "promo": 150},
                                                            {"pid": sesame, "vid": 0, "price": 200, "promo": 150}]}, tok)
    chk("saved: end date comes back as the last promo day", d.get("until") == future, d.get("until"))
    chk("saved: both rows live", row(d, chai, v70)["live"] and row(d, sesame)["live"])
    s = shop(sesame); c = shop(chai)
    chk("shop: sesame D200 crossed out, D150 promo", s["price"] == 200 and s["sale"] == 150, (s["price"], s["sale"]))
    sz = {v["label_en"]: v for v in c["variants"]}
    chk("shop: only the 70g size is on promo, 1kg stays D1000", sz["70g"]["sale"] == 150 and sz["1kg"]["sale"] is None and sz["1kg"]["price"] == 1000)
    o = api("/api/orders", {"customer_name": "Awa", "customer_phone": "2207001122", "delivery_method": "pickup",
                            "items": [{"id": chai, "variant_id": v70, "qty": 2}, {"id": sesame, "qty": 1}]})
    chk("an order is charged the promo prices (2×150 + 150)", o.get("total") == 450, o)

    # --- automatic end: pretend the end time has passed ---
    srv.terminate(); srv.wait(timeout=10)
    subprocess.run(["node", "-e", "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(process.argv[1]);"
                    "db.exec(\"UPDATE products SET promo_until='2020-01-01 00:00:00' WHERE promo_until<>''\");"
                    "db.exec(\"UPDATE product_variants SET promo_until='2020-01-01 00:00:00' WHERE promo_until<>''\");",
                    os.path.join(DATA, "store.db")], check=True)
    srv = boot(); time.sleep(4)
    s = shop(sesame); sz = {v["label_en"]: v for v in shop(chai)["variants"]}
    chk("after the end date: normal prices are back by themselves", s["sale"] is None and s["price"] == 200 and sz["70g"]["sale"] is None, (s["sale"], sz["70g"]["sale"]))
    o2 = api("/api/orders", {"customer_name": "Awa", "customer_phone": "2207001122", "delivery_method": "pickup", "items": [{"id": sesame, "qty": 1}]})
    chk("after the end date: orders pay the normal price", o2.get("total") == 200, o2)
    d = api("/api/admin/promo", t=tok)
    chk("expired promo prices are cleared from the table", row(d, sesame)["promo"] == 0 and row(d, chai, v70)["promo"] == 0)

    # --- end now ---
    api("/api/admin/promo", {"until": future, "items": [{"pid": sesame, "vid": 0, "price": 200, "promo": 150}]}, tok)
    chk("promo back on", shop(sesame)["sale"] == 150)
    api("/api/admin/promo/end", {}, tok)
    chk("End promotion now: normal price straight away", shop(sesame)["sale"] is None)

    # --- the admin screen ---
    api("/api/admin/promo", {"until": future, "items": [{"pid": sesame, "vid": 0, "price": 200, "promo": 150}]}, tok)
    with sync_playwright() as pw:
        br = pw.chromium.launch(**({'executable_path': CHROME} if CHROME else {}))
        pg = br.new_page(viewport={"width": 1280, "height": 900}); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("dialog", lambda dlg: dlg.accept())
        pg.goto(f"{BASE}/admin", wait_until="networkidle")
        pg.fill("#user", "owner"); pg.fill("#pw", "jeddah2026"); pg.press("#pw", "Enter"); pg.wait_for_timeout(2500)
        pg.evaluate("location.hash='#products/promo'"); pg.wait_for_timeout(1200)
        chk("admin: Promo prices tab lists the products", pg.locator("#promoRows tr[data-k]").count() >= 3, pg.locator("#promoRows tr[data-k]").count())
        chk("admin: end date filled in", pg.input_value("#promoUntil") == future, pg.input_value("#promoUntil"))
        chk("admin: says what is running", "on promo now" in pg.inner_text("#promoNote"), pg.inner_text("#promoNote"))
        # tick Chai 70g and 1kg, take D50 off, untick 1kg by clearing it, save
        pg.fill("#promoSearch", "chai"); pg.wait_for_timeout(200)
        pg.check("#promoAll"); pg.click("#promoApplyOff"); pg.wait_for_timeout(200)
        vals = pg.eval_on_selector_all("#promoRows .promoVal", "els=>els.map(e=>e.value)")
        chk("admin: D50 off fills 150 and 950", sorted(vals) == ["150", "950"], vals)
        pg.locator(f'#promoRows tr[data-k="{chai}:{v1k}"] .promoVal').fill("")
        pg.click("#promoSave"); pg.wait_for_timeout(1200)
        sz = {v["label_en"]: v for v in shop(chai)["variants"]}
        chk("admin: saved Chai 70g at D150, 1kg untouched", sz["70g"]["sale"] == 150 and sz["1kg"]["sale"] is None, (sz["70g"]["sale"], sz["1kg"]["sale"]))
        pg.screenshot(path=f"{SHOT}/promo_admin.png", full_page=True)
        # the shop card shows the crossed-out price
        sp = br.new_page(viewport={"width": 1280, "height": 900})
        sp.goto(f"{BASE}/#/product/{sesame}", wait_until="networkidle"); sp.wait_for_timeout(1500)
        html = sp.content()
        chk("shop: the promo price shows", "D150" in html and "D200" in html)
        # phone layout of the admin table: no sideways page scroll
        ph = br.new_page(viewport={"width": 390, "height": 800})
        ph.goto(f"{BASE}/admin", wait_until="networkidle")
        ph.fill("#user", "owner"); ph.fill("#pw", "jeddah2026"); ph.press("#pw", "Enter"); ph.wait_for_timeout(2500)
        ph.evaluate("location.hash='#products/promo'"); ph.wait_for_timeout(1200)
        chk("phone: promo page fits the screen", ph.evaluate("document.documentElement.scrollWidth<=innerWidth+1"))
        chk("no page errors", not errs, errs[:3])
        br.close()
finally:
    srv.terminate()
    try: srv.wait(timeout=5)
    except Exception: srv.kill()
    shutil.rmtree(DATA, ignore_errors=True)
print()
print("FAIL — " + "; ".join(fails) if fails else "ALL PASS")
