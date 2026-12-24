"""Investor loans: an investor takes cash or goods from the shop, the shop takes it off their
profit when it chooses, and the investor sees what they owe in their portal."""
import os as _os, pathlib as _pl
REPO = _os.environ.get("JT_REPO") or str(_pl.Path(__file__).resolve().parents[1])
SHOT = str(_pl.Path(__file__).resolve().parent / "_out"); _os.makedirs(SHOT, exist_ok=True)
CHROME = _os.environ.get("PW_CHROMIUM") or None
import os, json, time, tempfile, shutil, subprocess, urllib.request
from playwright.sync_api import sync_playwright
PORT = 4642
BASE = f"http://127.0.0.1:{PORT}"; DATA = tempfile.mkdtemp(prefix="jt_invloan_")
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
    P = api("/api/admin/products", {"name_en": "Black Seeds 1kg", "cat": "herbs", "price": 500, "cost": 200, "stock": 50, "is_active": 1}, tok)["id"]
    L = api("/api/admin/investors", {"name": "Lamin Ceesay", "phone": "2207771234", "password": "pass1"}, tok)["id"]
    api("/api/admin/investments", {"investor_id": L, "product_id": P, "qty_funded": 40, "cost_per_unit": 200, "investor_pct": 50}, tok)
    # 20 sold: (500 − 200) × 50% × 20 = D3,000 profit for Lamin
    api("/api/orders", {"customer_name": "Awa", "customer_phone": "2207001122", "delivery_method": "pickup", "items": [{"id": P, "qty": 20}]})
    def inv(): return next(v for v in api("/api/admin/investors", t=tok)["investors"] if v["id"] == L)
    chk("Lamin has earned D3,000", eq(inv()["balance"], 3000), inv()["balance"])
    def stock(): return next(p for p in api("/api/admin/products", t=tok)["products"] if p["id"] == P)["stock"]
    s0 = stock()

    bad = api("/api/admin/loans", {"direction": "investor", "kind": "cash", "amount": 100}, tok)
    chk("an investor loan needs the investor", bad.get("_status") == 400, bad)
    c = api("/api/admin/loans", {"direction": "investor", "investor_id": L, "kind": "cash", "amount": 2000, "notes": "school fees"}, tok)["id"]
    g = api("/api/admin/loans", {"direction": "investor", "investor_id": L, "kind": "product", "product_id": P, "qty": 3}, tok)["id"]
    chk("goods loan takes 3 off the shelf", stock() == s0 - 3, (s0, stock()))
    loans = {l["id"]: l for l in api("/api/admin/loans", t=tok)["loans"]}
    chk("loan carries the investor's name and phone", loans[c]["party_name"] == "Lamin Ceesay" and loans[c]["party_phone"] == "2207771234" and loans[c]["investor_id"] == L, loans[c])
    chk("goods loan valued at selling price: 3 × D500", eq(loans[g]["amount"], 1500), loans[g]["amount"])
    chk("list shows the investor's profit balance", eq(loans[c]["investor_balance"], 3000), loans[c].get("investor_balance"))
    chk("profit is untouched until you press the button", eq(inv()["balance"], 3000))

    r = api(f"/api/admin/loans/{g}/settle", {"mode": "profit", "amount": 1600}, tok)
    chk("can't take more than the loan", r.get("_status") == 400, r)
    r = api(f"/api/admin/loans/{g}/settle", {"mode": "profit", "amount": 1500}, tok)
    chk("goods loan paid from profit", r.get("status") == "paid" and eq(r["profit_balance"], 1500), r)
    r = api(f"/api/admin/loans/{c}/settle", {"mode": "profit", "amount": 1800}, tok)
    chk("can't take more profit than he has (D1,500)", r.get("_status") == 400 and "1500" in r.get("error", ""), r)
    r = api(f"/api/admin/loans/{c}/settle", {"mode": "profit", "amount": 500}, tok)
    chk("part of the cash loan from profit", r.get("status") == "active" and eq(r["paid_amount"], 500), r)
    chk("profit balance now D1,000", eq(inv()["balance"], 1000), inv()["balance"])
    r = api("/api/admin/investor-payouts", {"investor_id": L, "amount": 1200}, tok)
    chk("a normal payout can't go past what is left", r.get("_status") == 400, r)
    r = api(f"/api/admin/loans/{c}/settle", {"mode": "cash", "amount": 200}, tok)
    chk("he can still pay some in cash", eq(r.get("paid_amount", 0), 700), r)
    r = api(f"/api/admin/loans/{g}/settle", {"mode": "returned"}, tok)
    chk("settled loan can't be returned", r.get("_status") == 400, r)

    # normal person loans can't be taken from profit
    o = api("/api/admin/loans", {"direction": "given", "kind": "cash", "party_name": "Fatou", "amount": 500}, tok)["id"]
    r = api(f"/api/admin/loans/{o}/settle", {"mode": "profit", "amount": 100}, tok)
    chk("non-investor loan can't use profit", r.get("_status") == 400, r)
    r = api("/api/admin/loans/merge", {"ids": [c, o]}, tok)
    chk("investor loan won't merge with someone else's", r.get("_status") == 400, r)

    # portal
    itok = api("/api/investor/login", {"phone": "2207771234", "password": "pass1"})["token"]
    d = api("/api/investor/dashboard", hdr={"x-investor-token": itok})
    chk("portal: he owes D1,300", eq(d.get("owed", -1), 1300), d.get("owed"))
    chk("portal: both loans listed", len(d.get("loans", [])) == 2, d.get("loans"))
    chk("portal: profit balance D1,000", eq(d["totals"]["balance"], 1000), d["totals"]["balance"])
    chk("portal: loan deductions shown apart from cash paid (D2,000 / D0)", eq(d["totals"]["loan_taken"], 2000) and eq(d["totals"]["paid"], 0), d["totals"])
    lp = [x for x in d["ledger"] if x["type"] == "loan_paid"]
    chk("statement: two 'loan paid from your profit' lines", len(lp) == 2 and any("Black Seeds 1kg ×3" in x["descr"] for x in lp) and any("cash loan" in x["descr"] for x in lp), [x["descr"] for x in lp])
    chk("statement: the normal payout list is not muddled", not [x for x in d["ledger"] if x["type"] == "payout"])

    # a loan recorded by mistake: deleting it gives the profit back
    m = api("/api/admin/loans", {"direction": "investor", "investor_id": L, "kind": "cash", "amount": 300}, tok)["id"]
    api(f"/api/admin/loans/{m}/settle", {"mode": "profit", "amount": 300}, tok)
    chk("taken: balance D700", eq(inv()["balance"], 700))
    api(f"/api/admin/loans/{m}", {"reason": "mistake"}, tok, "DELETE")
    chk("deleted: D300 back to his profit", eq(inv()["balance"], 1000), inv()["balance"])

    with sync_playwright() as pw:
        br = pw.chromium.launch(**({'executable_path': CHROME} if CHROME else {}))
        errs = []
        for W in (1280, 390):
            pg = br.new_page(viewport={"width": W, "height": 900})
            pg.on("pageerror", lambda e: errs.append(str(e)))
            pg.goto(f"{BASE}/admin", wait_until="networkidle")
            pg.fill("#user", "owner"); pg.fill("#pw", "jeddah2026"); pg.press("#pw", "Enter"); pg.wait_for_timeout(2500)
            pg.evaluate("location.hash='#loans/list'"); pg.wait_for_timeout(1000)
            rows = pg.inner_text("#loanRows")
            chk(f"{W}px: list tags the investor", "INVESTOR" in rows.upper() and "Take from profit" in rows, rows[:300])
            pg.click(f'[data-loan-take="{c}"]'); pg.wait_for_timeout(300)
            want = "1000" if W == 1280 else "700"          # the 1280 run takes D300 on screen
            chk(f"{W}px: suggests all his profit (D{want}), less than what is left", pg.input_value("#lt_amt") == want, pg.input_value("#lt_amt"))
            chk(f"{W}px: page fits", pg.evaluate("document.documentElement.scrollWidth<=innerWidth+1"))
            pg.screenshot(path=f"{SHOT}/investor_loans_admin_{W}.png")
            if W == 1280:
                pg.fill("#lt_amt", "300"); pg.click(f'[data-loan-takeok="{c}"]'); pg.wait_for_timeout(1200)
                chk("taken from the screen: balance D700", eq(inv()["balance"], 700), inv()["balance"])
                pg.evaluate("location.hash='#loans/add'"); pg.wait_for_timeout(500)
                pg.select_option("#ln_dir", "investor"); pg.wait_for_timeout(800)
                chk("form: investor picker replaces name/phone", pg.is_visible("#ln_inv") and not pg.is_visible("#ln_name"))
                pg.select_option("#ln_inv", str(L)); pg.fill("#ln_amount", "250"); pg.fill("#ln_notes", "transport")
                pg.screenshot(path=f"{SHOT}/investor_loans_form.png")
                pg.click("#ln_add"); pg.wait_for_timeout(1200)
                nl = [l for l in api("/api/admin/loans", t=tok)["loans"] if l.get("notes") == "transport"]
                chk("form records the investor loan", len(nl) == 1 and nl[0]["investor_id"] == L and eq(nl[0]["amount"], 250), nl)
            pg.close()
        pg = br.new_page(viewport={"width": 390, "height": 1100})
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(f"{BASE}/investor", wait_until="networkidle")
        pg.fill("#phone", "2207771234"); pg.fill("#pw", "pass1"); pg.press("#pw", "Enter"); pg.wait_for_timeout(2000)
        t = pg.inner_text("#loanPanel")
        chk("portal: 'You owe Jeddah Trading' D1,250", "You owe Jeddah Trading" in t and "D1,250" in t, t[:200])
        chk("portal page fits a phone", pg.evaluate("document.documentElement.scrollWidth<=innerWidth+1"))
        pg.screenshot(path=f"{SHOT}/investor_loans_portal.png", full_page=True)
        chk("no page errors", not errs, errs[:3])
        br.close()
finally:
    srv.terminate()
    try: srv.wait(timeout=5)
    except Exception: srv.kill()
    shutil.rmtree(DATA, ignore_errors=True)
print()
print("FAIL — " + "; ".join(fails) if fails else "ALL PASS")
