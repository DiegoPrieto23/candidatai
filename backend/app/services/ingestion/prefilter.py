"""Filtro previo barato antes de guardar una oferta de un conector, y orden de las ofertas
resumen de las alertas (fase 09b).

Solo mira el título y la ubicación contra `preferences` del perfil vigente, sin descripción ni
agente: su objetivo es no llenar la BD de ofertas que no tienen nada que ver. Ante la duda deja
pasar (ubicación desconocida, sin perfil…): los filtros duros y el score afinan después.
"""

import re
from dataclasses import dataclass

from app.core.policies import get_policies
from app.schemas.profile import Preferences
from app.services.matching.hard_filters import (
    SENIORITY_LABEL,
    SENIORITY_ORDER,
    discard_keywords,
    location_matches,
)
from app.services.matching.scorer import role_similarity
from app.services.normalize import (
    fold,
    normalize_location,
    normalize_title,
    role_forms,
    title_segments,
    translate_title,
)

_SENIORITY_WORDS = frozenset({"intern", "trainee", "junior", "mid", "senior", "lead", "principal"})
# Seniority que se lee en un título sin descripción (sobre el título plegado: sin tildes y en
# minúsculas). Ante varias, la primera que aparece en esta lista.
_TITLE_SENIORITY = (
    ("intern", re.compile(r"\b(?:intern|internship|trainee|becari[oa]s?|practicas)\b")),
    ("junior", re.compile(r"\b(?:junior|jr)\b")),
    ("lead", re.compile(r"\b(?:lead|principal|head of|jefe de equipo)\b")),
    ("senior", re.compile(r"\b(?:senior|sr)\b")),
)


@dataclass(frozen=True)
class Verdict:
    passed: bool
    reason: str | None = None


PASS = Verdict(True)


def _folded(phrases: list[str]) -> list[tuple[str, str, str]]:
    """Cada frase con su forma plegada y la traducida con `config/title_aliases.yaml` (las que se
    quedan vacías no cuentan)."""
    return [
        (phrase, folded, role_forms(phrase)[-1]) for phrase in phrases if (folded := fold(phrase))
    ]


def _english(title: str) -> str:
    """El título normalizado con los puestos en inglés, entre espacios para buscar palabras."""
    return f" {' '.join(translate_title(normalize_title(title)).split())} "


class Prefilter:
    """Se construye una vez por ejecución. Sin preferencias (sin perfil), todo pasa."""

    def __init__(
        self,
        preferences: Preferences | None,
        extra_title_keywords: list[str],
        places: list[str] | None = None,
    ) -> None:
        self.preferences = preferences
        # Lugares de la propia fuente («Solo Madrid», de la dirección de su web de empleo): se
        # aplican también sin perfil.
        self.places = [p for p in places or [] if fold(p)]
        self.extra = [k for k in extra_title_keywords if fold(k)]
        # Las del perfil y las de `policies.yaml` (fase 27.5), como en los filtros duros.
        own = preferences.discard_title_keywords if preferences is not None else []
        self.discard = discard_keywords(own, get_policies().hard_filters)
        # Lo del perfil, normalizado una vez: las alertas pasan miles de títulos por aquí.
        self._discard = _folded(self.discard)
        self._extra = _folded(self.extra)
        # Cada puesto buscado, también en inglés: da igual el idioma en que lo escribas.
        self._roles = [role_forms(r) for r in preferences.roles] if preferences else []
        # Veredictos ya calculados: el del título solo depende del título, y el de la ubicación,
        # de la ubicación (en las alertas se repiten mucho).
        self._titles: dict[str, Verdict] = {}
        self._locations: dict[tuple[str | None, bool | None], Verdict] = {}

    @property
    def active(self) -> bool:
        return self.preferences is not None

    def check(self, title: str, location: str | None, remote: bool | None) -> Verdict:
        if self.places and location and not location_matches(location, self.places):
            remote_ok = self.preferences is None or "remote" in self.preferences.remote_modes
            is_remote = remote is True or "remote" in normalize_location(location).split()
            if not (is_remote and remote_ok):
                return Verdict(False, f"Fuera de los lugares de esta empresa: {location}.")
        if self.preferences is None:
            return PASS
        if title not in self._titles:
            self._titles[title] = self._title(title)
        verdict = self._titles[title]
        if not verdict.passed:
            return verdict
        if (location, remote) not in self._locations:
            self._locations[(location, remote)] = self._location(location, remote)
        return self._locations[(location, remote)]

    def check_summary(self, title: str, location: str | None) -> Verdict:
        """Prefiltro de una oferta resumen: lo de `check` y, además, los filtros duros que se
        pueden evaluar sin descripción (de momento, la seniority que diga el título)."""
        verdict = self.check(title, location, None)
        if not verdict.passed or self.preferences is None:
            return verdict
        level = title_seniority(title)
        accepted = self.preferences.seniority_target
        if level is None or not accepted or level in accepted:
            return PASS
        labels = ", ".join(SENIORITY_LABEL[s] for s in SENIORITY_ORDER if s in accepted)
        return Verdict(
            False,
            f"El título indica nivel {SENIORITY_LABEL[level]}; solo se aceptan: {labels}.",
        )

    def _title(self, title: str) -> Verdict:
        assert self.preferences is not None
        words = f" {fold(title)} "
        english = _english(title)

        def found(folded: str, translated: str) -> bool:
            # En los dos idiomas: «analista de datos» también está en «Data Analyst».
            return f" {folded} " in words or bool(translated) and f" {translated} " in english

        hits = [k for k, folded, translated in self._discard if found(folded, translated)]
        if hits:
            return Verdict(False, f"El título contiene palabras de descarte: {', '.join(hits)}.")
        if any(found(folded, translated) for _, folded, translated in self._extra):
            return PASS
        segments = title_forms(title)
        # Todas las palabras de algún puesto buscado deben estar en el título (con margen para
        # variantes como «engineering»); el parecido fino lo calcula el score.
        for forms in self._roles:
            if any(role_similarity(seg, wanted) > 0 for seg in segments for wanted in forms):
                return PASS
        return Verdict(False, "El título no encaja con los puestos buscados (`preferences.roles`).")

    def _location(self, location: str | None, remote: bool | None) -> Verdict:
        assert self.preferences is not None
        if not location or not location.strip():
            return PASS
        zones = self.preferences.locations
        is_remote = remote is True or "remote" in normalize_location(location).split()
        if is_remote and "remote" in self.preferences.remote_modes:
            return PASS
        if location_matches(location, zones.excluded):
            return Verdict(False, f"Ubicación descartada: {location}.")
        if not zones.preferred and not zones.allowed:
            return PASS
        if location_matches(location, zones.preferred) or location_matches(location, zones.allowed):
            return PASS
        return Verdict(False, f"Fuera de zona: {location}.")


def title_forms(title: str) -> set[str]:
    """Cómo se compara un título con los puestos buscados: cada segmento (lo de fuera y lo de
    dentro de los paréntesis…) normalizado, sin seniority, y también traducido al inglés:
    «Ingeniero de Datos» cuenta como «Data Engineer» (`config/title_aliases.yaml`)."""
    return {
        " ".join(w for w in variant.split() if w not in _SENIORITY_WORDS)
        for s in title_segments(title)
        for variant in (s, translate_title(s))
    } - {""}


def title_seniority(title: str) -> str | None:
    """Seniority explícita en el título («Senior», «Jr.», «Becario»…), o `None` si no dice."""
    folded = fold(title)
    for level, pattern in _TITLE_SENIORITY:
        if pattern.search(folded):
            return level
    return None
