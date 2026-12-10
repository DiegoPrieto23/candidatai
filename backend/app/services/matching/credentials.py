"""Requisitos habilitantes de la oferta (`required_credentials`) frente al perfil (fase 55.5).

Una titulación, una colegiación o habilitación, un carné o un idioma certificado cuentan como
cubiertos si el perfil tiene algo que se llame igual: una titulación de `education`, una entrada de
`certifications` (también colegiaciones y carnés), una skill o un idioma con su nivel. Se compara
sin tildes, sin palabras vacías («de», «título», «o similar»…) y pasando los sinónimos de
`config/skill_aliases.yaml` y del sector («permiso de conducir B» es «Carné de conducir B»), con
`token_set_ratio`: «Grado en Arquitectura» está en «Grado en Arquitectura (ETSAC)».

Una colegiación que no casa por nombre cuenta igual si el perfil tiene alguna (`kind:
registration`): la app no sabe si dos colegios equivalen, y no quita puntos por eso. Funciones
puras: sin BD ni red.
"""

from collections.abc import Iterable, Mapping

from pydantic import BaseModel
from rapidfuzz import fuzz

from app.schemas.llm_io import CredentialRequirement, RequiredCredentialKind
from app.schemas.profile import CandidateProfile, localized_texts
from app.services.matching import skills
from app.services.normalize import fold

MIN_SIMILARITY = 90  # token_set_ratio; con 85, «carné B» casaría con «carné C»
STOPWORDS = frozenset(
    {
        # español (sin «a» ni «e», que son carnés)
        *("de", "del", "la", "el", "los", "las", "en", "y", "o", "u", "al", "con"),
        *("para", "por", "un", "una", "tipo", "titulo", "titulacion", "certificado"),
        *("certificacion", "nivel", "oficial", "similar", "equivalente", "afin", "afines"),
        *("valorable", "imprescindible", "requerido", "requerida", "vigente", "estar", "posesion"),
        # inglés
        *("of", "in", "the", "and", "or", "for", "an", "with", "degree", "certificate", "level"),
        *("equivalent", "related", "field", "valid", "required"),
    }
)


class CoveredCredential(BaseModel):
    kind: RequiredCredentialKind
    name: str  # como la pide la oferta
    mandatory: bool
    profile_item: str  # lo del perfil que la cubre


class CredentialCoverage(BaseModel):
    """`ratio`: obligatorios cubiertos / obligatorios; `None` si no pide ninguno (no cuenta)."""

    ratio: float | None
    covered: list[CoveredCredential]
    missing: list[CredentialRequirement]


def _words(text: str) -> str:
    return " ".join(sorted({w for w in fold(text, keep="+").split() if w not in STOPWORDS}))


def _candidates(profile: CandidateProfile) -> list[tuple[str, bool]]:
    """Lo que puede cubrir una titulación, una colegiación o un carné: (texto, si es una
    colegiación). Los idiomas certificados van aparte (`_language_covered`)."""
    out: list[tuple[str, bool]] = []
    for edu in profile.education:
        out += [(text, False) for text in localized_texts(edu.title)]
    for cert in profile.certifications:
        registration = cert.kind == "registration"
        for text in localized_texts(cert.name):
            out.append((text, registration))
            if cert.issuer:
                out.append((f"{text} {cert.issuer}", registration))
    out += [(skill.name, False) for skill in profile.skills]
    out += [(name, False) for name in profile.basic_skills]
    return out


def _language_covered(
    wanted: str, profile: CandidateProfile, index: Mapping[str, str]
) -> str | None:
    """Un idioma certificado: una certificación que se llame igual o, si el texto dice el idioma y
    el nivel («Inglés C1»), un idioma del perfil con ese nivel o más. Sin nivel en el texto, basta
    el idioma."""
    from app.services.matching.hard_filters import language_code, language_rank  # sin ciclo

    for cert in profile.certifications:
        for text in localized_texts(cert.name):
            if same_credential(wanted, text, index):
                return text
    # Por el nombre del idioma, no por su código: «de» es una palabra, no el alemán.
    words = [w for w in fold(wanted).split() if len(w) > 2]
    code = next((c for w in words if (c := language_code(w))), None)
    if code is None:
        return None
    asked = language_rank(wanted)
    for lang in profile.languages:
        if language_code(lang.language) != code:
            continue
        have = language_rank(lang.level)
        if asked is None or (have is not None and have >= asked):
            return f"{lang.language} {lang.level}"
    return None


def same_credential(wanted: str, have: str, index: Mapping[str, str]) -> bool:
    if skills.canonical(wanted, index) == skills.canonical(have, index):
        return True
    a, b = _words(wanted), _words(have)
    return bool(a and b) and fuzz.token_set_ratio(a, b) >= MIN_SIMILARITY


def credential_coverage(
    required: list[CredentialRequirement] | None,
    profile: CandidateProfile,
    aliases: Mapping[str, Iterable[str]] | None = None,
) -> CredentialCoverage:
    index = skills.alias_index(aliases)
    candidates = _candidates(profile)
    any_registration = next((text for text, reg in candidates if reg), None)
    covered: list[CoveredCredential] = []
    missing: list[CredentialRequirement] = []
    for req in required or []:
        if req.kind == "language_certificate":
            match = _language_covered(req.name, profile, index)
        else:
            match = next(
                (text for text, _ in candidates if same_credential(req.name, text, index)), None
            )
        if match is None and req.kind == "registration":
            match = any_registration
        if match is None:
            missing.append(req)
            continue
        covered.append(
            CoveredCredential(
                kind=req.kind, name=req.name, mandatory=req.mandatory, profile_item=match
            )
        )
    have = sum(1 for c in covered if c.mandatory)
    total = have + sum(1 for m in missing if m.mandatory)
    return CredentialCoverage(
        ratio=have / total if total else None, covered=covered, missing=missing
    )
