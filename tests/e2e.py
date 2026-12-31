import json, re, time, subprocess, sys
from playwright.sync_api import sync_playwright
from datetime import datetime, timedelta, timezone

now = datetime.now()
def iso(d): return d.astimezone().isoformat()
def ev(i, title, days, hour, dur=1, loc="", allday=False, cal="primary"):
    d = (now + timedelta(days=days)).replace(hour=hour, minute=0, second=0, microsecond=0)
    if allday:
        return {"id": f"e{i}", "summary": title, "status": "confirmed", "start": {"date": d.strftime("%Y-%m-%d")}, "end": {"date": (d+timedelta(days=1)).strftime("%Y-%m-%d")}, "location": loc}
    return {"id": f"e{i}", "summary": title, "status": "confirmed", "start": {"dateTime": iso(d)}, "end": {"dateTime": iso(d+timedelta(hours=dur))}, "location": loc}
EVENTS = [ev(1,"Reunión con Laura",0,12), ev(2,"Sesión preboda Ana y Pablo",1,17,2,"Almería"), ev(3,"Boda Marta y Juan",20,12,8,"Granada",), ev(4,"Videollamada Clara",2,10), ev(5,"Boda Irene y Álvaro",-200,12,8), ev(6,"Peluquero",0,18), ev(7,"Entrega galería",3,0,allday=True)]
EVENTS_BODA = [e for e in EVENTS if "boda" in e["summary"].lower()]
FILES = [
 {"id":"f1","name":"02.CREATIVOS BODAS RV","mimeType":"application/vnd.google-apps.folder"},
 {"id":"f2","name":"CONTRATO ANA Y PABLO.pdf","mimeType":"application/pdf","modifiedTime":"2026-10-27T21:36:45Z","createdTime":"2026-10-27T21:36:45Z","webViewLink":"https://drive.google.com/file/d/1"},
 {"id":"f3","name":"CREATIVO 1-POST.jpg","mimeType":"image/jpeg","modifiedTime":"2026-11-03T12:31:35Z","webViewLink":"https://drive.google.com/file/d/2"},
]
CONTRACTS = [dict(FILES[1]), {"id":"c2","name":"Contrato Lucía y Daniel Firmado.pdf","mimeType":"application/pdf","createdTime":"2025-09-20T11:09:57Z","modifiedTime":"2025-09-20T11:09:57Z","webViewLink":"https://drive.google.com/file/d/3"}]
state = {"created": [], "sheet": {"Ideas": [], "Tareas": [], "Config": [["persona1","Marina"],["persona2",""]], "Entregas": []}, "patched": 0, "cal_added": [], "ins": [], "trashed": []}
# Excel inventado "BODAS CONTRATADAS": años de sección correctos, año de la celda de fecha deliberadamente mal
def _cell(t, green=False, white=False, serial=None):
    c = {"formattedValue": t, "effectiveValue": {"stringValue": t}}
    if serial is not None: c["effectiveValue"] = {"numberValue": serial}
    if green: c["effectiveFormat"] = {"backgroundColor": {"red": 0, "green": 1, "blue": 0}}
    if white: c["effectiveFormat"] = {"backgroundColor": {"red": 1, "green": 1, "blue": 1}}
    return c
def _row(day, name, reserva, pack, apagar, lugar, video, green, white=False):
    wrong = day.replace(year=day.year-1) if not (day.month == 2 and day.day == 29) else day
    serial = (datetime(wrong.year, wrong.month, wrong.day) - datetime(1899,12,30)).days
    vals = [{}, _cell(str(day.day), serial=serial), _cell(name), _cell(reserva), _cell(pack), _cell(apagar, green=green, white=white), _cell(lugar), _cell(video), _cell("")]
    return {"values": vals}
def build_grid():
    d_ok = now - timedelta(days=10); d_late = now - timedelta(days=30); d_fut = now + timedelta(days=40); d_soon = now + timedelta(days=5)
    items = sorted([(d_ok, "Boda Pareja Uno y Dos", "Reserva de 400€", "1600€ pack oro", "A pagar 1200€", "Almería", "sí vídeo", True),
                    (d_late, "Boda Pareja Tres y Cuatro", "Reserva de 300€", "1500€ pack oro", "A pagar 1200€", "Granada", "no hay vídeo", False),
                    (d_soon, "Boda Pareja Siete y Ocho", "Reserva de 400€", "1600€ pack oro", "A pagar 1200€", "Almería", "sí vídeo", False),
                    (d_fut, "Boda Pareja Cinco y Seis", "Reserva de 500€", "2500€ pack oro", "A pagar 2000€", "Murcia", "sí vídeo", False)], key=lambda x: x[0])
    rows = []; y = None
    for d, *rest in items:
        if d.year != y:
            y = d.year; rows.append({"values": [_cell(str(y))]})
        rows.append(_row(d.date(), *rest[:-1], green=rest[-1], white=(rest[-1] is False and d == items[0][0])))
    rows.append({"values": [{}, _cell("CONTACTAR EN ABRIL"), {}, _cell("Nota sin fecha")]})
    return rows
GRID = build_grid()

def handle(route, request):
    u = request.url; m = request.method
    def j(o, code=200): route.fulfill(status=code, content_type="application/json", body=json.dumps(o), headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"*"})
    if m == "OPTIONS": return j({})
    if "calendarList" in u and m == "POST": state["cal_added"].append(json.loads(request.post_data)["id"]); return j({})
    if "calendarList" in u: return j({"items":[{"id":"primary","summary":"Recuerdo Visual","backgroundColor":"#b5655a","accessRole":"owner","primary":True}]})
    if "/events" in u and m == "GET":
        q = re.search(r"[?&]q=([^&]*)", u)
        items = EVENTS_BODA if q else EVENTS
        return j({"items": items + state["created"] if not q else items})
    if "/events" in u and m == "POST":
        b = json.loads(request.post_data); b["id"] = "new%d" % len(state["created"]); b["status"]="confirmed"; state["created"].append(b); return j(b)
    if "/events/" in u and m in ("PUT","DELETE"): return j({}, 200 if m=="PUT" else 204) if m=="PUT" else route.fulfill(status=204, headers={"access-control-allow-origin":"*"})
    if "sheets.googleapis.com" in u:
        if "/spreadsheets/BX1" in u and "includeGridData" in u: return j({"sheets":[{"properties":{"title":"Hoja 2"},"data":[{"rowData":GRID}]}]})
        if re.search(r"/spreadsheets/SH1\?fields=sheets", u) and m == "GET": return j({"sheets":[{"properties":{"title":t}} for t in ["Ideas","Tareas","Config","Entregas"]]})
        if m == "POST" and u.endswith("/spreadsheets"): return j({"spreadsheetId":"SH1"})
        mm = re.search(r"/values/(\w+)!A1:append", u)
        if mm: state["sheet"][mm.group(1)].append(json.loads(request.post_data)["values"][0]); return j({})
        mm = re.search(r"/values/(\w+)!A1:Z2000", u)
        if mm:
            heads = {"Ideas":["id","titulo","descripcion","estado","etiqueta","autor","fecha"],"Tareas":["id","titulo","responsable","limite","hecha","creada"],"Config":["clave","valor"],"Entregas":["id","clave","pareja","fecha","fotos","video","nota"]}
            return j({"values":[heads[mm.group(1)]] + state["sheet"][mm.group(1)]})
        mm = re.search(r"/values/(\w+)!A(\d+)\?valueInputOption", u)
        if mm and m == "PUT":
            t, r = mm.group(1), int(mm.group(2)); rows = state["sheet"][t]; v = json.loads(request.post_data)["values"][0]
            if r-2 < len(rows): rows[r-2] = v
            state["patched"] += 1; return j({})
        return j({})
    GIF = "data:image/gif;base64,R0lGODlhAQABAAAAACw="
    if "/upload/drive/v3/files" in u and m == "POST":
        f = {"id": "U%d" % (len(state["ins"]) + 1), "name": "foto.jpg", "mimeType": "image/jpeg", "thumbnailLink": GIF, "appProperties": {"etiqueta": "Reel"}, "createdTime": "2026-12-26T10:00:00Z"}
        state["ins"].append(f); return j(f)
    if re.search(r"/drive/v3/files/U\d+", u) and m == "PATCH": state["trashed"].append(u.split("/files/")[1].split("?")[0]); state["ins"] = [x for x in state["ins"] if x["id"] not in state["trashed"]]; return j({})
    if re.search(r"/drive/v3/files/[A-Za-z0-9]+\?alt=media", u): return route.fulfill(status=200, headers={"access-control-allow-origin":"*","content-type":"image/gif"}, body=bytes.fromhex("47494638396101000100800000ffffff00000021f90401000000002c00000000010001000002024401003b"))
    if "/export" in u:
        fid = u.split("/files/")[1].split("/")[0]
        dd = (datetime.now() + timedelta(days=5)).strftime("%d-%m-%Y")
        body = IDEAS_HTML if fid == "ID1" else FICHA_HTML.replace("@@", dd)
        return route.fulfill(status=200, headers={"access-control-allow-origin":"*","content-type":"text/html"}, body=body)
    if "/drive/v3/files" in u:
        if "CREATIVOS" in u and "in+parents" not in u: return j({"files":[{"id":"CR","name":"02.CREATIVOS BODAS RV"}]})
        if "%27CR%27+in+parents" in u: return j({"files":[{"id":"c1","name":"CREATIVO 1 POST.jpg","mimeType":"image/jpeg","thumbnailLink":GIF,"webViewLink":"https://drive.google.com/file/d/c1"},{"id":"c2","name":"CREATIVO 3.mov","mimeType":"video/quicktime","webViewLink":"https://drive.google.com/file/d/c2"},{"id":"CB","name":"BUENOS","mimeType":"application/vnd.google-apps.folder"}]})
        if "%27CB%27+in+parents" in u: return j({"files":[{"id":"c3","name":"NEGRITA.jpg","mimeType":"image/jpeg","thumbnailLink":GIF,"webViewLink":"https://drive.google.com/file/d/c3"}]})
        if "Inspiraci" in u and "in+parents" not in u: return j({"files":[{"id":"IN","name":"Recuerdo Visual - Inspiración"}]})
        if "%27IN%27+in+parents" in u: return j({"files":list(state["ins"])})
        if "IDEAS+CONTENIDO" in u: return j({"files":[{"id":"ID1","name":"IDEAS CONTENIDO","webViewLink":"https://docs.google.com/document/d/ID1/edit"}]})
        if "INFORMACI" in u and "in+parents" not in u: return j({"files":[{"id":"RI","name":"INFORMACIÓN DE LAS BODAS"}]})
        if "%27RI%27+in+parents" in u: return j({"files":[{"id":"IY25","name":"2025","mimeType":"application/vnd.google-apps.folder"},{"id":"IY26","name":"2026","mimeType":"application/vnd.google-apps.folder"},{"id":"IY27","name":"2027","mimeType":"application/vnd.google-apps.folder"}]})
        if "%27IY26%27+in+parents" in u: return j({"files":[{"id":"F1","name":"PAREJA SIETE Y OCHO","mimeType":"application/vnd.google-apps.document","modifiedTime":"2026-10-01T10:00:00Z","webViewLink":"https://docs.google.com/document/d/F1/edit"}]})
        if "%27IY27%27+in+parents" in u or "%27IY25%27+in+parents" in u: return j({"files":[]})
        if "CONTRATOS+FIRMADOS" in u: return j({"files":[{"id":"RF","name":"CONTRATOS FIRMADOS"}]})
        if "12.CONTRATOS" in u and "in+parents" not in u: return j({"files":[]})
        if "%27RF%27+in+parents" in u: return j({"files":[{"id":"YF1","name":"2025","mimeType":"application/vnd.google-apps.folder"},{"id":"YF2","name":"2026","mimeType":"application/vnd.google-apps.folder"}]})
        if "%27YF1%27+in+parents" in u: return j({"files":[{"id":"p1","name":"ANA Y PABLO.pdf","mimeType":"application/pdf","modifiedTime":"2025-05-01T10:00:00Z","webViewLink":"https://drive.google.com/file/d/p1"}]})
        if "%27YF2%27+in+parents" in u: return j({"files":[{"id":"p2","name":"LUCIA Y DANIEL.pdf","mimeType":"application/pdf","modifiedTime":"2026-05-01T10:00:00Z","webViewLink":"https://drive.google.com/file/d/p2"},{"id":"p3","name":"MARIA Y FRAN 30-05-2026.pdf","mimeType":"application/pdf","modifiedTime":"2026-04-01T10:00:00Z","webViewLink":"https://drive.google.com/file/d/p3"}]})
        if "BODAS" in u: return j({"files":[{"id":"BX1","name":"BODAS CONTRATADAS","webViewLink":"https://docs.google.com/spreadsheets/d/BX1/edit"}]})
        if "spreadsheet" in u and "name+%3D" in u or "application%2Fvnd.google-apps.spreadsheet" in u: return j({"files":[]}) if not state.get("sheetmade") else j({"files":[{"id":"SH1"}]})
        if "viewedByMeTime" in u: return j({"files":FILES[1:]})
        if "contrato" in u: return j({"files":CONTRACTS})
        return j({"files":FILES})
    return j({})

FICHA_HTML = """<html><body><p><span>PAREJA SIETE Y OCHO &nbsp;@@</span></p><table><tr><td><p>Contacto de la novia</p></td><td><p>600111222</p></td></tr><tr><td><p>Casa del novio</p></td><td><p>Calle Falsa 1, Ciudad</p></td></tr><tr><td><p>Casa de la novia</p></td><td><p>misma casa que novio</p></td></tr><tr><td><p>Ceremonia y celebraci&oacute;n</p></td><td><p>FINCA DE PRUEBA, ALMERIA</p></td></tr></table>
<p>12:30 empieza ceremonia</p><p></p><p>09:00 empezar novio</p><p>11:00 empezar novia</p></body></html>"""
IDEAS_HTML = """<html><body><ol><li><span>Recap del a&ntilde;o</span></li><li><span>Un draw my life </span><span>de nuestra historia</span></li><li><span>Reel de prueba tres</span></li></ol></body></html>"""
PG=[None]
def until(f, t=8):
    e=time.time()+t
    while time.time()<e:
        if f(): return True
        PG[0].wait_for_timeout(200)
    return False

def run():
    srv = subprocess.Popen([sys.executable,"-m","http.server","8123","-d","."], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    errs = []; fails = []
    def check(c, msg):
        print(("OK  " if c else "FAIL"), msg)
        if not c: fails.append(msg)
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(); ctx = b.new_context(viewport={"width":390,"height":844}, device_scale_factor=2)
            ctx.add_init_script("localStorage.setItem('rv_token', JSON.stringify({access_token:'x', expires_at: Date.now()+3600000}));")
            ctx.route(re.compile(r"https://(www\.googleapis\.com|sheets\.googleapis\.com)/.*"), handle)
            pg = ctx.new_page(); PG[0]=pg; pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: m.type=="error" and errs.append(m.text))
            pg.goto("http://localhost:8123/"); pg.wait_for_selector(".ev", timeout=20000); pg.wait_for_timeout(1500)
            t = pg.inner_text("#main")
            check("Reunión con Laura" in t and "Peluquero" in t, "Hoy muestra eventos de hoy")
            check("Próxima boda" in t and ("Marta y Juan" in t or "Siete y Ocho" in t), "Hoy muestra la próxima boda con cuenta atrás")
            pg.screenshot(path="/tmp/rv_hoy.png")
            pg.click("#tabs button[data-k=cal]"); pg.wait_for_selector(".month .d")
            check(pg.locator(".month .d .mc").count() > 0, "Calendario muestra el título de los eventos dentro de cada día")
            pg.screenshot(path="/tmp/rv_cal.png")
            pg.click("[data-act=new-ev]"); pg.fill("#f-t","Prueba nueva"); pg.click("#f-save"); until(lambda: len(state["created"])>=1)
            check(len(state["created"]) == 1 and state["created"][0]["summary"] == "Prueba nueva", "Crear evento envía POST a Google")
            check(state["created"][0]["start"].get("timeZone") == "Europe/Madrid", "Evento con zona horaria Europe/Madrid")
            pg.click("#tabs button[data-k=bodas]"); pg.wait_for_selector("[data-act=boda]")
            check("Marta y Juan" in pg.inner_text("#main") and "Irene y Álvaro" in pg.inner_text("#main"), "Bodas: futuras y pasadas")
            pg.screenshot(path="/tmp/rv_bodas.png")
            pg.click("#tabs button[data-k=files]"); pg.wait_for_selector("text=Mi unidad")
            pg.click("text=Mi unidad"); pg.wait_for_selector(".file")
            check("CONTRATO ANA" in pg.inner_text("#main"), "Archivos lista una carpeta")
            pg.click("text=02.CREATIVOS BODAS RV"); pg.wait_for_selector("[data-act=fav]"); pg.click("[data-act=fav]"); check("Fijada" in pg.inner_text("#main"), "Fijar carpeta")
            pg.click("#tabs button[data-k=mas]"); pg.click("text=Contratos"); pg.wait_for_selector(".cgroup")
            tt = pg.inner_text("#main"); check("2026" in tt and "2025" in tt, "Contratos agrupados por año")
            check("LUCIA Y DANIEL" in tt and "ANA Y PABLO" in tt and "MARIA Y FRAN" in tt, "Contratos lista todos los PDF de la carpeta aunque no pongan «contrato»")
            pg.screenshot(path="/tmp/rv_contratos.png")
            state["sheetmade"] = True
            pg.click("#tabs button[data-k=mas]"); pg.click("text=Ideas de reels"); pg.wait_for_selector("[data-act=new-idea]")
            pg.click("[data-act=new-idea]"); pg.fill("#x-titulo","Reel making of"); pg.click("#x-save"); until(lambda: len(state["sheet"]["Ideas"])>=1)
            check(len(state["sheet"]["Ideas"]) == 1 and state["sheet"]["Ideas"][0][1] == "Reel making of", "Ideas se guardan en la hoja")
            pg.wait_for_timeout(1500); check("Reel making of" in pg.inner_text("#main"), "Idea aparece en la lista")
            until(lambda: "draw my life de nuestra historia" in pg.inner_text("#main"))
            im = pg.inner_text("#main"); check("Recap del año" in im and "Reel de prueba tres" in im and "draw my life de nuestra historia" in im, "Ideas: salen las del documento IDEAS CONTENIDO")
            pg.click("text=draw my life"); pg.select_option("#x-estado", "grabando"); pg.click("#x-save")
            until(lambda: any(r[0].startswith("d_") for r in state["sheet"]["Ideas"]))
            check(any(r[0].startswith("d_") and r[3] == "grabando" for r in state["sheet"]["Ideas"]), "Cambiar el estado de una idea del documento lo guarda en la app")
            pg.wait_for_timeout(1200); check(sum("draw my life" in x for x in [pg.inner_text("#main")]) == 1 and pg.locator(".ev", has_text="draw my life").inner_text().count("grabando") == 1, "La idea del documento no se duplica y muestra su estado")
            pg.click("#tabs button[data-k=mas]"); pg.click("text=Tareas"); pg.wait_for_selector("[data-act=new-task]")
            pg.click("[data-act=new-task]"); pg.fill("#x-titulo","Llamar a Clara"); pg.click("#x-save"); until(lambda: len(state["sheet"]["Tareas"])>=1)
            check(len(state["sheet"]["Tareas"]) == 1, "Tarea guardada en la hoja")
            pg.click(".check"); until(lambda: state["sheet"]["Tareas"][0][4]=="1"); check(state["sheet"]["Tareas"][0][4] == "1", "Marcar tarea hecha")
            pg.screenshot(path="/tmp/rv_tareas.png")
            # sin sesión
            ctx2 = b.new_context(viewport={"width":390,"height":844}); p2 = ctx2.new_page(); p2.goto("http://localhost:8123/"); p2.wait_for_selector("[data-act=login]")
            check(True, "Sin sesión muestra botón de Google")
            # Hoy: tarjetas de entregas y cobros
            pg.click("#tabs button[data-k=hoy]"); pg.wait_for_selector(".stat"); pg.wait_for_timeout(1500)
            ht = pg.inner_text("#main"); check("Entregas pendientes" in ht and "Cobros" in ht, "Hoy muestra tarjetas de Entregas y Cobros")
            check("Pareja Tres" not in ht, "Hoy no vuelca nombres de clientes en las tarjetas")
            check("Siete y Ocho" in pg.inner_text(".hero"), "Hoy: la boda más cercana puede venir del Excel aunque no esté en el calendario")
            pg.wait_for_function("document.querySelector('.hero').innerText.includes('12:30')", timeout=8000)
            check("12:30" in pg.inner_text(".hero") and "FINCA DE PRUEBA" in pg.inner_text(".hero"), "Hoy: la próxima boda muestra hora y lugar de su ficha")
            pg.click(".hero"); pg.wait_for_selector(".sheet"); sh = pg.inner_text(".sheet")
            check("FINCA DE PRUEBA" in sh and "600111222" in sh and sh.index("09:00") < sh.index("11:00") < sh.index("12:30"), "La ficha de la boda sale completa y con el horario ordenado")
            check(pg.locator(".sheet a[href^='tel:']").count() >= 1, "Los teléfonos de la ficha son enlaces para llamar")
            pg.click(".sheet [data-act=close]")
            # Modo boda (vista previa con #boda) y buscador general
            pg.goto("http://localhost:8123/#boda"); pg.reload(); pg.wait_for_selector(".bm", timeout=15000); pg.wait_for_function("document.querySelector('.bm').innerText.includes('FINCA')", timeout=8000)
            bm = pg.inner_text(".bm"); check("MODO BODA" in bm.upper() and "Siete y Ocho" in bm and "12:30" in bm and "Baterías" not in bm, "Modo boda: nombre, ceremonia y horario, sin lista de equipo")
            check("DIRECCIONES" in bm.upper() and "Calle Falsa 1" in bm and "Misma casa" in bm and pg.locator(".bm .dirs a").count() == 2 and "Calle%20Falsa%201" in pg.locator(".bm .dirs a").nth(1).get_attribute("href"), "Modo boda: direcciones de las casas, con «misma casa» apuntando a la otra")
            check(pg.locator(".bm a[href^='tel:']").count() == 1 and pg.locator(".bm .acts a[href*='maps.google']").count() == 1, "Modo boda: botones de llamar e ir al sitio")
            pg.wait_for_timeout(1300); pg.screenshot(path="/tmp/rv_bm.png")
            pg.goto("http://localhost:8123/"); pg.reload(); pg.wait_for_selector(".hero", timeout=15000)
            pg.click("header .srch"); pg.wait_for_selector("#gq"); pg.fill("#gq", "siete"); pg.wait_for_function("document.querySelector('#gr').innerText.includes('Siete y Ocho')", timeout=8000)
            gt = pg.inner_text("#gr"); check("Bodas" in gt and "Ficha" in gt, "Buscador: encuentra bodas y fichas")
            pg.fill("#gq", "draw my"); pg.wait_for_function("document.querySelector('#gr').innerText.includes('Ideas')", timeout=8000); check(True, "Buscador: encuentra ideas")
            pg.fill("#gq", "lucia"); pg.wait_for_function("document.querySelector('#gr').innerText.includes('Contratos')", timeout=8000); check(True, "Buscador: encuentra contratos")
            pg.click("#tabs button[data-k=hoy]"); pg.wait_for_selector(".hero")
            check("recuerdovisual31@gmail.com" in state["cal_added"], "La app añade sola el calendario compartido de la empresa")
            # Bodas: mezcla calendario y Excel
            pg.click("#tabs button[data-k=bodas]"); pg.wait_for_selector("[data-act=boda]"); pg.wait_for_function("document.querySelector('#main').innerText.includes('Cinco y Seis')", timeout=8000)
            bt = pg.inner_text("#main"); check("Marta y Juan" in bt and "Pareja Siete y Ocho" in bt and "Pareja Cinco y Seis" in bt, "Bodas une las del calendario con las del Excel")
            # Creativos: oficiales (Drive) e inspiración (subida desde la app)
            pg.click("#tabs button[data-k=mas]"); pg.click("[data-act=go][data-t=creativos]"); pg.wait_for_selector(".gal .gt")
            check(pg.locator(".gal .gt").count() == 3 and "BUENOS" in pg.inner_text("#main"), "Creativos oficiales: salen los de la carpeta, también los de subcarpetas")
            pg.wait_for_timeout(700); pg.screenshot(path="/tmp/rv_cr.png")
            pg.click(".gt >> nth=0"); pg.wait_for_selector(".sheet .vwr img", timeout=8000); pg.click(".sheet [data-act=close]")
            pg.click("[data-act=crtab][data-t=ins]"); pg.wait_for_selector("[data-act=cr-add]"); pg.click("[data-act=cr-add]"); pg.wait_for_selector("#cr-f")
            from PIL import Image as _I; _I.new("RGB", (2400, 1600), (200, 120, 90)).save("/tmp/foto_test.jpg")
            pg.set_input_files("#cr-f", "/tmp/foto_test.jpg"); pg.click("#cr-go"); until(lambda: len(state["ins"]) == 1)
            pg.wait_for_selector("[data-act=cri]"); check(len(state["ins"]) == 1 and pg.locator("[data-act=cri]").count() == 1, "Inspiración: subir una foto desde la app")
            pg.once("dialog", lambda d: d.accept()); pg.click("[data-act=cri]"); pg.wait_for_selector("#cr-del"); pg.click("#cr-del"); until(lambda: len(state["trashed"]) == 1)
            pg.wait_for_timeout(800)
            check(pg.locator("[data-act=cri]").count() == 0, "Inspiración: borrar una foto la manda a la papelera y desaparece")
            pg.click("#tabs button[data-k=bodas]")
            # Mapa de bodas por provincia
            pg.click("[data-act=go][data-t=mapa]"); pg.wait_for_selector(".mapcard svg path.prov.main"); pg.click("[data-act=myear][data-y=todos]"); pg.wait_for_selector(".mtot")
            pg.wait_for_timeout(1200); mt = pg.inner_text("#main")
            check(pg.locator(".mtot b").inner_text().strip() == "4" and pg.locator(".mrow", has_text="Almería").locator("b").inner_text().strip() == "2", "Mapa: cuenta las bodas por provincia (Almería 2 de 4)")
            check(pg.locator("circle.pin").count() >= 3, "Mapa: hay un pin por cada municipio con bodas")
            pg.screenshot(path="/tmp/rv_mapa.png")
            pg.click(".mrow >> text=Almería"); pg.wait_for_selector(".sheet"); check("Pareja Uno y Dos" in pg.inner_text(".sheet") and "Pareja Siete y Ocho" in pg.inner_text(".sheet"), "Mapa: al tocar una provincia salen sus bodas")
            pg.click(".sheet [data-act=close]")
            pg.click("#tabs button[data-k=bodas]"); pg.wait_for_selector("[data-act=boda],[data-act=xbd]")
            # Cobros desde el Excel
            pg.click("#tabs button[data-k=bodas]"); pg.wait_for_selector(".seg"); pg.click(".seg button:has-text('Cobros')"); pg.wait_for_selector(".cob")
            ct = pg.inner_text("#main")
            check("Pareja Cinco y Seis" in ct and "Pareja Tres y Cuatro" in ct and "Pareja Uno y Dos" not in ct, "Cobros pendientes: solo las no verdes")
            check("Ingresado en" in ct and "que ya están ingresadas" in ct, "Cobros no cuenta las reservas como pendientes")
            check("1.200 €" in ct and "Sin cobrar" in ct, "Cobros marca la boda hecha sin cobrar con su importe")
            check("Nota sin fecha" not in ct, "Cobros ignora filas sin fecha")
            pg.screenshot(path="/tmp/rv_cobros.png")
            pg.click("[data-act=cf][data-k=cobr]"); pg.wait_for_selector(".cob"); check("Pareja Uno y Dos" in pg.inner_text("#main") and "Pareja Cinco" not in pg.inner_text("#main"), "Cobros cobradas: la verde")
            pg.click(".cob"); pg.wait_for_selector(".kv"); check("Reserva de 400€" in pg.inner_text(".sheet"), "Detalle de cobro muestra los datos del Excel"); pg.click(".sheet [data-act=close]")
            # Entregas
            pg.click(".seg button:has-text('Entregas')"); pg.wait_for_selector("[data-act=ent-new]"); pg.wait_for_timeout(1500)
            check("Por seleccionar" in pg.inner_text("#main") and "Por revisar" in pg.inner_text("#main"), "Entregas: fases de fotos y vídeo")
            pg.click(".sug [data-act=ent-add] >> nth=0"); until(lambda: len(state["sheet"]["Entregas"])>=1)
            check(len(state["sheet"]["Entregas"]) == 1, "Entregas: añadir boda reciente del Excel a la hoja")
            pg.wait_for_selector(".ent-ok, [data-act=ent-next]"); pg.screenshot(path="/tmp/rv_entregas.png")
            pg.click("[data-act=ent-next] >> nth=0"); until(lambda: state["sheet"]["Entregas"][0][4] == "editar")
            check(state["sheet"]["Entregas"][0][4] == "editar", "Entregas: avanzar fotos a «Por editar»")
            pg.click("[data-act=ent-next][data-a=fotos]"); until(lambda: state["sheet"]["Entregas"][0][4] == "revisar")
            pg.click("[data-act=ent-next][data-a=fotos]"); pg.wait_for_timeout(150)
            check(pg.locator("body > canvas").count() == 1 and state["sheet"]["Entregas"][0][4] == "entregado", "Confeti al pasar una entrega a «Entregado»")
            pg.wait_for_timeout(2200); check(pg.locator("body > canvas").count() == 0, "El confeti se quita solo")
            # deslizar hacia abajo para actualizar
            pg.click("#tabs button[data-k=hoy]"); pg.wait_for_timeout(500); pg.evaluate("window.scrollTo(0,0); window.__mark=1")
            pg.evaluate("""()=>{const mk=(t,y)=>{const tc=new Touch({identifier:1,target:document.body,clientX:100,clientY:y});return new TouchEvent(t,{touches:t==='touchend'?[]:[tc],changedTouches:[tc],bubbles:true})};
              dispatchEvent(mk('touchstart',100)); dispatchEvent(mk('touchmove',300)); dispatchEvent(mk('touchend',300));}""")
            pg.wait_for_function("window.__mark===undefined", timeout=8000)
            check(True, "Deslizar hacia abajo recarga la app")
            pg.wait_for_selector(".ev", timeout=20000)
            # sesión larga: sin token válido, solo sid -> el servidor da uno nuevo
            WK = {"refresh":0,"exchange":0,"logout":0}
            def wk(route, request):
                h={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"*"}
                if request.method=="OPTIONS": return route.fulfill(status=204, headers=h)
                u=request.url
                if u.endswith("/refresh"): WK["refresh"]+=1; return route.fulfill(status=200, content_type="application/json", headers=h, body=json.dumps({"access_token":"nuevo","expires_in":3600}))
                if u.endswith("/exchange"): WK["exchange"]+=1; return route.fulfill(status=200, content_type="application/json", headers=h, body=json.dumps({"sid":"a"*64,"access_token":"tok","expires_in":3600}))
                if u.endswith("/logout"): WK["logout"]+=1; return route.fulfill(status=200, content_type="application/json", headers=h, body="{}")
                route.fulfill(status=404, headers=h)
            ctx3 = b.new_context(viewport={"width":390,"height":844})
            ctx3.add_init_script("if(!localStorage.getItem('rv_sid')) localStorage.setItem('rv_sid','"+"a"*64+"');")
            ctx3.route(re.compile(r"https://(www\.googleapis\.com|sheets\.googleapis\.com)/.*"), handle)
            ctx3.route(re.compile(r"https://rv-auth\..*"), wk)
            p3 = ctx3.new_page(); PG[0]=p3; p3.goto("http://localhost:8123/"); p3.wait_for_selector(".ev", timeout=20000)
            check(WK["refresh"]>=1, "Con sesión larga y sin token pide uno nuevo al servidor")
            check(p3.evaluate("JSON.parse(localStorage.getItem('rv_token')).access_token") == "nuevo", "Token renovado guardado")
            # regreso de Google con ?code
            ctx4 = b.new_context(viewport={"width":390,"height":844})
            ctx4.add_init_script("localStorage.setItem('rv_state','abc');")
            ctx4.route(re.compile(r"https://(www\.googleapis\.com|sheets\.googleapis\.com)/.*"), handle)
            ctx4.route(re.compile(r"https://rv-auth\..*"), wk)
            p4 = ctx4.new_page(); PG[0]=p4; p4.goto("http://localhost:8123/?code=xyz&state=abc"); p4.wait_for_selector(".ev", timeout=20000)
            check(WK["exchange"]==1 and p4.evaluate("localStorage.getItem('rv_sid')")=="a"*64, "Regreso de Google canjea el código y guarda la sesión larga")
            p4.evaluate("document.querySelector('[data-act=logout]') && 0")
            # cerrar sesión borra la sesión larga
            p4.evaluate("import('./js/google.js').then(g=>g.logout())"); p4.wait_for_timeout(800)
            check(WK["logout"]==1 and p4.evaluate("localStorage.getItem('rv_sid')") is None, "Cerrar sesión avisa al servidor y borra la sesión")
            # xss
            EVENTS.append({"id":"x","summary":"<img src=x onerror=window.__xss=1>","status":"confirmed","start":{"dateTime":iso(now.replace(hour=20))},"end":{"dateTime":iso(now.replace(hour=21))}})
            pg.click("#tabs button[data-k=hoy]"); pg.wait_for_timeout(2000)
            check(pg.evaluate("window.__xss") is None, "Títulos de evento escapados (sin XSS)")
            EVENTS.pop()
            # ---- versión de escritorio ----
            ctxd = b.new_context(viewport={"width":1440,"height":900})
            ctxd.add_init_script("localStorage.setItem('rv_token', JSON.stringify({access_token:'x', expires_at: Date.now()+3600000}));")
            ctxd.route(re.compile(r"https://(www\.googleapis\.com|sheets\.googleapis\.com)/.*"), handle)
            pd = ctxd.new_page(); PG[0]=pd; pd.on("pageerror", lambda e: errs.append("DESK " + str(e))); pd.on("console", lambda m: m.type=="error" and errs.append("DESK " + m.text))
            pd.goto("http://localhost:8123/"); pd.wait_for_selector(".dk-top", timeout=20000); pd.wait_for_timeout(3200)
            pd.screenshot(path="/tmp/dk_hoy.png")
            check(pd.locator("#side").count()==1 and pd.locator("#aurora").count()==1, "Escritorio: barra lateral y fondo de luces")
            check(pd.locator("nav.tabs").is_hidden() and pd.locator("header.top").is_hidden(), "Escritorio: sin barra inferior ni cabecera móvil")
            check(pd.locator(".dstat").count()==4 and pd.locator(".wk-d").count()==7 and pd.locator(".mb").count()==12, "Escritorio: inicio con 4 cifras, semana y 12 meses")
            check("Hola" in pd.inner_text(".dk-greet") and "Picu" in pd.inner_text(".dk-greet"), "Escritorio: saludo Hola Picu")
            pd.mouse.move(700, 300); pd.mouse.move(720, 320); pd.wait_for_timeout(400)
            check(pd.locator(".dk-hero").count()==1, "Escritorio: tarjeta de próxima boda con anillo")
            for tb in ["cal","bodas","entregas","cobros","mapa","contratos","files","creativos","ideas","tareas","ajustes","buscar"]:
                pd.click(f"#side [data-t={tb}]"); pd.wait_for_timeout(1700)
                pd.screenshot(path=f"/tmp/dk_{tb}.png")
                check(pd.evaluate("document.body.dataset.tab")==tb, "Escritorio: sidebar abre " + tb)
            pd.click("#side [data-t=hoy]"); pd.wait_for_timeout(800)
            pd.keyboard.press("2"); pd.wait_for_timeout(600)
            check(pd.evaluate("document.body.dataset.tab")=="cal", "Escritorio: atajo 2 abre el calendario")
            pd.keyboard.press("ArrowRight"); pd.wait_for_timeout(900)
            pd.keyboard.press("/"); pd.wait_for_timeout(600)
            check(pd.evaluate("document.body.dataset.tab")=="buscar", "Escritorio: atajo / abre el buscador")
            pd.keyboard.press("Escape"); pd.click("#side [data-t=hoy]"); pd.wait_for_selector(".dk-hero"); pd.wait_for_timeout(400)
            pd.click(".dk-hero"); pd.wait_for_selector(".sheet", timeout=5000); pd.wait_for_timeout(700)
            pd.screenshot(path="/tmp/dk_sheet.png")
            pd.keyboard.press("Escape"); pd.wait_for_timeout(300)
            check(pd.locator(".sheet").count()==0, "Escritorio: Esc cierra la ventana")
            pd.set_viewport_size({"width":900,"height":800}); pd.wait_for_timeout(1500)
            check(pd.locator("#side").count()==0 and pd.locator("nav.tabs").is_visible(), "Escritorio: al estrechar la ventana vuelve a la vista móvil")
            b.close()
    finally:
        srv.terminate()
    real = [e for e in errs if "favicon" not in e and "Failed to load resource" not in e]
    check(not real, "Sin errores de consola: %s" % real[:3])
    print("FALLOS:", len(fails)); sys.exit(1 if fails else 0)
run()
