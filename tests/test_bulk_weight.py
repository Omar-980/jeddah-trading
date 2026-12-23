"""Bulk stock by weight: one bag of black seed feeds every size (100g, 500g, 1kg).
Sales take their weight off the bag, cancels/edits/corrections put it back, two sizes can't
oversell the same bag, and two investors share the bag: sales go to the stake in the size that
was sold first, then spill over to the other stake by weight — each stake counting in its own
unit, so the investor sees it the way they always did."""
import os as _os, pathlib as _pl
REPO = _os.environ.get("JT_REPO") or str(_pl.Path(__file__).resolve().parents[1])
SHOT = str(_pl.Path(__file__).resolve().parent / "_out"); _os.makedirs(SHOT, exist_ok=True)
CHROME = _os.environ.get("PW_CHROMIUM") or None
import os, json, time, tempfile, shutil, subprocess, urllib.request
from playwright.sync_api import sync_playwright
PORT = 4631
BASE = f"http://127.0.0.1:{PORT}"; DATA = tempfile.mkdtemp(prefix="jt_bulk_")
subprocess.run(["pkill", "-9", "-f", "[n]ode server.js"], capture_output=True); time.sleep(1)
srv = subprocess.Popen(["node", "server.js"], cwd=REPO, env=dict(os.environ, DATA_DIR=DATA, PORT=str(PORT)),
                       stdout=subprocess.PIPE, stderr=subprocess.STDOUT); time.sleep(4)
def api(p, b=None, t=None, m=None, hdr=None):
    r = urllib.request.Request(BASE + p, data=json.dumps(b).encode() if b is not None else None,
        headers={"Content-Type": "application/json", **({"Authorization": "Bearer " + t} if t else {}), **(hdr or {})},
        method=m or ("POST" if b is not None else "GET"))
    try: return json.loads(urllib.request.urlopen(r).read())
    except urllib.error.HTTPError as e: return {"_status": e.code, **json.loads(e.read() or b"{}")}
fails = []
def chk(l, ok, x=""):
    print(("  PASS  " if ok else "  FAIL  ") + l + (("  -> " + str(x)) if x else ""))
    if not ok: fails.append(l)
def eq(a, b): return abs(float(a) - float(b)) < 0.001
try:
    tok = api("/api/admin/login", {"username": "owner", "password": "jeddah2026"})["token"]
    api("/api/admin/settings", {"free_delivery_over": "99999"}, tok)
    P = api("/api/admin/products", {"name_en": "Black Seeds", "cat": "herbs", "price": 150, "cost": 40, "stock": 0, "is_active": 1}, tok)["id"]
    sizes = [{"label_en": "100g", "price": 150, "pack_g": 100, "stock": 7}, {"label_en": "500g", "price": 400, "pack_g": 500, "stock": 3},
             {"label_en": "1kg", "price": 600, "pack_g": 1000, "stock": 2}]
    bad = api(f"/api/admin/products/{P}/variants", {"sizes": [{"label_en": "100g", "price": 150}], "bulk": {"on": True}}, tok, "PUT")
    chk("bulk needs a weight on every size", bad.get("_status") == 400, bad)
    # first save it the old way (per-size counts 7/3/2), then switch bulk on
    vs = api(f"/api/admin/products/{P}/variants", {"sizes": sizes}, tok, "PUT")["variants"]
    V = {v["label_en"]: v["id"] for v in vs}
    on = [{**s, "id": V[s["label_en"]], "cost": 0} for s in sizes]
    r = api(f"/api/admin/products/{P}/variants", {"sizes": on, "bulk": {"on": True, "unit": "kg", "min_g": 5000, "cost": 400}}, tok, "PUT")
    cost = {v["label_en"]: v["cost"] for v in r["variants"]}
    chk("size cost fills itself from the cost per kg (40 / 200 / 400)", cost == {"100g": 40, "500g": 200, "1kg": 400}, cost)
    chk("switched on with no weight yet: nothing to sell", all(v["stock"] == 0 for v in r["variants"]), [v["stock"] for v in r["variants"]])
    r = api(f"/api/admin/products/{P}/bulk", {"mode": "set", "kg": 10}, tok)
    st = {v["label_en"]: v["stock"] for v in r["variants"]}
    chk("10 kg in the bag = 100 × 100g, 20 × 500g, 10 × 1kg", r["g"] == 10000 and st == {"100g": 100, "500g": 20, "1kg": 10}, (r.get("g"), st))
    pub = next(p for p in api("/api/products")["products"] if p["id"] == P)
    chk("customers never see the weight", "bulk" not in pub and "bulk_g" not in json.dumps(pub))

    # two investors share the bag: A funds the 100g packs (30 packs = 3 kg), B the 1kg packs (7 = 7 kg)
    A = api("/api/admin/investors", {"name": "Investor A", "phone": "2207770011", "password": "pass1"}, tok)["id"]
    B = api("/api/admin/investors", {"name": "Investor B", "phone": "2207770022", "password": "pass2"}, tok)["id"]
    api("/api/admin/investments", {"investor_id": A, "product_id": P, "variant_id": V["100g"], "qty_funded": 30, "cost_per_unit": 40, "investor_pct": 50}, tok)
    api("/api/admin/investments", {"investor_id": B, "product_id": P, "variant_id": V["1kg"], "qty_funded": 7, "cost_per_unit": 400, "investor_pct": 50}, tok)
    def stakes():
        rows = api("/api/admin/investments", t=tok)["investments"]
        return {("A" if i["investor_id"] == A else "B"): i for i in rows}
    def order(items):
        return api("/api/orders", {"customer_name": "Awa", "customer_phone": "2207001122", "delivery_method": "pickup", "items": items})
    def bag(): return api("/api/admin/products", t=tok)["products"][0]["bulk"]["g"] if False else next(p for p in api("/api/admin/products", t=tok)["products"] if p["id"] == P)["bulk"]["g"]

    order([{"id": P, "variant_id": V["1kg"], "qty": 2}])
    s = stakes()
    chk("2 × 1kg: goes to B (its size), 2 of 7", s["B"]["qty_sold"] == 2 and s["A"]["qty_sold"] == 0 and bag() == 8000, (s["B"]["qty_sold"], s["A"]["qty_sold"], bag()))
    order([{"id": P, "variant_id": V["1kg"], "qty": 5}])
    s = stakes()
    chk("5 more × 1kg: B's 7 kg are sold, B finished", s["B"]["qty_sold"] == 7 and s["B"]["status"] == "completed", (s["B"]["qty_sold"], s["B"]["status"]))
    order([{"id": P, "variant_id": V["1kg"], "qty": 1}])
    s = stakes()
    chk("1kg after B finished spills into A: A sees it as 10 packs", eq(s["A"]["qty_sold"], 10), s["A"]["qty_sold"])
    chk("…at that sale's real money: D600 − 10 × D40 = D200, A's half D100", eq(s["A"]["revenue"], 600) and eq(s["A"]["investor_profit"], 100), (s["A"]["revenue"], s["A"]["investor_profit"]))
    o4 = order([{"id": P, "variant_id": V["500g"], "qty": 3}])
    s = stakes()
    chk("3 × 500g: 1.5 kg more off A's share = 25 packs", eq(s["A"]["qty_sold"], 25) and bag() == 500, (s["A"]["qty_sold"], bag()))
    chk("shop: 500g left in the bag = 5 × 100g, 1 × 500g, 0 × 1kg",
        {v["label_en"]: v["stock"] for v in next(p for p in api("/api/admin/products", t=tok)["products"] if p["id"] == P)["variants"]} == {"100g": 5, "500g": 1, "1kg": 0})

    oid = next(o["id"] for o in api("/api/admin/orders", t=tok)["orders"] if o["order_number"] == o4["order_number"])
    api(f"/api/admin/orders/{oid}", {"status": "cancelled"}, tok, "PATCH")
    s = stakes()
    chk("cancel the 3 × 500g: 1.5 kg back in the bag, A back to 10 packs", bag() == 2000 and eq(s["A"]["qty_sold"], 10), (bag(), s["A"]["qty_sold"]))

    # order edit: a new order of 1 × 500g edited to 2 × 500g takes 0.5 kg more
    o5 = order([{"id": P, "variant_id": V["500g"], "qty": 1}])
    oid5 = next(o["id"] for o in api("/api/admin/orders", t=tok)["orders"] if o["order_number"] == o5["order_number"])
    chk("order 1 × 500g: bag 1.5 kg", bag() == 1500, bag())
    e = api(f"/api/admin/orders/{oid5}/items", {"items": [{"id": P, "variant_id": V["500g"], "qty": 2}], "note": "two"}, tok, "PUT")
    chk("edit to 2 × 500g: bag 1 kg", bag() == 1000, (bag(), e))
    s = stakes()
    chk("…and A's share follows the edit (10 + 10 = 20 packs)", eq(s["A"]["qty_sold"], 20), s["A"]["qty_sold"])

    # two sizes can't oversell one bag (reseller + partner link)
    rs = api("/api/admin/resellers", {"name": "Sandikart", "discount_pct": 0, "phone": "7001234"}, tok)
    key = rs.get("api_key", "")
    over = api("/api/partner/stock", {"ref": "S-1", "reason": "sale", "items": [{"id": P, "variant_id": V["1kg"], "qty": 1}, {"id": P, "variant_id": V["500g"], "qty": 1}]}, hdr={"Authorization": "Bearer " + key})
    chk("partner: 1kg + 500g from a 1 kg bag is refused (each alone would fit)", over.get("_status") == 409, over)
    ok = api("/api/partner/stock", {"ref": "S-2", "reason": "sale", "items": [{"id": P, "variant_id": V["500g"], "qty": 1}, {"id": P, "variant_id": V["100g"], "qty": 5}]}, hdr={"Authorization": "Bearer " + key})
    chk("partner: 500g + 5 × 100g = exactly the last 1 kg", ok.get("ok") and bag() == 0, (ok, bag()))
    sold_out = order([{"id": P, "variant_id": V["100g"], "qty": 1}])
    s = stakes()
    chk("A's 3 kg are now all sold → A finished", eq(s["A"]["qty_sold"], 30) and s["A"]["status"] == "completed", (s["A"]["qty_sold"], s["A"]["status"]))
    cancel = api("/api/partner/stock", {"ref": "S-2", "reason": "cancel"}, hdr={"Authorization": "Bearer " + key})
    chk("partner cancel puts the 1 kg back", bag() >= 900, (cancel, bag()))

    # stock corrections
    g0 = bag()
    r = api(f"/api/admin/variants/{V['500g']}/adjust", {"qty": -1, "reason": "damaged", "note": "torn bag"}, tok)
    chk("correct stock: remove 1 × 500g damaged = 0.5 kg off", bag() == g0 - 500, (g0, bag()))
    r = api(f"/api/admin/products/{P}/bulk", {"kg": 100, "note": "2 bags × 50 kg"}, tok)
    chk("a delivery of 2 bags × 50 kg adds 100 kg", r["g"] == g0 - 500 + 100000, r.get("g"))
    mv = api(f"/api/admin/stock-moves?product={P}", t=tok)["moves"]
    chk("stock history records the weight", any(m.get("grams") == 100000 for m in mv) and any(m.get("grams") == -500 for m in mv),
        [(m.get("reason"), m.get("grams")) for m in mv[:5]])

    # low stock in kg
    api(f"/api/admin/products/{P}/bulk", {"mode": "set", "kg": 4}, tok)
    dash = api("/api/admin/stats", t=tok)
    low = [i for i in dash.get("lowStockItems", []) if i["name_en"] == "Black Seeds"]
    chk("low-stock alert in kg (4 kg, min 5 kg)", low and low[0]["stock"] == "4 kg" and low[0]["min"] == "5 kg", low or list(dash.keys())[:12])

    # switching bulk off brings the old per-size counts back
    off = api(f"/api/admin/products/{P}/variants", {"sizes": [{**s_, "id": V[s_["label_en"]]} for s_ in sizes if True] and
              [{"id": V[x["label_en"]], "label_en": x["label_en"], "price": x["price"], "pack_g": x["pack_g"]} for x in sizes], "bulk": {"on": False}}, tok, "PUT")
    st = {v["label_en"]: v["stock"] for v in off["variants"]}
    chk("switched off: the old counts 7 / 3 / 2 are back", st == {"100g": 7, "500g": 3, "1kg": 2}, st)

    # investor portal shows the stake in its own unit — packs of 100g, as before
    li = api("/api/investor/login", {"phone": "2207770011", "password": "pass1"})
    itok = li.get("token")
    dash = api("/api/investor/dashboard", hdr={"x-investor-token": itok or ""})
    inv = (dash.get("investments") or [{}])[0]
    chk("investor A's portal: Black Seeds 100g, 20 of 30 packs sold", inv.get("product_name") == "Black Seeds 100g" and inv.get("qty_funded") == 30 and eq(inv.get("qty_sold", -1), 20),
        {k: inv.get(k) for k in ("product_name", "qty_funded", "qty_sold")} or li)

    # ---- the product form ----
    api(f"/api/admin/products/{P}/variants", {"sizes": [{"id": V[x["label_en"]], "label_en": x["label_en"], "price": x["price"], "pack_g": x["pack_g"]} for x in sizes],
        "bulk": {"on": True, "unit": "kg", "min_g": 5000, "cost": 400}}, tok, "PUT")
    api(f"/api/admin/products/{P}/bulk", {"mode": "set", "kg": 2450}, tok)
    with sync_playwright() as pw:
        br = pw.chromium.launch(**({'executable_path': CHROME} if CHROME else {}))
        errs = []
        for W in (1280, 900, 390):
            pg = br.new_page(viewport={"width": W, "height": 900})
            pg.on("pageerror", lambda e: errs.append(str(e)))
            pg.goto(f"{BASE}/admin", wait_until="networkidle")
            pg.fill("#user", "owner"); pg.fill("#pw", "jeddah2026"); pg.press("#pw", "Enter"); pg.wait_for_timeout(2500)
            pg.evaluate("location.hash='#products/list'"); pg.wait_for_timeout(800)
            if W == 1280:
                chk("product list shows the weight", "2,450 kg" in pg.inner_text("#prodRows"), pg.inner_text("#prodRows")[:200])
            pg.click(f'[data-edit="{P}"]'); pg.wait_for_timeout(700)
            kg = "2,450" if W == 1280 else "2,550"          # the 1280 run saves a 100 kg delivery
            chk(f"{W}px: form shows the bulk stock", kg + " kg" in pg.inner_text("#p_bulkBox"))
            chk(f"{W}px: each size shows what can be sold", f"{int(kg.replace(',', '')) * 10:,} packs" in pg.inner_text("#p_sizeRows") and kg + " packs" in pg.inner_text("#p_sizeRows"))
            chk(f"{W}px: the form fits the screen", pg.evaluate("document.documentElement.scrollWidth<=innerWidth+1"))
            pg.locator("#p_bulkBox").scroll_into_view_if_needed()
            if W == 1280:
                pg.fill('[data-bk="bags"]', "2"); pg.fill('[data-bk="per"]', "50")
                chk("delivery note: + 100 kg on save", "+ 100 kg will be added" in pg.inner_text("#p_bulkAddNote"), pg.inner_text("#p_bulkAddNote"))
                pg.wait_for_timeout(200)
                pg.screenshot(path=f"{SHOT}/bulk_form_{W}.png")
                pg.locator('#prodForm button[type="submit"], #prodModal button[type="submit"]').first.click(); pg.wait_for_timeout(1500)
                chk("saved: 2,550 kg in the bag", bag() == 2550000, bag())
            else:
                pg.screenshot(path=f"{SHOT}/bulk_form_{W}.png")
            pg.close()
        chk("no page errors", not errs, errs[:3])
        br.close()
finally:
    srv.terminate()
    try: srv.wait(timeout=5)
    except Exception: srv.kill()
    shutil.rmtree(DATA, ignore_errors=True)
print()
print("FAIL — " + "; ".join(fails) if fails else "ALL PASS")
