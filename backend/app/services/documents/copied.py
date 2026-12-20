"""Frases copiadas literalmente de la oferta en el CV o la carta (aviso `copied_from_offer`).

Copiar la oferta tal cual se nota. Sin IA: se comparan las palabras (sin mayúsculas, tildes ni
puntuación) de cada texto redactado con las de la oferta y se avisa de los tramos de
`MIN_WORDS` palabras seguidas iguales o más. Lo que es normal que coincida no cuenta para llegar
al mínimo: el título del puesto, las skills que pide la oferta, las del perfil y las titulaciones y
certificaciones del perfil. Es un aviso, nunca un bloqueo.
"""

import re
from collections.abc import Iterable
from dataclasses import dataclass

from app.core.policies import get_skill_aliases
from app.schemas.cover_letter import CoverLetterContent
from app.schemas.cv import CvContent
from app.schemas.llm_io import JobExtraction
from app.schemas.profile import CandidateProfile, localized_texts
from app.services.documents.options import CopiedLocation, RenderWarning
from app.services.normalize import fold

MIN_WORDS = 8
MAX_WARNINGS = 10  # más no ayuda: con tantos, el texto entero está calcado
# Una «skill» de la extracción más larga es una frase de la oferta («experiencia con pipelines de
# datos escalables»): excluirla escondería justo la copia que se busca.
MAX_TERM_WORDS = 4

_WORD = re.compile(r"[^\W_]+[+#]*")
_KEEP = "+#"


@dataclass(frozen=True)
class _Token:
    word: str
    start: int
    end: int


def _tokens(text: str) -> list[_Token]:
    out: list[_Token] = []
    for match in _WORD.finditer(text):
        for word in fold(match.group(), keep=_KEEP).split():
            out.append(_Token(word, match.start(), match.end()))
    return out


def _words(text: str) -> list[str]:
    return [t.word for t in _tokens(text)]


@dataclass(frozen=True)
class CopiedPhrase:
    location: CopiedLocation
    quote: str  # tal como está en la oferta


def excluded_terms(
    job_title: str, extraction: JobExtraction | None, profile: CandidateProfile | None
) -> list[list[str]]:
    """Lo que es normal que coincida con la oferta, ya en palabras normalizadas."""
    terms = [job_title]
    if extraction is not None:
        terms += [extraction.title_normalized, *extraction.must_have_skills]
        terms += extraction.nice_to_have_skills
    if profile is not None:
        terms += [s.name for s in profile.skills] + list(profile.basic_skills)
        for education in profile.education:
            terms += localized_texts(education.title)
        for certification in profile.certifications:
            terms += localized_texts(certification.name)
    names = {fold(t, keep=_KEEP) for t in terms}
    for name, aliases in get_skill_aliases().items():
        group = {fold(n, keep=_KEEP) for n in (name, *aliases)}
        if group & names:
            names |= group
    terms_words = (_words(n) for n in names if n)
    return [words for words in terms_words if 0 < len(words) <= MAX_TERM_WORDS]


def _excluded_mask(words: list[str], terms: Iterable[list[str]]) -> list[bool]:
    mask = [False] * len(words)
    for term in terms:
        n = len(term)
        for i in range(len(words) - n + 1):
            if words[i : i + n] == term:
                mask[i : i + n] = [True] * n
    return mask


def _runs(
    piece: list[_Token], offer: list[_Token], index: dict[str, list[int]], terms: list[list[str]]
) -> list[tuple[int, int, int]]:
    """Tramos (inicio en el texto, inicio en la oferta, largo) que no se solapan en el texto."""
    words = [t.word for t in piece]
    mask = _excluded_mask(words, terms)
    found: list[tuple[int, int, int]] = []
    for i, word in enumerate(words):
        for j in index.get(word, []):
            if i > 0 and j > 0 and words[i - 1] == offer[j - 1].word:
                continue  # no empieza aquí: es la cola de un tramo más largo
            k = 0
            while i + k < len(words) and j + k < len(offer) and words[i + k] == offer[j + k].word:
                k += 1
            if k - sum(mask[i : i + k]) >= MIN_WORDS:
                found.append((i, j, k))
    # El más largo primero; uno que se le solape se descarta aunque lo que sobresale llegue al
    # mínimo (raro: avisar del largo ya lleva a reescribir esa zona).
    chosen: list[tuple[int, int, int]] = []
    for i, j, k in sorted(found, key=lambda r: -r[2]):
        if all(i + k <= ci or ci + ck <= i for ci, _, ck in chosen):
            chosen.append((i, j, k))
    return sorted(chosen)


def find_copied(
    pieces: Iterable[tuple[CopiedLocation, str]], offer_text: str, terms: list[list[str]]
) -> list[CopiedPhrase]:
    """Las frases de la oferta que aparecen tal cual en alguno de los textos."""
    offer = _tokens(offer_text)
    index: dict[str, list[int]] = {}
    for j, token in enumerate(offer):
        index.setdefault(token.word, []).append(j)
    out: list[CopiedPhrase] = []
    for location, text in pieces:
        for _, j, k in _runs(_tokens(text), offer, index, terms):
            quote = " ".join(offer_text[offer[j].start : offer[j + k - 1].end].split())
            out.append(CopiedPhrase(location=location, quote=quote))
    return out


def cv_pieces(content: CvContent, profile: CandidateProfile) -> list[tuple[CopiedLocation, str]]:
    """Lo que redacta el agente en el CV. Las formaciones, certificaciones y secciones extra salen
    tal cual del perfil y no cuentan; los logros sí, aunque repitan el texto del perfil."""
    companies = {e.id: e.company for e in profile.experience}
    projects = {p.id: p.name for p in profile.projects}
    pieces = [
        (CopiedLocation(section="subtitle"), content.subtitle),
        (CopiedLocation(section="summary"), content.summary),
    ]
    for exp in content.experience:
        for n, bullet in enumerate(exp.bullets, 1):
            where = CopiedLocation(
                section="experience", name=companies.get(exp.experience_id), item=n
            )
            pieces.append((where, bullet.text))
    for prj in content.projects:
        for n, bullet in enumerate(prj.bullets, 1):
            where = CopiedLocation(section="projects", name=projects.get(prj.project_id), item=n)
            pieces.append((where, bullet.text))
    return pieces


def letter_pieces(content: CoverLetterContent) -> list[tuple[CopiedLocation, str]]:
    return [
        (CopiedLocation(section="paragraph", item=n), p.text)
        for n, p in enumerate(content.paragraphs, 1)
    ]


def _place(location: CopiedLocation) -> str:
    match location.section:
        case "subtitle":
            return "el subtítulo"
        case "summary":
            return "el resumen"
        case "experience" if location.name:
            return f"la experiencia en {location.name}, logro {location.item}"
        case "experience":
            return f"una experiencia, logro {location.item}"
        case "projects" if location.name:
            return f"el proyecto «{location.name}», logro {location.item}"
        case "projects":
            return f"un proyecto, logro {location.item}"
        case _:
            return f"el párrafo {location.item}"


def warnings(phrases: list[CopiedPhrase]) -> list[RenderWarning]:
    return [
        RenderWarning(
            code="copied_from_offer",
            message=f"Frase copiada tal cual de la oferta en {_place(p.location)}: «{p.quote}». "
            "Conviene reformularla con otras palabras y con lo que se hizo: copiada, se nota.",
            quote=p.quote,
            location=p.location,
        )
        for p in phrases[:MAX_WARNINGS]
    ]


def cv_warnings(
    content: CvContent,
    profile: CandidateProfile,
    job_title: str,
    offer_text: str,
    extraction: JobExtraction | None,
) -> list[RenderWarning]:
    terms = excluded_terms(job_title, extraction, profile)
    return warnings(find_copied(cv_pieces(content, profile), offer_text, terms))


def letter_warnings(
    content: CoverLetterContent,
    profile: CandidateProfile,
    job_title: str,
    offer_text: str,
    extraction: JobExtraction | None,
) -> list[RenderWarning]:
    terms = excluded_terms(job_title, extraction, profile)
    return warnings(find_copied(letter_pieces(content), offer_text, terms))
