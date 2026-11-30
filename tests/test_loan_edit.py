"""Loans can be changed after they are recorded: lend more or take some off (a goods loan moves
stock with it), fix the name/phone/due date, merge one person's several active loans into one,
and delete a loan recorded by mistake (its goods come back). Every change is kept."""
import os as _os, pathlib as _pl
REPO = _os.environ.get("JT_REPO") or str(_pl.Path(__file__).resolve().parents[1])
SHOT = str(_pl.Path(__file__).resolve().parent / "_out"); _os.makedirs(SHOT, exist_ok=True)
CHROME = _os.environ.get("PW_CHROMIUM") or None
import os, json, time, tempfile, subprocess, urllib.request, urllib.error
from playwright.sync_api import sync_playwright

PORT = 4623; BASE = f"http://127.0.0.1:{PORT}"; DATA = tempfile.mkdtemp(prefix="jt_loanedit_")
os.environ["YOBAL_MAP_LOOKUP"] = "off"
subprocess.run(["pkill", "-9", "-f", "[n]ode server.js"], capture_output=True); time.sleep(1)
srv = subprocess.Popen(["node", "server.js"], cwd=REPO, env=dict(os.environ, DATA_DIR=DATA, PORT=str(PORT)),
                       stdout=subprocess.PIPE, stderr=subprocess.STDOUT); time.sleep(4)
def api(p, b=None, t=None, m=None):
    data = json.dumps(b).encode() if b is not None else None
    r = urllib.request.Request(BASE + p, data=data, headers={"Content-Type": "application/json", **({"Authorization": "Bearer " + t} if t else {})},
                               method=m or ("POST" if data is not None else "GET"))
    try: return json.loads(urllib.request.urlopen(r).read())
    except urllib.error.HTTPError as e: return {"_status": e.code, **json.loads(e.read() or b"{}")}
fails = []
def chk(l, ok, x=""):
    print(("  PASS  " if ok else "  FAIL  ") + l + (("  -> " + str(x)) if x else ""))
    if not ok: fails.append(l)
def loans(tok): return {l["id"]: l for l in api("/api/admin/loans", t=tok)["loans"]}
def stock(tok, pid): return next(p for p in api("/api/admin/products", t=tok)["products"] if p["id"] == pid)["stock"]
try:
    tok = api("/api/admin/login", {"username": "owner", "password": "jeddah2026"})["token"]
    P = api("/api/admin/products", {"name_en": "Zamzam 5L", "cat": "islamic", "price": 300, "cost": 150, "stock": 10, "is_active": 1}, tok)["id"]

    # ---- lend more / take some off (cash)
    a = api("/api/admin/loans", {"direction": "given", "kind": "cash", "party_name": "Lamin Ceesay", "party_phone": "7012345", "amount": 1000}, tok)["id"]
    r = api(f"/api/admin/loans/{a}", {"adjust": 500, "note": "Took D500 more"}, tok, "PATCH")
    chk("lend more: D1,000 + D500", r.get("amount") == 1500 and loans(tok)[a]["amount"] == 1500, r)
    api(f"/api/admin/loans/{a}/settle", {"mode": "cash", "amount": 600}, tok)
    chk("can't take off more than leaves what was paid", api(f"/api/admin/loans/{a}", {"adjust": -1000}, tok, "PATCH").get("_status") == 400)
    r = api(f"/api/admin/loans/{a}", {"adjust": -900, "note": "D900 was a mistake"}, tok, "PATCH")
    chk("taking off down to what was paid settles it", r.get("status") == "paid" and loans(tok)[a]["status"] == "paid", r)
    ch = api(f"/api/admin/loans/{a}/changes", t=tok)["changes"]
    chk("both changes are kept, with who and why", [c["kind"] for c in ch] == ["reduce", "add"] and ch[1]["note"] == "Took D500 more" and ch[0]["by_user"] == "owner", ch)
    chk("a settled loan can't be added to", api(f"/api/admin/loans/{a}", {"adjust": 100}, tok, "PATCH").get("_status") == 400)
    r = api(f"/api/admin/loans/{a}", {"party_name": "Lamin B. Ceesay", "party_phone": "+220 701 2345"}, tok, "PATCH")
    chk("details can still be fixed on a settled loan", loans(tok)[a]["party_name"] == "Lamin B. Ceesay")

    # ---- goods loan: more items leave the shelf, fewer come back
    g = api("/api/admin/loans", {"direction": "given", "kind": "product", "product_id": P, "qty": 2, "party_name": "Awa Njie", "party_phone": "+220 701 9999"}, tok)["id"]
    chk("goods loan takes 2 off the shelf", stock(tok, P) == 8)
    r = api(f"/api/admin/loans/{g}", {"qty_adjust": 3}, tok, "PATCH")
    chk("3 more: 5 items worth D1,500, 3 more off the shelf", r.get("qty") == 5 and r.get("amount") == 1500 and stock(tok, P) == 5, (r, stock(tok, P)))
    r = api(f"/api/admin/loans/{g}", {"qty_adjust": -1}, tok, "PATCH")
    chk("1 fewer: back on the shelf", r.get("qty") == 4 and r.get("amount") == 1200 and stock(tok, P) == 6, (r, stock(tok, P)))
    chk("can't lend more than is in stock", "in stock" in api(f"/api/admin/loans/{g}", {"qty_adjust": 50}, tok, "PATCH").get("error", ""))

    # ---- merge one person's loans
    c1 = api("/api/admin/loans", {"direction": "given", "kind": "cash", "party_name": "awa  njie", "amount": 700, "date_taken": "2026-10-01", "date_due": "2026-12-20"}, tok)["id"]
    c2 = api("/api/admin/loans", {"direction": "given", "kind": "cash", "party_name": "Fatou", "party_phone": "7019999", "amount": 300, "date_due": "2026-12-05"}, tok)["id"]
    api(f"/api/admin/loans/{c2}/settle", {"mode": "cash", "amount": 100}, tok)
    we = api("/api/admin/loans", {"direction": "taken", "kind": "cash", "party_name": "Awa Njie", "amount": 50}, tok)["id"]
    chk("loans of the shop and loans to the shop don't merge", api("/api/admin/loans/merge", {"ids": [g, we]}, tok).get("_status") == 400)
    r = api("/api/admin/loans/merge", {"ids": [g, c1, c2]}, tok)
    L = loans(tok)
    m = L.get(min(g, c1, c2))
    chk("merged into the oldest loan", r.get("ok") and r["id"] == g and c1 not in L and c2 not in L, (r, list(L)))
    chk("amounts and payments add up: D1,200 + D700 + D300, D100 paid", m["amount"] == 2200 and m["paid_amount"] == 100, (m["amount"], m["paid_amount"]))
    chk("earliest dates kept", m["date_taken"] == "2026-10-01" and m["date_due"] == "2026-12-05", (m["date_taken"], m["date_due"]))
    chk("the goods are noted on the merged loan", "Zamzam 5L ×4" in (m["notes"] or "") and m["kind"] == "cash", m["notes"])
    chk("…and stay out (no stock move)", stock(tok, P) == 6)
    t = api("/api/admin/loans", t=tok)["totals"]
    chk("'They owe us' counts the merged loan once", t["owedToUs"] == 2100, t)

    # ---- delete a mistake
    d = api("/api/admin/loans", {"direction": "given", "kind": "product", "product_id": P, "qty": 2, "party_name": "Typo Person"}, tok)["id"]
    chk("mistaken goods loan took 2 off the shelf", stock(tok, P) == 4)
    r = api(f"/api/admin/loans/{d}", {"reason": "Entered twice"}, tok, "DELETE")
    chk("deleting it puts the goods back", r.get("ok") and stock(tok, P) == 6 and d not in loans(tok), stock(tok, P))
    chk("a deleted loan can't be edited", api(f"/api/admin/loans/{d}", {"adjust": 5}, tok, "PATCH").get("_status") == 404)
    chk("totals ignore deleted loans", api("/api/admin/loans", t=tok)["totals"]["owedToUs"] == 2100)

    # ---- the admin screen
    x1 = api("/api/admin/loans", {"direction": "given", "kind": "cash", "party_name": "Musa Bah", "party_phone": "3123456", "amount": 400}, tok)["id"]
    x2 = api("/api/admin/loans", {"direction": "given", "kind": "cash", "party_name": "Musa", "party_phone": "+220 312 3456", "amount": 250}, tok)["id"]
    with sync_playwright() as pw:
        br = pw.chromium.launch(**({'executable_path': CHROME} if CHROME else {}))
        pg = br.new_page(viewport={"width": 1280, "height": 900}); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("dialog", lambda dl: dl.accept())
        pg.goto(BASE + "/admin", wait_until="networkidle"); pg.evaluate(f"sessionStorage.setItem('jt_token','{tok}')")
        pg.reload(wait_until="networkidle"); pg.wait_for_timeout(1500)
        pg.evaluate("document.querySelector('.navbtn[data-view=loans]').click()"); pg.wait_for_timeout(900)
        bar = pg.inner_text("#loanMerge")
        chk("the screen spots one person with two loans (same phone)", "2 active loans" in bar and "Musa" in bar, bar)
        pg.screenshot(path=SHOT + "/loan_merge_bar.png")
        pg.click("[data-loan-merge='0']"); pg.wait_for_timeout(1200)
        L = loans(tok)
        chk("Merge into one works from the screen", x1 in L and x2 not in L and L[x1]["amount"] == 650, L.get(x1))
        pg.click(f"[data-loan-edit='{x1}']"); pg.wait_for_timeout(700)
        pg.click("[data-le-sign='1']"); pg.fill("#leAdj", "150"); pg.fill("#leNote", "More credit")
        after = pg.inner_text("#leAfter")
        chk("the pop-up shows what the loan becomes", "800" in after, after)
        pg.screenshot(path=SHOT + "/loan_edit.png")
        pg.click("#leSave"); pg.wait_for_timeout(1000)
        chk("saving from the screen adds to the loan", loans(tok)[x1]["amount"] == 800)
        pg.click(f"[data-loan-edit='{x1}']"); pg.wait_for_timeout(700)
        pg.evaluate("document.querySelector('.le-del').open=true"); pg.fill("#leDelReason", "test"); pg.click("#leDel"); pg.wait_for_timeout(1000)
        chk("deleting from the screen", x1 not in loans(tok))
        chk("no page errors", not errs, errs[:3])
        br.close()
finally:
    srv.kill()
print("\nALL PASS" if not fails else f"\n{len(fails)} FAILED: {fails}")
raise SystemExit(1 if fails else 0)
