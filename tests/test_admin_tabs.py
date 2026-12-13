"""The admin is arranged in sections (short sidebar) with a tab row per section and sub-tabs
inside the long pages. Checks: permissions hide tabs and whole sections, addresses like
#loans/add open the right place, Back works, the last page is remembered, and nothing makes a
phone page scroll sideways."""
import os as _os, pathlib as _pl
REPO = _os.environ.get("JT_REPO") or str(_pl.Path(__file__).resolve().parents[1])
CHROME = _os.environ.get("PW_CHROMIUM") or None
import os, json, time, tempfile, shutil, subprocess, urllib.request
from playwright.sync_api import sync_playwright
PORT = 4628
BASE = f"http://127.0.0.1:{PORT}"; DATA = tempfile.mkdtemp(prefix="jt_tabs_")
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
def login(pg, u, pw):
    pg.goto(BASE + "/admin", wait_until="networkidle")
    pg.fill("#user", u); pg.fill("#pw", pw); pg.press("#pw", "Enter"); pg.wait_for_timeout(2500)
VIS = "[...document.querySelectorAll(SEL)].filter(b=>b.offsetParent!==null).map(b=>b.dataset.KEY)"
def visible(pg, sel, key): return pg.evaluate(VIS.replace("SEL", json.dumps(sel)).replace("KEY", key))
try:
    tok = api("/api/admin/login", {"username": "owner", "password": "jeddah2026"})["token"]
    api("/api/admin/users", {"username": "cashier", "name": "Cashier", "password": "cash123", "role": "staff", "permissions": ["sales", "orders"]}, tok)
    pid = api("/api/admin/products", {"name_en": "Ajwa", "cat": "dates", "price": 400, "cost": 200, "stock": 5, "is_active": 1}, tok)["id"]
    with sync_playwright() as pw:
        br = pw.chromium.launch(**({'executable_path': CHROME} if CHROME else {}))
        ctx = br.new_context(viewport={"width": 1280, "height": 860}); pg = ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        login(pg, "owner", "jeddah2026")
        secs = visible(pg, ".secbtn", "sec")
        chk("owner: 7 sections in the sidebar", secs == ["overview", "sales", "stock", "customers", "money", "growth", "admin"], secs)
        chk("…and no page buttons left in the sidebar", pg.evaluate("document.querySelectorAll('#sidebar .navbtn[data-view]').length") == 0)
        pg.click(".secbtn[data-sec=money]"); pg.wait_for_timeout(400)
        chk("a section shows its own tabs only", visible(pg, "#secTabs .navbtn", "view") == ["reports", "expenses", "loans", "investors"], visible(pg, "#secTabs .navbtn", "view"))
        chk("…opening the first one", pg.is_visible("#view-reports") and "#reports" in pg.url, pg.url)
        pg.click("#secTabs .navbtn[data-view=loans]"); pg.wait_for_timeout(400)
        chk("loans: the list first, the form on its own tab", pg.is_visible("#loanSearch") and not pg.is_visible("#ln_taken"))
        pg.click("[data-subtabs=loans] [data-sub=add]"); pg.wait_for_timeout(300)
        chk("…Record a loan tab shows the form, not the list", pg.is_visible("#ln_taken") and not pg.is_visible("#loanSearch"))
        chk("…and the address says so", pg.url.endswith("#loans/add"), pg.url)
        pg.go_back(); pg.wait_for_timeout(500)
        chk("Back returns to the list", pg.is_visible("#loanSearch"), pg.url)
        pg.go_back(); pg.wait_for_timeout(500)
        chk("Back again returns to Reports", pg.is_visible("#view-reports"), pg.url)
        pg.click(".secbtn[data-sec=stock]"); pg.wait_for_timeout(300)
        pg.click(".secbtn[data-sec=money]"); pg.wait_for_timeout(300)
        chk("a section reopens on the tab last used", pg.is_visible("#view-reports"))
        pg.goto(BASE + "/admin#investors/payout", wait_until="networkidle"); pg.wait_for_timeout(2500)
        chk("a link straight to #investors/payout opens that part", pg.is_visible("#view-investors") and pg.locator("[data-subtabs=investors] [data-sub=payout].on").count() == 1
            and pg.is_visible("[data-subtabs=investors]"), pg.url)
        chk("…with Money lit in the sidebar", pg.locator(".secbtn.active").get_attribute("data-sec") == "money")
        pg.goto(BASE + "/admin#whatsapp", wait_until="networkidle"); pg.wait_for_timeout(2500)
        pg.click("[data-subtabs=whatsapp] [data-sub=connect]"); pg.wait_for_timeout(300)
        chk("WhatsApp: Connect shows only the two connection boxes", pg.is_visible("#waConnPanel") and pg.is_visible("#msgConnPanel") and not pg.is_visible("#waNotifyPanel") and not pg.is_visible("#waChat"))
        pg.reload(wait_until="networkidle"); pg.wait_for_timeout(2500)
        chk("refresh keeps the place", pg.is_visible("#waConnPanel") and not pg.is_visible("#waChat"), pg.url)
        # the "stock history" button on a product lands on the history tab
        pg.goto(BASE + "/admin#inventory/adjust", wait_until="networkidle"); pg.wait_for_timeout(2500)
        pg.click(".secbtn[data-sec=stock]"); pg.click("#secTabs .navbtn[data-view=products]"); pg.wait_for_timeout(800)
        pg.fill("#prodSearch", "Ajwa"); pg.wait_for_timeout(500); pg.click(f"[data-hist='{pid}']"); pg.wait_for_timeout(600)
        chk("a product's stock-history button opens the history tab", pg.is_visible("#ledgerFilter") and pg.input_value("#ledgerFilter") == "Ajwa")
        ctx.close()

        # a cashier (sales + orders) sees only what they may use
        ctx = br.new_context(viewport={"width": 1280, "height": 860}); pg = ctx.new_page()
        pg.on("pageerror", lambda e: errs.append(str(e)))
        login(pg, "cashier", "cash123")
        secs = visible(pg, ".secbtn", "sec")
        chk("cashier: only the sections they can use", secs == ["overview", "sales", "customers", "growth"], secs)
        pg.click(".secbtn[data-sec=sales]"); pg.wait_for_timeout(300)
        chk("…orders and sales tabs, no deliveries", visible(pg, "#secTabs .navbtn", "view") == ["orders", "recordsale", "saleshistory"], visible(pg, "#secTabs .navbtn", "view"))
        pg.click(".secbtn[data-sec=growth]"); pg.wait_for_timeout(500)
        chk("…Growth has one page, so no tab row and no 'Add a reseller' tab", not pg.is_visible("#secTabs") and pg.is_visible("#view-resellers")
            and not pg.is_visible("[data-subtabs=resellers]"))
        pg.goto(BASE + "/admin#settings", wait_until="networkidle"); pg.wait_for_timeout(2500)
        chk("…a link to a page they can't use is ignored", not pg.is_visible("#view-settings"))
        ctx.close()

        # phone: drawer, tab rows slide inside themselves, never the page
        ctx = br.new_context(viewport={"width": 375, "height": 812}, is_mobile=True, has_touch=True); pg = ctx.new_page()
        pg.on("pageerror", lambda e: errs.append(str(e)))
        login(pg, "owner", "jeddah2026")
        chk("phone: the sidebar is a drawer, closed", pg.evaluate("document.querySelector('#sidebar').getBoundingClientRect().right") <= 0)
        pg.click("#hamb"); pg.wait_for_timeout(500); pg.click(".secbtn[data-sec=money]"); pg.wait_for_timeout(500)
        chk("…opening a section from it closes it", pg.is_visible("#view-reports") and pg.evaluate("document.querySelector('#sidebar').getBoundingClientRect().right") <= 0)
        bad = pg.evaluate("""async()=>{const bad=[];for(const b of document.querySelectorAll('#secTabs .navbtn[data-view]')){b.click();await new Promise(r=>setTimeout(r,200));
          const subs=[...document.querySelectorAll('.subtabs[data-subtabs="'+b.dataset.view+'"] [data-sub]')].filter(s=>s.style.display!=='none');
          for(const s of (subs.length?subs:[null])){if(s){s.click();await new Promise(r=>setTimeout(r,120));}
            if(document.documentElement.scrollWidth>innerWidth+1)bad.push(b.dataset.view+(s?'/'+s.dataset.sub:''));}}return bad}""")
        chk("phone: no page or sub-tab scrolls sideways", not bad, bad)
        h = pg.evaluate("Math.min(...[...document.querySelectorAll('#secTabs .navbtn')].filter(b=>b.offsetParent).map(b=>b.getBoundingClientRect().height))")
        chk("phone: tabs are at least 44px tall", h >= 44, h)
        ctx.close()

        # laptops and tablets: no page is wider than the screen, and no table is cut off at the edge
        for W in (1366, 1100, 900):
            ctx = br.new_context(viewport={"width": W, "height": 800}); pg = ctx.new_page()
            pg.on("pageerror", lambda e: errs.append(str(e)))
            login(pg, "owner", "jeddah2026")
            bad = pg.evaluate("""async()=>{const bad=[];for(const b of document.querySelectorAll('#secTabs .navbtn[data-view]')){b.click();await new Promise(r=>setTimeout(r,250));
              const subs=[...document.querySelectorAll('.subtabs[data-subtabs="'+b.dataset.view+'"] [data-sub]')].filter(s=>s.style.display!=='none');
              for(const s of (subs.length?subs:[null])){if(s){s.click();await new Promise(r=>setTimeout(r,150));}
                const cut=[...document.querySelectorAll('#view-'+b.dataset.view+' .tbl-wrap:not(.too-wide) table')].filter(t=>t.offsetParent&&t.getBoundingClientRect().width>t.parentElement.getBoundingClientRect().width+2);
                if(document.documentElement.scrollWidth>innerWidth+1||cut.length)bad.push(b.dataset.view+(s?'/'+s.dataset.sub:''));}}return bad}""")
            chk(f"{W}px: every page fits the screen, no table cut off", not bad, bad)
            ctx.close()
        chk("no page errors", not errs, errs[:3])
        br.close()
finally:
    srv.terminate()
    try: srv.wait(timeout=5)
    except Exception: srv.kill()
    shutil.rmtree(DATA, ignore_errors=True)
print()
print("FAIL — " + "; ".join(fails) if fails else "ALL PASS")
