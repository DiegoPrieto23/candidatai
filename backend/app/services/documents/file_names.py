"""Nombre del fichero al descargar un CV o una carta (fase 57.1).

Los ficheros se guardan en disco con un nombre técnico (`CV-Lucia-Varela.pdf`); al servirlos, la
cabecera `Content-Disposition` lleva el nombre que sale del patrón de `preferences.cv.file_name`
(o del de por defecto). Así un cambio de patrón vale también para lo ya generado.

El patrón admite variables en español y en inglés (la UI enseña las de su idioma):
`{nombre}`/`{name}`, `{apellido}`/`{surname}`, `{documento}`/`{document}`,
`{empresa}`/`{company}`, `{puesto}`/`{title}` y `{fecha}`/`{date}`. El resultado es ASCII (va en
una cabecera HTTP y en Windows), sin espacios ni signos raros y con un límite de longitud.
"""

import re
import unicodedata
from datetime import date

from app.schemas.file_name_pattern import MAX_PATTERN, VARIABLE, VARIABLES, unknown_variables
from app.services.normalize import LEGAL_FORMS, fold

__all__ = ["MAX_PATTERN", "VARIABLES", "build_stem", "file_name", "unknown_variables"]

DEFAULT_PATTERN = "{nombre}_{apellido}_{documento}_{empresa}"
MAX_PART = 40
MAX_STEM = 100

DOCUMENT_LABELS: dict[str, dict[str, str]] = {
    "cv": {"es": "CV", "en": "Resume"},
    "cover_letter": {"es": "Carta", "en": "Cover_Letter"},
}

_SEPARATORS = "_.-"
# Nombres que Windows reserva aunque lleven extensión (`CON.pdf` no se puede guardar).
_RESERVED = frozenset(
    {"con", "prn", "aux", "nul"} | {f"{port}{i}" for port in ("com", "lpt") for i in range(1, 10)}
)


def _ascii(text: str) -> str:
    return unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()


def _words(text: str) -> list[str]:
    return re.findall(r"[A-Za-z0-9]+", _ascii(text))


def _part(words: list[str]) -> str:
    return "_".join(words)[:MAX_PART].strip(_SEPARATORS)


def _company_words(company: str) -> list[str]:
    """«Acme Analytics, S.L.» -> [Acme, Analytics]: sin forma jurídica, como en la deduplicación."""
    tokens = company.replace(".", "").split()
    while len(tokens) > 1 and fold(tokens[-1]) in LEGAL_FORMS:
        tokens.pop()
    return _words(" ".join(tokens))


def split_name(full_name: str) -> tuple[str, str]:
    """Un solo campo en el perfil: la primera palabra es el nombre y el resto, apellidos."""
    words = _words(full_name)
    return _part(words[:1]), _part(words[1:])


def build_stem(
    pattern: str | None,
    *,
    full_name: str,
    company: str | None,
    title: str | None,
    day: date | None,
    kind: str,
    language: str,
) -> str:
    """El nombre sin extensión. Un dato que falta desaparece con su separador, sin dejar `__`."""
    labels = DOCUMENT_LABELS.get(kind, DOCUMENT_LABELS["cv"])
    label = labels.get(language, labels["es"])
    first, last = split_name(full_name)
    values = {
        "nombre": first,
        "apellido": last,
        "documento": label,
        "empresa": _part(_company_words(company or "")),
        "puesto": _part(_words(title or "")),
        "fecha": day.isoformat() if day else "",
    }
    chosen = (pattern or "").strip() or DEFAULT_PATTERN
    if unknown_variables(chosen):
        chosen = DEFAULT_PATTERN

    def replace(match: re.Match[str]) -> str:
        return values[VARIABLES[match.group(1).strip()]]

    text = _ascii(VARIABLE.sub(replace, chosen))
    text = re.sub(r"[^A-Za-z0-9_.-]+", "_", text)
    # Separadores seguidos (un dato vacío entre dos) se quedan en el primero.
    text = re.sub(r"([_.-])[_.-]+", r"\1", text)
    text = text.strip(_SEPARATORS)[:MAX_STEM].strip(_SEPARATORS)
    if text.split(".")[0].lower() in _RESERVED:
        text = f"_{text}"
    return text or label


def file_name(stem: str, extension: str) -> str:
    return f"{stem}.{extension.lstrip('.')}"
