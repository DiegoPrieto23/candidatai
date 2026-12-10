"""Todos los medios de un idioma, de principio a fin.

Uso (desde backend/):
  uv run --with imageio-ffmpeg python ../scripts/readme_media/all.py IDIOMA [ESCENAS] [--sin-capturas]
  IDIOMA: en o es. ESCENAS: las de recordings.py separadas por comas. Por defecto, todas salvo
  `start` (necesita su propio `cai start`; ver README.md), `video` y `promo` (el tour en vídeo y el
  vídeo corto para redes, aparte: `all.py es video,promo --sin-capturas`) y `extension` si no hay
  `LINKEDIN_URL`. `--sin-capturas`: solo las escenas.

1. Siembra una demo solo para esto (`data-demo-shots` o `data-demo-en-shots`, con `--force`).
2. Apunta la primera oferta con CV al formulario de `apply-form.html`, servido en 127.0.0.1:8030.
3. Arranca la API (8010), que sirve también la UI compilada, y el worker de esa demo con
   `CAI_APPLIER_ALLOW_LOOPBACK=1` (solo así abren un formulario local). Antes, `pnpm build` en
   `frontend/`: la UI que se captura es la de `frontend/dist`.
4. Capturas en claro y en oscuro (`screenshots.py`) en `docs/img/<idioma>/` y escenas
   (`recordings.py`) en `docs/img/<idioma>/anim/`; el vídeo, en `data/tmp/video/<idioma>/`.
   `triage` va la última: aprueba una oferta. Si `apply` va detrás de `tour`, `video` o `promo`
   (que dejan la candidatura de la oferta 1 parada en la confirmación), `apply` y lo que le sigue
   se graban en una segunda vuelta, sobre una demo sembrada de nuevo.
5. Lo para todo. Nunca toca `data/` ni la app que tengas en 8000/5173.
"""

import os
import sqlite3
import subprocess
import sys
import time
import urllib.request
from contextlib import closing
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BACKEND = ROOT / "backend"
LANG = sys.argv[1]
assert LANG in ("en", "es"), "IDIOMA: en o es"
ARGS = [arg for arg in sys.argv[2:] if not arg.startswith("--")]
SHOTS = "--sin-capturas" not in sys.argv
DEFAULT = ["tour", "profile", "discard", "mailbox", "cv", "apply", "extension", "triage"]
if not os.environ.get("LINKEDIN_URL"):
    DEFAULT.remove("extension")
SCENES = ARGS[0].split(",") if ARGS else DEFAULT
DEMO = "data-demo-en-shots" if LANG == "en" else "data-demo-shots"
OUT = ROOT / "docs" / "img" / LANG
VIDEO = ROOT / "data" / "tmp" / "video" / LANG
FORM = "http://127.0.0.1:8030/apply-form.html"


def wait_for(url: str, seconds: int = 90) -> None:
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=2):
                return
        except OSError:
            time.sleep(1)
    raise TimeoutError(f"{url} no responde")


def up(url: str) -> bool:
    try:
        with urllib.request.urlopen(url, timeout=2):
            return True
    except OSError:
        return False


# La CLI en este mismo Python (no el lanzador `cai`): así `terminate()` para el proceso de verdad.
CAI = [sys.executable, "-c", "from app.cli import app; app(prog_name='cai')"]


def run(*args: str, env: dict[str, str] | None = None) -> None:
    subprocess.run([sys.executable, *args], cwd=BACKEND, check=True, env=env)


# Estas escenas preparan la candidatura de la oferta 1 y la dejan en la confirmación: `apply`, que
# empieza pulsando «Preparar candidatura», necesita una demo sin tocar.
PREPARE_FIRST = {"tour", "video", "promo"}


def rounds(scenes: list[str]) -> list[list[str]]:
    """Las escenas en vueltas: `apply` y las que le siguen, aparte si antes se preparó la candidatura."""
    if "apply" not in scenes:
        return [scenes]
    split = scenes.index("apply")
    if not PREPARE_FIRST & set(scenes[:split]):
        return [scenes]
    return [scenes[:split], scenes[split:]]


def main() -> None:
    dist = ROOT / "frontend" / "dist" / "index.html"
    if not dist.is_file():
        sys.exit("Falta la UI compilada: ejecuta antes `pnpm build` en frontend/.")
    for n, scenes in enumerate(rounds(SCENES)):
        if n:
            print("Segunda vuelta, con la demo sembrada de nuevo:", ", ".join(scenes), flush=True)
            # La API de la vuelta anterior puede tardar un poco en soltar el puerto.
            deadline = time.monotonic() + 30
            while up("http://127.0.0.1:8010/status") and time.monotonic() < deadline:
                time.sleep(1)
        run_round(scenes, shots=SHOTS and n == 0)


def run_round(scenes: list[str], shots: bool) -> None:
    """Siembra la demo, arranca API, worker y formulario, hace capturas y escenas y lo para."""
    env = {**os.environ, "CAI_DATA_DIR": DEMO, "CAI_APPLIER_ALLOW_LOOPBACK": "1"}
    if up("http://127.0.0.1:8010/status"):
        sys.exit("El puerto 8010 está ocupado: cierra lo que lo use (¿otra ejecución de all.py?).")
    seed = [*CAI, "demo", "seed", "--dir", DEMO, "--force", "--lang", LANG]
    subprocess.run(seed, cwd=BACKEND, check=True)
    with closing(sqlite3.connect(ROOT / DEMO / "candidatai.db")) as db, db:
        db.execute("UPDATE jobs SET url = ? WHERE id = 1", (FORM,))

    procs = [
        subprocess.Popen([sys.executable, "-m", "http.server", "8030", "--bind", "127.0.0.1"],
                         cwd=HERE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL),
        subprocess.Popen([*CAI, "serve", "--port", "8010"], cwd=BACKEND, env=env),
        subprocess.Popen([*CAI, "worker"], cwd=BACKEND, env=env),
    ]
    try:
        wait_for("http://127.0.0.1:8010/status")
        wait_for(FORM)
        if shots:
            run(str(HERE / "screenshots.py"), str(OUT), LANG, "light")
            run(str(HERE / "screenshots.py"), str(OUT / "dark"), LANG, "dark")
        for scene in scenes:
            target = VIDEO if scene in ("video", "promo") else OUT / "anim"
            run(str(HERE / "recordings.py"), str(target), scene, LANG)
    finally:
        for proc in procs:
            proc.terminate()
        for proc in procs:
            proc.wait(timeout=30)


main()
