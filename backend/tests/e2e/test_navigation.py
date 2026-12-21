"""La barra lateral: sus entradas, y lo que salió de ella se alcanza desde su sección nueva."""

import os
import re
from pathlib import Path

import pytest
from playwright.sync_api import Page, Route, expect

from tests.e2e.harness import AppServer, t

pytestmark = pytest.mark.e2e


def test_the_entries_and_each_section_opens_its_tabs(page: Page, demo_app: AppServer) -> None:
    page.goto("/")
    nav = page.get_by_role("navigation", name=t("nav.mainNav"))
    expected = [
        "home",
        "profile",
        "search",
        "inbox",
        "processes",
        "calendar",
        "replies",
        "funnel",
        "agent",
    ]
    links = nav.get_by_role("link")
    expect(links).to_have_count(len(expected))
    for index, entry in enumerate(expected):
        expect(links.nth(index)).to_contain_text(t(f"nav.entries.{entry}"))

    # Mi perfil: Skills y Plantillas.
    nav.get_by_role("link", name=re.compile(t("nav.entries.profile"))).click()
    tabs = page.get_by_role("navigation", name=t("nav.tabs.profileLabel"))
    tabs.get_by_role("link", name=t("nav.tabs.skills")).click()
    expect(page).to_have_url(re.compile(r"/perfil/skills$"))
    expect(page.get_by_role("heading", level=1, name=t("skills.title"))).to_be_visible()
    tabs.get_by_role("link", name=t("nav.tabs.templates")).click()
    expect(page.get_by_role("heading", level=1, name=t("templates.title"))).to_be_visible()

    # La Bandeja: la revisión rápida, con sus atajos, y «Por completar», con los suyos.
    nav.get_by_role("link", name=re.compile(t("nav.entries.inbox"))).click()
    tabs = page.get_by_role("navigation", name=t("nav.tabs.inboxLabel"))
    tabs.get_by_role("link", name=re.compile(t("nav.tabs.review"))).click()
    selected = page.get_by_role("article", name=t("triage.selected"))
    expect(selected).to_be_visible()
    first = selected.get_by_role("heading").first.inner_text()
    page.keyboard.press("ArrowDown")
    expect(selected.get_by_role("heading").first).not_to_have_text(first)
    tabs.get_by_role("link", name=re.compile(t("nav.tabs.complete"))).click()
    expect(page.get_by_role("heading", level=1, name=t("alerts.title"))).to_be_visible()
    # Las teclas actúan sobre la oferta elegida: primero, que la lista haya cargado.
    expect(page.get_by_role("listbox", name=t("alerts.passing"))).to_be_visible()
    page.keyboard.press("d")
    expect(page.get_by_role("dialog")).to_be_visible()
    page.keyboard.press("Escape")

    # Dónde buscar es una pestaña de Buscar ofertas, con sus propias subpestañas: los buzones.
    nav.get_by_role("link", name=t("nav.entries.search")).click()
    page.get_by_role("navigation", name=t("search.nav.label")).get_by_role(
        "link", name=t("search.nav.where")
    ).click()
    page.get_by_role("navigation", name=t("platforms.hub.label")).get_by_role(
        "link", name=t("nav.tabs.email")
    ).click()
    expect(page.get_by_role("heading", level=3, name=t("alerts.email.title"))).to_be_attached()
    expect(page.get_by_role("button", name=t("alerts.addMailbox")).first).to_be_visible()

    # Procesos: el tablero y, en su propia entrada, el calendario, sin pestañas.
    nav.get_by_role("link", name=re.compile(t("nav.entries.processes"))).first.click()
    expect(page.get_by_role("heading", level=1, name=t("processes.title"))).to_be_visible()
    nav.get_by_role("link", name=t("nav.entries.calendar")).click()
    expect(page.get_by_role("heading", level=1, name=t("calendar.title"))).to_be_visible()

    # Buscar ofertas.
    nav.get_by_role("link", name=t("nav.entries.search")).click()
    expect(page.get_by_role("heading", level=1, name=t("search.title"))).to_be_visible()

    # Y la ayuda, al pie.
    page.get_by_role("complementary", name=t("nav.sidebar")).get_by_role(
        "link", name=t("nav.entries.howItWorks")
    ).click()
    expect(page.get_by_role("heading", level=1, name=t("howItWorks.title"))).to_be_visible()


# Un formulario de una columna y una página de texto corrido: van centrados en su hueco, a un ancho
# cómodo, en vez de pegados a la izquierda como las demás.
CENTERED_PAGES = ("/nueva", "/como-funciona")


def test_every_page_starts_at_the_same_distance_from_the_sidebar(
    page: Page, demo_app: AppServer
) -> None:
    lefts = {}
    centered = {}
    for route in (
        "/",
        "/perfil",
        "/perfil/skills",
        "/perfil/plantillas",
        "/buscar",
        "/buscar/ajustes",
        "/fuentes/plataformas",
        "/fuentes/empresas",
        "/fuentes/correo",
        "/fuentes/extension",
        "/bandeja",
        "/procesos",
        "/calendario",
        "/respuestas",
        "/resultados",
        "/agente",
        "/nueva",
        "/como-funciona",
        "/jobs/1",
    ):
        page.goto(route)
        title = page.get_by_role("heading", level=1).first
        expect(title).to_be_visible()
        if route in CENTERED_PAGES:
            column = title.locator("xpath=ancestor::div[contains(@class, 'mx-auto')][1]")
            inner, outer = column.bounding_box(), column.locator("xpath=..").bounding_box()
            assert inner is not None and outer is not None
            centered[route] = abs(
                (inner["x"] + inner["width"] / 2) - (outer["x"] + outer["width"] / 2)
            )
            continue
        box = title.bounding_box()
        assert box is not None
        lefts[route] = box["x"]
    assert len(set(lefts.values())) == 1, lefts
    assert all(offset <= 1 for offset in centered.values()), centered


def test_the_funnel_is_seen_on_the_home_page_without_scrolling(
    page: Page, demo_app: AppServer
) -> None:
    # Con agente, sea cual sea el equipo: sin él, lo primero es explicar cómo instalarlo.
    def with_agent(route: Route) -> None:
        response = route.fetch()
        route.fulfill(response=response, json={**response.json(), "no_agent_installed": False})

    page.route("**/agent", with_agent)
    page.goto("/")
    chart = page.locator("section[aria-labelledby=funnel-flow] svg[role=img]")
    expect(chart).to_be_visible()
    box = chart.bounding_box()
    assert box is not None
    assert box["y"] + box["height"] <= page.viewport_size["height"]  # type: ignore[index]


@pytest.mark.parametrize(
    ("link", "url", "title"),
    [
        ("home.panels.all", r"/bandeja\?stage=cv_ready", "CV listo"),
        ("home.panels.review", r"/bandeja/revision", "triage.title"),
    ],
)
def test_a_link_opens_the_next_page_from_the_top(
    page: Page, demo_app: AppServer, link: str, url: str, title: str
) -> None:
    page.goto("/")
    target = page.get_by_role("link", name=t(link), exact=True).first
    target.scroll_into_view_if_needed()
    page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
    assert page.evaluate("window.scrollY") > 0
    target.click()
    expect(page).to_have_url(re.compile(url))
    # El título de la página nueva: mientras carga su código, la anterior sigue a la vista.
    name = t(title) if "." in title else title
    expect(page.get_by_role("heading", level=1, name=name)).to_be_visible()
    assert page.evaluate("window.scrollY") == 0


@pytest.mark.parametrize("width", [715, 1440])
def test_the_profile_meter_reads_well_with_little_room(
    page: Page, demo_app: AppServer, width: int
) -> None:
    """Con el panel del agente abierto, la página se queda con unos 650 px: el texto de «Qué mejorar
    primero» no puede quedar en una columna de una palabra por línea ni salirse nada."""
    page.set_viewport_size({"width": width, "height": 900})
    page.goto(f"{demo_app.url}/perfil")
    meter = page.get_by_role("region", name=t("profileEditor.meter.title"))
    rows = meter.get_by_role("listitem")
    expect(rows.first).to_be_visible()
    if shots := os.environ.get("CAI_E2E_SHOTS"):
        page.screenshot(path=str(Path(shots) / f"profile-meter-{width}.png"))
    for row in rows.all():
        text = row.locator("div").first.bounding_box()
        assert text is not None and text["width"] >= 260, text
    assert meter.evaluate("el => el.scrollWidth <= el.clientWidth")
