"""Advertising expenses: logged with a platform, split out in the Profit & Loss
(profit before ads, ads, profit after ads) and shown for this month on the Expenses page."""
import os as _os, pathlib as _pl
REPO = _os.environ.get("JT_REPO") or str(_pl.Path(__file__).resolve().parents[1])
SHOT = str(_pl.Path(__file__).resolve().parent / "_out"); _os.makedirs(SHOT, exist_ok=True)
CHROME = _os.environ.get("PW_CHROMIUM") or None
import os, json, time, tempfile, shutil, subprocess, urllib.request, datetime
from playwright.sync_api import sync_playwright
PORT = 4627
BASE = f"http://127.0.0.1:{PORT}"; DATA = tempfile.mkdtemp(prefix="jt_ads_")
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
today = datetime.date.today().isoformat()
try:
    tok = api("/api/admin/login", {"username": "owner", "password": "jeddah2026"})["token"]
    z = api("/api/admin/zones", {"name": "Serrekunda", "fee": 150}, tok)
    zid = z.get("id") or (z.get("zone") or {}).get("id")
    api("/api/admin/settings", {"free_delivery_over": "99999"}, tok)
    pid = api("/api/admin/products", {"name_en": "Ajwa Dates", "cat": "dates", "price": 400, "cost": 200, "stock": 20, "is_active": 1}, tok)["id"]
    api("/api/orders", {"customer_name": "Awa", "customer_phone": "2207001122", "delivery_method": "home",
        "delivery_zone_id": zid, "delivery_address": "Latrikunda", "items": [{"id": pid, "qty": 2}]})
    # goods 800, cost 400, delivery 150
    api("/api/admin/expenses", {"category": "Rent", "amount": 100, "ad_platform": "TikTok"}, tok)
    api("/api/admin/expenses", {"category": "Advertising", "amount": 150, "ad_platform": "Facebook & Instagram", "description": "Ramadan boost"}, tok)
    api("/api/admin/expenses", {"category": "Advertising", "amount": 50, "ad_platform": "TikTok"}, tok)
    api("/api/admin/expenses", {"category": "Marketing", "amount": 20}, tok)   # older entries were "Marketing"

    ex = api("/api/admin/expenses", t=tok)
    rent = next(x for x in ex["expenses"] if x["category"] == "Rent")
    chk("a non-ad expense never gets a platform", rent["ad_platform"] == "", rent)
    chk("an ad keeps its platform", any(x["ad_platform"] == "Facebook & Instagram" for x in ex["expenses"]))
    m = ex.get("month", {})
    chk("this month: ads D220 (Advertising + old Marketing)", m.get("ads") == 220, m)
    chk("this month: profit before ads D450, after ads D230", m.get("profitBeforeAds") == 450 and m.get("profitAfterAds") == 230, m)

    pl = api(f"/api/admin/reports?type=pl&from={today}&to={today}", t=tok)
    chk("P&L: net profit unchanged = 950 − 400 − 320", pl["netProfit"] == 230, pl.get("netProfit"))
    chk("P&L: advertising D220, profit before ads D450", pl["adSpend"] == 220 and pl["profitBeforeAds"] == 450, (pl.get("adSpend"), pl.get("profitBeforeAds")))
    plat = {r["platform"]: r["amount"] for r in pl["adRows"]}
    chk("P&L: ads by platform", plat == {"Facebook & Instagram": 150, "TikTok": 50, "Not given": 20}, plat)
    chk("P&L: goods sold per D1 of ads = 800 / 220", pl["salesPerAdDalasi"] == round(800 / 220, 2), pl.get("salesPerAdDalasi"))
    er = api(f"/api/admin/reports?type=expenses&from={today}&to={today}", t=tok)
    chk("expenses report names the platform", any(r["category"] == "Advertising · TikTok" for r in er["rows"]), [r["category"] for r in er["rows"]])

    with sync_playwright() as pw:
        br = pw.chromium.launch(**({'executable_path': CHROME} if CHROME else {}))
        pg = br.new_page(viewport={"width": 1280, "height": 900}); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(f"{BASE}/admin", wait_until="networkidle")
        pg.fill("#user", "owner"); pg.fill("#pw", "jeddah2026"); pg.press("#pw", "Enter")
        pg.wait_for_selector(".secbtn[data-sec='money']", timeout=20000)
        pg.click(".secbtn[data-sec='money']"); pg.click(".navbtn[data-view='expenses']"); pg.wait_for_timeout(1200)
        chk("Expenses page: ads this month", "D220" in pg.inner_text("#expAdsMonth"), pg.inner_text("#expAdsMonth"))
        chk("Expenses page: profit after ads", "D230" in pg.inner_text("#expAfterAds") and "D450" in pg.inner_text("#expBeforeAds"))
        pg.click("[data-subtabs=expenses] [data-sub=add]")
        chk("the platform box is hidden for rent", not pg.is_visible("#ex_plat"))
        pg.fill("#ex_cat", "Advertising"); pg.wait_for_timeout(200)
        chk("…and shows for Advertising", pg.is_visible("#ex_plat"))
        pg.fill("#ex_amount", "30"); pg.click("#expenseForm button[type=submit]"); pg.wait_for_timeout(800)
        chk("an ad with no platform is refused", "D220" in pg.inner_text("#expAdsMonth"))
        pg.select_option("#ex_plat", "Google"); pg.click("#expenseForm button[type=submit]"); pg.wait_for_timeout(1200)
        chk("adding a Google ad: ads this month D250, after ads D200", "D250" in pg.inner_text("#expAdsMonth") and "D200" in pg.inner_text("#expAfterAds"), pg.inner_text("#expAdsMonth"))
        pg.click("[data-subtabs=expenses] [data-sub=list]")
        chk("the list shows Advertising · Google", "Advertising · Google" in pg.inner_text("#expRows"))
        pg.screenshot(path=SHOT + "/ads_expenses.png")
        pg.click(".navbtn[data-view='reports']"); pg.wait_for_timeout(1200)
        pg.select_option("#repType", "pl"); pg.wait_for_timeout(1800)
        txt = pg.inner_text("#view-reports")
        for want in ("Profit before ads", "Advertising", "Net profit (after ads)", "Goods sold per D1 of ads", "Advertising, by platform", "Google"):
            chk(f"P&L page shows {want}", want.lower() in txt.lower())
        pg.screenshot(path=SHOT + "/ads_pl.png", full_page=True)
        chk("no page errors", not errs, errs[:2])
        br.close()
finally:
    srv.terminate()
    try: srv.wait(timeout=5)
    except Exception: srv.kill()
    shutil.rmtree(DATA, ignore_errors=True)
print()
print("FAIL — " + "; ".join(fails) if fails else "ALL PASS")
