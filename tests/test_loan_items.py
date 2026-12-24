"""Goods loans with many products: one loan holds several products and sizes, recorded in one
save. Stock moves per line (bulk sizes by weight), goods can come back a few at a time, and
deleting, merging, investor loans and the investor portal all understand it."""
import os as _os, pathlib as _pl
REPO = _os.environ.get("JT_REPO") or str(_pl.Path(__file__).resolve().parents[1])
SHOT = str(_pl.Path(__file__).resolve().parent / "_out"); _os.makedirs(SHOT, exist_ok=True)
CHROME = _os.environ.get("PW_CHROMIUM") or None
import os, json, time, tempfile, shutil, subprocess, urllib.request
from playwright.sync_api import sync_playwright
PORT = 4643
BASE = f"http://127.0.0.1:{PORT}"; DATA = tempfile.mkdtemp(prefix="jt_loanitems_")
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
    A = api("/api/admin/products", {"name_en": "Dates", "cat": "food", "price": 100, "cost": 50, "stock": 20, "is_active": 1}, tok)["id"]
    B = api("/api/admin/products", {"name_en": "Honey", "cat": "food", "price": 150, "cost": 60, "stock": 0, "is_active": 1}, tok)["id"]
    vs = api(f"/api/admin/products/{B}/variants", {"sizes": [{"label_en": "250g", "price": 150, "stock": 10}, {"label_en": "1kg", "price": 500, "stock": 5}]}, tok, "PUT")["variants"]
    HB = {v["label_en"]: v["id"] for v in vs}
    C = api("/api/admin/products", {"name_en": "Black Seeds", "cat": "herbs", "price": 150, "cost": 40, "stock": 0, "is_active": 1}, tok)["id"]
    cv = api(f"/api/admin/products/{C}/variants", {"sizes": [{"label_en": "100g", "price": 150, "pack_g": 100}, {"label_en": "1kg", "price": 600, "pack_g": 1000}],
              "bulk": {"on": True, "unit": "kg", "cost": 400}}, tok, "PUT")["variants"]
    CB = {v["label_en"]: v["id"] for v in cv}
    api(f"/api/admin/products/{C}/bulk", {"mode": "set", "kg": 1.5}, tok)

    def prods(): return {p["id"]: p for p in api("/api/admin/products", t=tok)["products"]}
    def st(pid, label=None):
        p = prods()[pid]
        return p["stock"] if not label else next(v["stock"] for v in p["variants"] if v["label_en"] == label)
    def bag(): return prods()[C]["bulk"]["g"]
    def loans(): return {l["id"]: l for l in api("/api/admin/loans", t=tok)["loans"]}
    def loan(items, **kw): return api("/api/admin/loans", {"direction": "given", "kind": "product", "party_name": "Modou Bah", "items": items, **kw}, tok)

    r = loan([{"product_id": B, "qty": 1}])
    chk("a product with sizes needs its size", r.get("_status") == 400 and "size" in r.get("error", ""), r)
    r = loan([{"product_id": A, "qty": 3}, {"product_id": B, "variant_id": HB["1kg"], "qty": 6}])
    chk("too many of one line: nothing recorded, nothing moved", r.get("_status") == 400 and st(A) == 20 and not loans(), r)
    r = loan([{"product_id": C, "variant_id": CB["1kg"], "qty": 1}, {"product_id": C, "variant_id": CB["100g"], "qty": 6}])
    chk("two sizes of one 1.5 kg bag can't take 1.6 kg", r.get("_status") == 400 and bag() == 1500, r)

    r = loan([{"product_id": A, "qty": 3}, {"product_id": B, "variant_id": HB["1kg"], "qty": 2},
              {"product_id": B, "variant_id": HB["250g"], "qty": 4, "unit_price": 120}, {"product_id": C, "variant_id": CB["100g"], "qty": 5}])
    L1 = r["id"]
    l = loans()[L1]
    chk("one loan, 4 products: 3×100 + 2×500 + 4×120 + 5×150 = D2,530", eq(l["amount"], 2530) and l["has_items"] == 1 and l["products"] == 4, (l["amount"], l.get("products")))
    chk("what it says: every product and size", l["what"] == "Dates ×3 · Honey 1kg ×2 · Honey 250g ×4 · Black Seeds 100g ×5", l["what"])
    chk("stock off every line (Dates 17, 1kg 3, 250g 6, bag 1 kg)", st(A) == 17 and st(B, "1kg") == 3 and st(B, "250g") == 6 and bag() == 1000,
        (st(A), st(B, "1kg"), st(B, "250g"), bag()))
    led = [m for m in api("/api/admin/stock-moves", t=tok).get("moves", [])] if False else None

    it = {i["label"]: i["id"] for i in l["items"]}
    r = api(f"/api/admin/loans/{L1}/settle", {"mode": "returned", "returns": [{"item_id": it["Dates"], "qty": 4}]}, tok)
    chk("can't bring back more than is out", r.get("_status") == 400, r)
    r = api(f"/api/admin/loans/{L1}/settle", {"mode": "returned", "returns": [{"item_id": it["Honey 1kg"], "qty": 2}, {"item_id": it["Dates"], "qty": 1}]}, tok)
    l = loans()[L1]
    chk("some back: loan drops by D1,100 to D1,430, still active", r.get("status") == "active" and eq(l["amount"], 1430), (r, l["amount"]))
    chk("…stock back on the shelf (Dates 18, 1kg 5)", st(A) == 18 and st(B, "1kg") == 5)
    chk("…'what' shows only what is still out", l["what"] == "Dates ×2 · Honey 250g ×4 · Black Seeds 100g ×5", l["what"])
    r = api(f"/api/admin/loans/{L1}", {"qty_adjust": 2}, tok, "PATCH")
    chk("no single 'more items' change on a many-product loan", r.get("_status") == 400, r)
    api(f"/api/admin/loans/{L1}/settle", {"mode": "cash", "amount": 1000}, tok)
    r = api(f"/api/admin/loans/{L1}/settle", {"mode": "returned", "returns": [{"item_id": it["Black Seeds 100g"], "qty": 5}]}, tok)
    chk("can't return below what is already paid (D1,000 paid, D1,430 − D750)", r.get("_status") == 400, r)
    r = api(f"/api/admin/loans/{L1}/settle", {"mode": "returned"}, tok)
    chk("everything else back: loan closes as returned", r.get("status") == "returned" and st(A) == 20 and st(B, "250g") == 10 and bag() == 1500,
        (r, st(A), st(B, "250g"), bag()))

    # deleting a mistake puts everything back
    L2 = loan([{"product_id": A, "qty": 5}, {"product_id": B, "variant_id": HB["250g"], "qty": 2}])["id"]
    chk("second loan took stock", st(A) == 15 and st(B, "250g") == 8)
    api(f"/api/admin/loans/{L2}", {"reason": "entered twice"}, tok, "DELETE")
    chk("deleted: stock back (20 / 10)", st(A) == 20 and st(B, "250g") == 10, (st(A), st(B, "250g")))

    # we borrow goods from a supplier: they join our stock
    L3 = api("/api/admin/loans", {"direction": "taken", "kind": "product", "party_name": "Supplier Co", "items": [{"product_id": A, "qty": 10, "unit_price": 50}]}, tok)["id"]
    chk("borrowed goods join the shelf (30)", st(A) == 30 and eq(loans()[L3]["amount"], 500), st(A))

    # merge a goods loan with a cash loan of the same person
    L4 = loan([{"product_id": A, "qty": 2}, {"product_id": B, "variant_id": HB["1kg"], "qty": 1}])["id"]
    L5 = api("/api/admin/loans", {"direction": "given", "kind": "cash", "party_name": "Modou Bah", "amount": 300}, tok)["id"]
    r = api("/api/admin/loans/merge", {"ids": [L4, L5]}, tok)
    m = loans()[L4]
    chk("merged: one loan of D1,000, goods named in the notes", eq(m["amount"], 1000) and "Dates ×2 · Honey 1kg ×1" in m["notes"] and m["what"] == "Cash", (m["amount"], m["notes"], m["what"]))

    # investor takes goods, paid from profit; the portal names them
    V = api("/api/admin/investors", {"name": "Lamin", "phone": "2207771234", "password": "pass1"}, tok)["id"]
    api("/api/admin/investments", {"investor_id": V, "product_id": A, "qty_funded": 10, "cost_per_unit": 50, "investor_pct": 50}, tok)
    api("/api/orders", {"customer_name": "Awa", "customer_phone": "2207001122", "delivery_method": "pickup", "items": [{"id": A, "qty": 10}]})
    L6 = api("/api/admin/loans", {"direction": "investor", "investor_id": V, "kind": "product",
              "items": [{"product_id": A, "qty": 1}, {"product_id": B, "variant_id": HB["250g"], "qty": 1}]}, tok)["id"]
    r = api(f"/api/admin/loans/{L6}/settle", {"mode": "profit", "amount": 250}, tok)
    chk("investor goods loan paid from profit", r.get("status") == "paid", r)
    itok = api("/api/investor/login", {"phone": "2207771234", "password": "pass1"})["token"]
    d = api("/api/investor/dashboard", hdr={"x-investor-token": itok})
    chk("portal: loan names both products", d["loans"][0]["what"] == "Dates ×1 · Honey 250g ×1", d["loans"][0].get("what"))
    chk("statement: 'Loan paid from your profit — Dates ×1 · Honey 250g ×1'",
        any(x["descr"] == "Loan paid from your profit — Dates ×1 · Honey 250g ×1" for x in d["ledger"]), [x["descr"] for x in d["ledger"]][:4])

    with sync_playwright() as pw:
        br = pw.chromium.launch(**({'executable_path': CHROME} if CHROME else {}))
        errs = []
        for W in (1280, 390):
            pg = br.new_page(viewport={"width": W, "height": 900})
            pg.on("pageerror", lambda e: errs.append(str(e)))
            pg.goto(f"{BASE}/admin", wait_until="networkidle")
            pg.fill("#user", "owner"); pg.fill("#pw", "jeddah2026"); pg.press("#pw", "Enter"); pg.wait_for_timeout(2500)
            pg.evaluate("location.hash='#loans/add'"); pg.wait_for_timeout(700)
            pg.fill("#ln_name", f"Fatou {W}"); pg.select_option("#ln_kind", "product"); pg.wait_for_timeout(300)
            chk(f"{W}px: amount box gives way to product lines", pg.is_visible("#ln_items_wrap") and not pg.is_visible("#ln_amount"))
            sel = pg.locator("#ln_items select")
            sel.nth(0).select_option(f"{B}:{HB['1kg']}")
            pg.locator("#ln_items .q input").nth(0).fill("2")
            pg.click("#ln_it_add"); pg.wait_for_timeout(200)
            sel.nth(1).select_option(f"{A}:0"); pg.locator("#ln_items .q input").nth(1).fill("3")
            pg.click("#ln_it_add"); pg.wait_for_timeout(200)
            sel.nth(2).select_option(f"{C}:{CB['100g']}"); pg.locator("#ln_items .pr input").nth(2).fill("140")
            pg.wait_for_timeout(200)
            chk(f"{W}px: price fills from the shop (D500)", pg.locator("#ln_items .pr input").nth(0).input_value() == "500")
            tot = pg.inner_text("#ln_it_total"); cnt = pg.inner_text("#ln_it_count")
            chk(f"{W}px: total 2×500 + 3×100 + 1×140 = D1,440 · 3 products · 6 items", tot == "D1,440" and cnt == "3 products · 6 items", (tot, cnt))
            chk(f"{W}px: form fits", pg.evaluate("document.documentElement.scrollWidth<=innerWidth+1"))
            pg.locator("#ln_items_wrap").scroll_into_view_if_needed()
            pg.screenshot(path=f"{SHOT}/loan_items_form_{W}.png")
            pg.click("#ln_add"); pg.wait_for_timeout(1500)
            nl = [x for x in loans().values() if x["party_name"] == f"Fatou {W}"]
            chk(f"{W}px: one save → one loan of D1,440", len(nl) == 1 and eq(nl[0]["amount"], 1440) and nl[0]["products"] == 3, nl and nl[0].get("what"))
            chk(f"{W}px: form clears to one empty line", pg.locator("#ln_items .ln-it").count() == 1)
            pg.evaluate("location.hash='#loans/list'"); pg.wait_for_timeout(800)
            chk(f"{W}px: list shows '3 products'", "3 products" in pg.inner_text("#loanRows"))
            pg.click(f'[data-loan-ret="{nl[0]["id"]}"]'); pg.wait_for_timeout(500)
            pg.fill(f'[data-lr="{nl[0]["items"][1]["id"]}"]', "0"); pg.wait_for_timeout(150)
            chk(f"{W}px: return window names the person", pg.inner_text("#lrtTitle") == f"Goods returned — Fatou {W}", pg.inner_text("#lrtTitle"))
            chk(f"{W}px: return window: 3 back = D1,140, loan drops to D300",
                pg.inner_text("#lrCount") == "Back on the shelf: 3 items" and "D1,140" in pg.inner_text("#lrValue") and "D300" in pg.inner_text("#lrAfter"),
                (pg.inner_text("#lrCount"), pg.inner_text("#lrValue"), pg.inner_text("#lrAfter")))
            pg.screenshot(path=f"{SHOT}/loan_items_return_{W}.png")
            pg.click("#lrSave"); pg.wait_for_timeout(1200)
            chk(f"{W}px: saved: loan D300, Dates ×3 still out", eq(loans()[nl[0]["id"]]["amount"], 300) and loans()[nl[0]["id"]]["what"] == "Dates ×3", loans()[nl[0]["id"]]["what"])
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
