"""Orders page date filter: Today / Yesterday / Last 7 days / This month / Last month / Pick dates,
with a count and a dalasi total (cancelled and UK orders left out of the total)."""
import os as _os, pathlib as _pl
REPO = _os.environ.get("JT_REPO") or str(_pl.Path(__file__).resolve().parents[1])
SHOT = str(_pl.Path(__file__).resolve().parent / "_out"); _os.makedirs(SHOT, exist_ok=True)
CHROME = _os.environ.get("PW_CHROMIUM") or None
import os, json, time, tempfile, shutil, subprocess, urllib.request, datetime
from playwright.sync_api import sync_playwright
PORT = 4630
BASE = f"http://127.0.0.1:{PORT}"; DATA = tempfile.mkdtemp(prefix="jt_orddate_")
subprocess.run(["pkill", "-9", "-f", "[n]ode server.js"], capture_output=True); time.sleep(1)
srv = subprocess.Popen(["node", "server.js"], cwd=REPO, env=dict(os.environ, DATA_DIR=DATA, PORT=str(PORT)),
                       stdout=subprocess.PIPE, stderr=subprocess.STDOUT); time.sleep(4)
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
utc = datetime.datetime.now(datetime.timezone.utc).date()
yday = utc - datetime.timedelta(days=1)
lastm = utc.replace(day=1) - datetime.timedelta(days=1)          # a day in last month
old = utc - datetime.timedelta(days=60)
try:
    tok = api("/api/admin/login", {"username": "owner", "password": "jeddah2026"})["token"]
    api("/api/admin/settings", {"free_delivery_over": "99999"}, tok)
    pid = api("/api/admin/products", {"name_en": "Dates", "cat": "dates", "price": 100, "cost": 50, "stock": 99, "is_active": 1}, tok)["id"]
    nums = {}
    for k, q in [("today", 1), ("today2", 3), ("yday", 2), ("lastm", 4), ("old", 5)]:
        nums[k] = api("/api/orders", {"customer_name": k, "customer_phone": "2207001122", "delivery_method": "pickup",
                                      "items": [{"id": pid, "qty": q}]})["order_number"]
    oid = next(o["id"] for o in api("/api/admin/orders", t=tok)["orders"] if o["order_number"] == nums["today2"])
    api(f"/api/admin/orders/{oid}", {"status": "cancelled"}, tok, "PATCH")
    sets = {"yday": yday, "lastm": lastm, "old": old}
    js = "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(process.argv[1]);" + "".join(
        f"db.prepare(\"UPDATE orders SET created_at=? WHERE order_number=?\").run('{d.isoformat()} 10:00:00','{nums[k]}');" for k, d in sets.items())
    subprocess.run(["node", "-e", js, os.path.join(DATA, "store.db")], check=True)

    with sync_playwright() as pw:
        br = pw.chromium.launch(**({'executable_path': CHROME} if CHROME else {}))
        pg = br.new_page(viewport={"width": 1280, "height": 900}); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(f"{BASE}/admin", wait_until="networkidle")
        pg.fill("#user", "owner"); pg.fill("#pw", "jeddah2026"); pg.press("#pw", "Enter"); pg.wait_for_timeout(2500)
        pg.evaluate("location.hash='#orders'"); pg.wait_for_timeout(1200)
        def shown():
            return sorted(n for n in nums.values() if n in pg.inner_text("#ordList"))
        def pick(v):
            pg.select_option("#ordDate", v); pg.wait_for_timeout(300)
        chk("all dates: every order", len(shown()) == 5 and not pg.is_visible("#ordSummary"))
        pick("today")
        chk("today: the two orders of today", shown() == sorted([nums["today"], nums["today2"]]), shown())
        chk("today: total D100, cancelled one left out", "2 orders · D100 in dalasi" in pg.inner_text("#ordSummary"), pg.inner_text("#ordSummary"))
        pick("yesterday")
        chk("yesterday", shown() == [nums["yday"]], shown())
        pick("7d")
        chk("last 7 days: today + yesterday", set(shown()) == {nums["today"], nums["today2"], nums["yday"]}, shown())
        pick("lastmonth")
        chk("last month", shown() == [nums["lastm"]], shown())
        pick("custom")
        chk("pick dates: from/to boxes appear", pg.is_visible("#ordFrom") and pg.is_visible("#ordTo"))
        pg.fill("#ordFrom", old.isoformat()); pg.dispatch_event("#ordFrom", "change")
        pg.fill("#ordTo", old.isoformat()); pg.dispatch_event("#ordTo", "change"); pg.wait_for_timeout(300)
        chk("pick dates: one day 60 days ago", shown() == [nums["old"]], shown())
        chk("pick dates: total D500", "D500" in pg.inner_text("#ordSummary"), pg.inner_text("#ordSummary"))
        pick("month")
        pg.screenshot(path=f"{SHOT}/order_dates.png")
        pick("")
        chk("back to all dates", len(shown()) == 5)
        chk("no page errors", not errs, errs[:3])
        br.close()
finally:
    srv.terminate()
    try: srv.wait(timeout=5)
    except Exception: srv.kill()
    shutil.rmtree(DATA, ignore_errors=True)
print()
print("FAIL — " + "; ".join(fails) if fails else "ALL PASS")
