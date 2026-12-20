"""Origen y fecha de una oferta para el listado de la Bandeja (fase 56.2), sin IA.

- **Portal** (`jobs.portal`): dónde está publicada, por el dominio de su URL (`job_sites`): el
  nombre del portal («LinkedIn», «Computrabajo»), `company` si es la web o el ATS de la propia
  empresa, o el dominio si no se reconoce. Se guarda para poder filtrar por él.
- **Método**: cómo llegó a la app, por el tipo de su fuente (`sources.kind`). No se guarda.
- **Fecha de publicación** (`jobs.posted_at`, con `posted_approx`): la exacta si la da el portal;
  si solo dice «hace 3 días», la calculada desde que se vio, marcada como aproximada. La fecha en
  que la detectó la app es `first_seen_at`, siempre.

Las funciones de aquí son puras (sin sesión): las usan el alta de ofertas y la migración que rellena
las ya guardadas.
"""

import re
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Literal, get_args

from app.schemas.sources import ATS_KINDS, KIND_LABELS, PORTAL_KINDS
from app.services import job_sites

COMPANY_PORTAL = "company"  # la web de la empresa o su ATS (Greenhouse, Lever…)
PORTAL_MAX = 64

Method = Literal["agent", "email", "manual", "company", "connector"]
METHODS: tuple[str, ...] = get_args(Method)
_MANUAL_KINDS = ("manual_url", "manual_text", "browser_capture")
_CONNECTOR_KINDS = (*PORTAL_KINDS, "linkedin_public")
KINDS_BY_METHOD: dict[str, tuple[str, ...]] = {
    "agent": ("agent_browse",),
    "email": ("email_alerts",),
    "manual": _MANUAL_KINDS,
    "company": ATS_KINDS,
    "connector": _CONNECTOR_KINDS,
}
_METHOD_BY_KIND = {kind: method for method, kinds in KINDS_BY_METHOD.items() for kind in kinds}


def method_of(kind: str | None) -> Method | None:
    """Cómo llegó una oferta, por el tipo de su fuente; `None` si es un tipo desconocido."""
    return _METHOD_BY_KIND.get(kind or "")  # type: ignore[return-value]


def kinds_of(methods: Iterable[str]) -> list[str]:
    return [kind for method in methods for kind in KINDS_BY_METHOD.get(method, ())]


def portal_of(
    url: str | None, source_kind: str | None, source_name: str | None = None
) -> str | None:
    """El portal de origen: por la URL y, si no la hay o no dice nada, por la fuente."""
    site = job_sites.site_of(url)
    if site is not None:
        if site.kind == "portal" and site.name:
            return site.name[:PORTAL_MAX]
        if site.kind == "ats" or source_kind in ATS_KINDS:
            return COMPANY_PORTAL
        return site.host[:PORTAL_MAX]
    if source_kind in ATS_KINDS:
        return COMPANY_PORTAL
    if source_kind in PORTAL_KINDS:
        return KIND_LABELS.get(source_kind, source_kind)
    if source_kind == "linkedin_public":
        return "LinkedIn"
    if source_kind == "agent_browse" and source_name:
        return " ".join(source_name.split())[:PORTAL_MAX] or None
    return None


# --- Fecha de publicación -------------------------------------------------------------------------


@dataclass(frozen=True)
class Posted:
    at: datetime
    approx: bool


_NUMBER_WORDS = {"un": 1, "una": 1, "uno": 1, "a": 1, "an": 1, "one": 1}
_UNIT_DAYS = {
    "min": 0.0,
    "hor": 1 / 24,
    "hou": 1 / 24,
    "día": 1.0,
    "dia": 1.0,
    "day": 1.0,
    "sem": 7.0,
    "wee": 7.0,
    "mes": 30.0,
    "mon": 30.0,
    "año": 365.0,
    "ano": 365.0,
    "yea": 365.0,
}
_QTY = r"(\d{1,3})\+?|un|una|uno|an?|one"
_ES_UNITS = r"minutos?|horas?|d[ií]as?|semanas?|mes(?:es)?|a[ñn]os?"
_EN_UNITS = r"minutes?|hours?|days?|weeks?|months?|years?"
_ES = re.compile(rf"\bhace\s+(?:m[aá]s\s+de\s+)?(?P<qty>{_QTY})\s+(?P<unit>{_ES_UNITS})\b", re.I)
_EN = re.compile(rf"\b(?P<qty>{_QTY})\s+(?P<unit>{_EN_UNITS})\s+ago\b", re.I)
_TODAY = re.compile(r"\b(?:hoy|ayer|today|yesterday|just\s+posted|un\s+momento)\b", re.I)
# Solo los que dicen cuándo se publicó: «actualizada», «updated» o «active» hablan de otra cosa.
_VERB = re.compile(
    r"(?:publicad[ao]s?|republicad[ao]s?|posted|reposted|published)\s*:?\s*$",
    re.I,
)
_YEARS = re.compile(r"^(?:a[ñn]o|yea)", re.I)
# Solo se mira el principio del texto: ahí ponen los portales la fecha, y más abajo un «hace 5 años»
# suele hablar de la empresa.
_HEAD_CHARS = 3000
_SEGMENT_SPLIT = re.compile(r"\s+[·•|]\s+")


def _delta(qty: str, unit: str) -> timedelta:
    amount = int(qty) if qty.isdigit() else _NUMBER_WORDS.get(qty.lower(), 1)
    return timedelta(days=amount * _UNIT_DAYS[unit.lower()[:3]])


def _today_delta(word: str) -> timedelta:
    return timedelta(days=1) if word.lower() in ("ayer", "yesterday") else timedelta(0)


def _match_delta(text: str) -> timedelta | None:
    """El «hace N …» de un trozo de texto, si es todo lo que dice."""
    for pattern in (_ES, _EN):
        found = pattern.search(text)
        if found:
            return _delta(found.group("qty").rstrip("+"), found.group("unit"))
    found = _TODAY.search(text)
    return _today_delta(found.group(0)) if found else None


def relative_posted(text: str | None, anchor: datetime) -> Posted | None:
    """La fecha de publicación a partir de un «hace 3 días», «Publicada hace 2 semanas» o «Posted
    3 days ago» al principio del texto de la oferta, contada desde `anchor` (cuando se vio).

    Para no confundirla con «fundada hace 5 años», solo vale si la precede «publicada», «posted»…
    o si es un tramo entero de una línea («Madrid · hace 2 semanas · 40 solicitudes»); en años,
    solo con «publicada» o «posted» delante. «Hace más de 30 días» y «30+ days ago» quedan en 30
    días: es una cota, por eso la fecha va como aproximada."""
    if not text:
        return None
    for line in text[:_HEAD_CHARS].splitlines():
        for segment in _SEGMENT_SPLIT.split(line.strip()):
            segment = segment.strip(" ,.;()")
            if not segment:
                continue
            for pattern in (_ES, _EN, _TODAY):
                found = pattern.search(segment)
                if found is None:
                    continue
                before = segment[: found.start()]
                after = segment[found.end() :].strip(" ,.;()")
                alone = not after and (not before.strip() or _VERB.search(before) is not None)
                if not alone and _VERB.search(before) is None:
                    continue
                verb = _VERB.search(before) is not None
                if pattern is _TODAY and not verb:
                    continue  # un «hoy» suelto no basta
                if pattern is not _TODAY and not verb and _YEARS.match(found.group("unit")):
                    continue  # «Hace 5 años» suelto suele hablar de la empresa
                delta = _match_delta(found.group(0))
                if delta is not None:
                    return Posted(at=anchor - delta, approx=True)
    return None


class PostedParseError(ValueError):
    pass


def parse_posted(value: str, now: datetime) -> Posted:
    """La fecha de publicación que da un agente: `AAAA-MM-DD`, fecha y hora ISO o el texto tal cual
    lo enseña el portal («hace 3 días», «3 days ago», «30+ days ago»), que queda aproximada."""
    raw = " ".join(value.split())
    try:
        if len(raw) == 10:
            day = date.fromisoformat(raw)
            parsed = datetime(day.year, day.month, day.day, 12, tzinfo=UTC)
        else:
            parsed = datetime.fromisoformat(raw)
            parsed = parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)
    except ValueError:
        delta = _match_delta(raw)
        if delta is None:
            raise PostedParseError(
                f"No se entiende la fecha de publicación «{raw[:80]}»: va como AAAA-MM-DD o tal "
                "cual la enseña el portal («hace 3 días», «3 days ago»)."
            ) from None
        return Posted(at=now - delta, approx=True)
    if parsed > now + timedelta(days=1):
        raise PostedParseError(f"La fecha de publicación «{raw}» es futura.")
    return Posted(at=min(parsed, now), approx=False)
