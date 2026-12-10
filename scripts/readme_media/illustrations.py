"""Genera el diagrama «cómo funciona» (SVG) y la imagen social (PNG), en inglés y en español.

Uso (desde backend/, que tiene Playwright): python illustrations.py OUT_DIR
La imagen social (`social-en.png` y `social-es.png`, 1280×640) es la que se ve al compartir un
enlace: la inglesa se sube a mano en GitHub (Settings → Social preview) y la web usa la de su
idioma en Open Graph y Twitter. Se monta en HTML con la fuente Geist de la web
(`site/assets/fonts/geist-latin-wght-normal.woff2`, incrustada) y Playwright la pasa a PNG.
"""

import base64
import sys
from pathlib import Path
from xml.sax.saxutils import escape

OUT = Path(sys.argv[1])
FONT = "'Segoe UI', 'Helvetica Neue', Arial, sans-serif"

TEXT = {
    "en": {
        "title": ("Your whole job search,", "in one app"),
        "any": "For any profession.",
        "sub": "Your AI agent reads and writes. You decide, and nothing is sent without your click.",
        "job": ("Data Engineer", "Example job"),
        "reqs": [
            ("Python and SQL", "Evidence: 3+ years in your experience"),
            ("Snowflake", "Evidence: your most recent role"),
            ("AWS certification", "Evidence: your certifications"),
        ],
        "gap": ("Kafka", "Gap: not in your profile, so not written"),
        "social": ("Free · open source · your data on your computer", "diegoprieto23.github.io/candidatai"),
        "how_title": "How it works",
        "lanes": ["You", "Your AI agent", "CandidatAI"],
        "cards": [
            # (paso, quién: 0 tú, 1 agente, 2 app, título, detalle)
            ("1", 2, "Jobs come in", "ATS APIs, alerts from your\nmailboxes, button, portals"),
            ("2", 1, "Extract & assess", "structured data and a\nreasoned fit verdict"),
            ("3", 0, "Review","approve or discard with\nan explained 0-100 score"),
            ("4", 1, "Write the CV", "every line cites evidence\nfrom your profile"),
            ("5", 2, "Verify & render", "independent check, your\ntemplate, PDF in seconds"),
            ("6", 0, "Apply", "the app fills the form;\nonly you press Send"),
            ("7", 2, "Track", "board, calendar,\nfollow-ups, results"),
            ("8", 1, "Interviews", "prep plan, mock interview,\nnegotiation script"),
        ],
        "foot": "The app never calls an LLM · nothing leaves without your confirmation · your data stays in data/",
    },
    "es": {
        "title": ("Toda tu búsqueda de empleo,", "en una app"),
        "any": "Para cualquier profesión.",
        "sub": "Tu agente de IA lee y escribe. Tú decides, y nada se envía sin tu clic.",
        "job": ("Data Engineer", "Oferta de ejemplo"),
        "reqs": [
            ("Python y SQL", "Evidencia: más de 3 años en tu experiencia"),
            ("Snowflake", "Evidencia: tu puesto más reciente"),
            ("Certificación de AWS", "Evidencia: tus certificaciones"),
        ],
        "gap": ("Kafka", "Hueco: no está en tu perfil, no se escribe"),
        "social": ("Gratis · código abierto · tus datos en tu equipo", "diegoprieto23.github.io/candidatai"),
        "how_title": "Cómo funciona",
        "lanes": ["Tú", "Tu agente de IA", "CandidatAI"],
        "cards": [
            ("1", 2, "Entran ofertas", "APIs de ATS, alertas de tus\nbuzones, botón, portales"),
            ("2", 1, "Extrae y valora", "datos estructurados y\nuna valoración razonada"),
            ("3", 0, "Revisar","apruebas o descartas con\nun score 0-100 explicado"),
            ("4", 1, "Redacta el CV", "cada línea cita su\nevidencia de tu perfil"),
            ("5", 2, "Verifica y renderiza", "comprobación independiente,\ntu plantilla, PDF en segundos"),
            ("6", 0, "Candidatura", "la app rellena el formulario;\nsolo tú pulsas Enviar"),
            ("7", 2, "Seguimiento", "tablero, calendario,\nseguimientos, resultados"),
            ("8", 1, "Entrevistas", "plan, simulacro y\nguion de negociación"),
        ],
        "foot": "La app nunca llama a un LLM · nada sale sin tu confirmación · tus datos se quedan en data/",
    },
}

TEAL = "#0F766E"  # docs/brand


LANE_COLORS = [
    ("#FEF3C7", "#B45309", "#92400E"),  # tú: ámbar
    ("#EDE9FE", "#6D28D9", "#5B21B6"),  # agente: violeta
    ("#D5F0EC", TEAL, "#0B4F4B"),  # app: verde azulado
]
LANE_ICONS = [
    # persona
    '<circle cx="0" cy="-6" r="6" fill="none" stroke="currentColor" stroke-width="2"/>'
    '<path d="M-10 10 a10 9 0 0 1 20 0" fill="none" stroke="currentColor" stroke-width="2"/>',
    # chispa (agente)
    '<path d="M0 -12 L3 -3 L12 0 L3 3 L0 12 L-3 3 L-12 0 L-3 -3 Z" fill="currentColor"/>',
    # caja (app)
    '<rect x="-10" y="-10" width="20" height="20" rx="4" fill="none" stroke="currentColor" stroke-width="2"/>'
    '<path d="M-10 -3 h20" stroke="currentColor" stroke-width="2"/>',
]


def how(lang: str) -> str:
    t = TEXT[lang]
    w, h = 1560, 520
    lane_y = [96, 226, 356]
    lane_h = 112
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" '
        f'role="img" aria-label="{escape(t["how_title"])}">',
        "<style>"
        ".bg{fill:#ffffff}.title{fill:#18181B}.muted{fill:#52525B}.card{fill:#ffffff;stroke:#E4E4E7}"
        ".arrow{stroke:#A1A1AA}.lanelabel{fill:#3F3F46}"
        "@media (prefers-color-scheme: dark){.bg{fill:#0D1117}.title{fill:#F4F4F5}.muted{fill:#A1A1AA}"
        ".card{fill:#161B22;stroke:#30363D}.arrow{stroke:#6E7681}.lanelabel{fill:#D4D4D8}"
        ".lane{fill-opacity:0.10}.cardtitle{fill:#F4F4F5}.carddetail{fill:#A1A1AA}}"
        "</style>",
        f'<rect class="bg" width="{w}" height="{h}" rx="16"/>',
        f'<g font-family="{FONT}">',
        f'<text class="title" x="40" y="56" font-size="28" font-weight="800">{escape(t["how_title"])}</text>',
    ]
    for i, (fill, stroke, _text) in enumerate(LANE_COLORS):
        y = lane_y[i]
        parts.append(
            f'<rect class="lane" x="24" y="{y}" width="{w - 48}" height="{lane_h}" rx="14" '
            f'fill="{fill}" fill-opacity="0.55"/>'
        )
        parts.append(
            f'<g transform="translate(64,{y + lane_h / 2:.0f})" color="{stroke}" style="color:{stroke}">'
            f"{LANE_ICONS[i]}</g>"
        )
        parts.append(
            f'<text class="lanelabel" x="88" y="{y + lane_h / 2 + 6:.0f}" font-size="17" '
            f'font-weight="700">{escape(t["lanes"][i])}</text>'
        )
    card_w, card_h = 156, 92
    x0, step = 214, 166
    centers = []
    for n, (num, lane, title, detail) in enumerate(t["cards"]):
        x = x0 + n * step
        y = lane_y[lane] + (lane_h - card_h) / 2
        stroke = LANE_COLORS[lane][1]
        centers.append((x, y, lane))
        lines = detail.split("\n")
        parts.append(
            f'<g transform="translate({x},{y:.0f})">'
            f'<rect class="card" width="{card_w}" height="{card_h}" rx="10" stroke-width="1.5"/>'
            f'<rect width="5" height="{card_h}" rx="2.5" fill="{stroke}"/>'
            f'<circle cx="22" cy="20" r="11" fill="{stroke}"/>'
            f'<text x="22" y="25" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">{num}</text>'
            f'<text class="title cardtitle" x="40" y="25" font-size="13.5" font-weight="700">{escape(title)}</text>'
            + "".join(
                f'<text class="muted carddetail" x="14" y="{52 + 17 * k}" font-size="11">{escape(line)}</text>'
                for k, line in enumerate(lines)
            )
            + "</g>"
        )
    for (x1, y1, l1), (x2, y2, l2) in zip(centers, centers[1:]):
        # En ángulo: baja (o sube) desde el borde de la tarjeta y entra por la izquierda de la siguiente.
        sx = x1 + card_w - 28
        sy = y1 + card_h if l2 > l1 else y1
        ex, ey = x2, y2 + card_h / 2
        parts.append(
            f'<path class="arrow" d="M{sx:.0f} {sy:.0f} V{ey - (8 if l2 > l1 else -8):.0f} '
            f'Q{sx:.0f} {ey:.0f} {sx + 8:.0f} {ey:.0f} H{ex - 4:.0f}" fill="none" stroke-width="2"/>'
            f'<path class="arrow" d="M{ex - 11:.0f} {ey - 5:.0f} L{ex - 4:.0f} {ey:.0f} L{ex - 11:.0f} {ey + 5:.0f}" '
            f'fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
        )
    parts.append(
        f'<text class="muted" x="{w / 2:.0f}" y="{h - 22}" text-anchor="middle" font-size="14">'
        f'{escape(t["foot"])}</text>'
    )
    parts.append("</g></svg>\n")
    return "\n".join(parts)


# La imagen social (variante B, elegida en diciembre de 2026): el estilo del panel de cierre de la
# web (fondo oscuro con la aurora, fuente Geist) y una tarjeta de encaje de ejemplo.
GEIST = Path(__file__).resolve().parents[2] / "site" / "assets" / "fonts" / "geist-latin-wght-normal.woff2"
LOGO = (
    '<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#0f766e"/>'
    '<path d="M12 64 C12 47 20.5 40.5 32 40.5 C43.5 40.5 52 47 52 64 Z" fill="#fff"/>'
    '<polygon points="32.00,9.40 34.74,11.76 38.30,11.09 39.50,14.50 42.91,15.70 42.24,19.26 44.60,22.00 '
    "42.24,24.74 42.91,28.30 39.50,29.50 38.30,32.91 34.74,32.24 32.00,34.60 29.26,32.24 25.70,32.91 "
    "24.50,29.50 21.09,28.30 21.76,24.74 19.40,22.00 21.76,19.26 21.09,15.70 24.50,14.50 25.70,11.09 "
    '29.26,11.76" fill="#fff" stroke="#fff" stroke-width="2.6" stroke-linejoin="round"/>'
    '<path d="M26.4 21.6 L30.4 25.6 L37.8 18.2" fill="none" stroke="#0f766e" stroke-width="3.6" '
    'stroke-linecap="round" stroke-linejoin="round"/></svg>'
)
CHECK = (
    '<svg viewBox="0 0 24 24" fill="none" stroke="#5eead4" stroke-width="2.2" stroke-linecap="round" '
    'stroke-linejoin="round"><path d="M12 2.5l2.4 1.8 3-.2.9 2.9 2.5 1.7-1 2.8 1 2.8-2.5 1.7-.9 2.9-3-.2'
    'L12 21.5l-2.4-1.8-3 .2-.9-2.9-2.5-1.7 1-2.8-1-2.8 2.5-1.7.9-2.9 3 .2z"/><path d="M8.6 12.2l2.3 2.3 '
    '4.5-4.6"/></svg>'
)
WARN = (
    '<svg viewBox="0 0 24 24" fill="none" stroke="#fbbf77" stroke-width="2.2" stroke-linecap="round" '
    'stroke-linejoin="round"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/></svg>'
)
SOCIAL_CSS = """
body { margin: 0; }
.card { position: relative; width: 1280px; height: 640px; overflow: hidden; background: #0a1211;
  color: #e6efed; font-family: "Geist", "Segoe UI", sans-serif; }
.aurora i { position: absolute; border-radius: 50%; filter: blur(90px); }
.aurora i:nth-child(1) { width: 620px; height: 540px; left: -120px; top: -220px; background: #2dd4bf; opacity: .42; }
.aurora i:nth-child(2) { width: 600px; height: 520px; right: -140px; bottom: -280px; background: #38bdf8; opacity: .38; }
.aurora i:nth-child(3) { width: 520px; height: 420px; left: 520px; top: 120px; background: #a78bfa; opacity: .3; }
.brand { display: flex; align-items: center; gap: 18px; }
.brand svg { width: 64px; height: 64px; }
.brand b { font-size: 46px; font-weight: 700; letter-spacing: -1.4px; }
.brand b span { color: #5eead4; }
.left { position: absolute; left: 80px; top: 70px; width: 560px; }
h1 { margin: 54px 0 0; font-size: 54px; line-height: 1.05; letter-spacing: -1.8px; font-weight: 700; }
h1 em { font-style: normal; color: #5eead4; }
.sub { width: 580px; margin: 22px 0 0; font-size: 23px; line-height: 1.4; color: #cfdcd9; }
.sub b { color: #e6efed; }
.report { position: absolute; right: 70px; top: 78px; width: 470px; padding: 26px 28px; border-radius: 20px;
  background: rgb(16 27 26 / .72); border: 1px solid rgb(230 239 237 / .14);
  box-shadow: 0 30px 70px -30px rgb(0 0 0 / .7); backdrop-filter: blur(14px); }
.report header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
h2 { margin: 0; font-size: 25px; font-weight: 650; }
h2 small { display: block; font-size: 15px; font-weight: 500; color: #97a9a6; margin-top: 3px; }
.fit { font-size: 46px; font-weight: 700; color: #5eead4; line-height: 1; }
.fit small { font-size: 17px; color: #97a9a6; font-weight: 500; }
ul { list-style: none; padding: 0; margin: 20px 0 0; display: grid; gap: 12px; }
li { display: grid; grid-template-columns: 26px 1fr; gap: 2px 10px; font-size: 18px; }
li svg { width: 22px; height: 22px; grid-row: span 2; margin-top: 1px; }
li b { font-weight: 600; }
li span { color: #97a9a6; font-size: 15px; }
li.gap b { color: #fbbf77; }
.foot { position: absolute; left: 80px; right: 70px; bottom: 44px; display: flex;
  justify-content: space-between; font-size: 21px; color: #97a9a6; }
"""


def social(lang: str) -> str:
    """La imagen social (1280×640), en HTML: la frase a la izquierda y la tarjeta de encaje a la derecha."""
    t = TEXT[lang]
    font = base64.b64encode(GEIST.read_bytes()).decode()
    reqs = "".join(f"<li>{CHECK}<b>{escape(b)}</b><span>{escape(s)}</span></li>" for b, s in t["reqs"])
    gap = f'<li class="gap">{WARN}<b>{escape(t["gap"][0])}</b><span>{escape(t["gap"][1])}</span></li>'
    return f"""<!DOCTYPE html><html lang="{lang}"><head><meta charset="utf-8"><style>
@font-face {{ font-family: "Geist"; src: url(data:font/woff2;base64,{font}) format("woff2"); font-weight: 100 900; }}
{SOCIAL_CSS}</style></head><body><div class="card">
<div class="aurora"><i></i><i></i><i></i></div>
<div class="left"><div class="brand">{LOGO}<b>Candidat<span>AI</span></b></div>
<h1>{escape(t["title"][0])} <em>{escape(t["title"][1])}</em></h1>
<p class="sub"><b>{escape(t["any"])}</b> {escape(t["sub"])}</p></div>
<div class="report"><header><h2>{escape(t["job"][0])}<small>{escape(t["job"][1])}</small></h2>
<span class="fit">78<small>/100</small></span></header><ul>{reqs}{gap}</ul></div>
<div class="foot"><span>{escape(t["social"][0])}</span><span>{escape(t["social"][1])}</span></div>
</div></body></html>"""


def render_png(html: str, target: Path) -> None:
    from playwright.sync_api import sync_playwright  # noqa: PLC0415

    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1280, "height": 640})
        page.set_content(html)
        page.evaluate("document.fonts.ready")
        page.screenshot(path=str(target))
        browser.close()


OUT.mkdir(parents=True, exist_ok=True)
for lang in ("en", "es"):
    name = "how-it-works" if lang == "en" else "como-funciona"
    (OUT / f"{name}-{lang}.svg").write_text(how(lang), encoding="utf-8")
    render_png(social(lang), OUT / f"social-{lang}.png")
print("ok")
