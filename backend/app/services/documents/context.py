"""Contexto de render: `CvContent` + perfil → variables del contrato (docs/CV_TEMPLATES.md).

Es el mismo para los dos motores. Las fechas y los títulos de sección (`labels`) salen ya en el
idioma del CV. El contacto (email, teléfono, ciudad, LinkedIn, GitHub) lo pone el código desde el
perfil: el agente nunca lo ve (POLICIES §4).
"""

import re
from dataclasses import dataclass
from datetime import date
from typing import Any

from app.schemas.cover_letter import CoverLetterContent
from app.schemas.cv import SECTIONS, CvContent, CvLanguage, SectionName
from app.schemas.profile import (
    PRESENT,
    CandidateProfile,
    Certification,
    ExtraSection,
    ProjectLinks,
    localized,
)
from app.services.normalize import fold

_MONTHS: dict[CvLanguage, tuple[str, ...]] = {
    "es": (
        "ene.",
        "feb.",
        "mar.",
        "abr.",
        "may.",
        "jun.",
        "jul.",
        "ago.",
        "sept.",
        "oct.",
        "nov.",
        "dic.",
    ),
    "en": ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"),
}

LABELS: dict[CvLanguage, dict[str, str]] = {
    "es": {
        "summary": "Perfil",
        "experience": "Experiencia",
        "projects": "Proyectos",
        "education": "Formación",
        "certifications": "Certificaciones",
        "credentials": "Habilitaciones y certificaciones",
        "number": "nº",
        "skills": "Habilidades",
        "languages": "Idiomas",
        "contact": "Contacto",
        "present": "actualidad",
    },
    "en": {
        "summary": "Profile",
        "experience": "Experience",
        "projects": "Projects",
        "education": "Education",
        "certifications": "Certifications",
        "credentials": "Licences and certifications",
        "number": "No.",
        "skills": "Skills",
        "languages": "Languages",
        "contact": "Contact",
        "present": "Present",
    },
}


_LONG_MONTHS: dict[CvLanguage, tuple[str, ...]] = {
    "es": (
        "enero",
        "febrero",
        "marzo",
        "abril",
        "mayo",
        "junio",
        "julio",
        "agosto",
        "septiembre",
        "octubre",
        "noviembre",
        "diciembre",
    ),
    "en": (
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
    ),
}


def format_long_date(value: date, language: CvLanguage) -> str:
    """Fecha de la carta: «3 de octubre de 2026» / «3 October 2026»."""
    month = _LONG_MONTHS[language][value.month - 1]
    if language == "es":
        return f"{value.day} de {month} de {value.year}"
    return f"{value.day} {month} {value.year}"


@dataclass(frozen=True)
class SkillGroup:
    """Un grupo de skills. No es un dict: en Jinja, `s.items` de un dict sería el método `items`."""

    group: str
    items: list[str]


def format_month(value: str | None, language: CvLanguage) -> str:
    """`2024-03` → «mar. 2024» / «Mar 2024»; `present` → «actualidad» / «Present»."""
    if not value:
        return ""
    if value == PRESENT:
        return LABELS[language]["present"]
    year, month = value.split("-")
    return f"{_MONTHS[language][int(month) - 1]} {year}"


def _regional_languages(profile: CandidateProfile) -> set[str]:
    return {fold(lang.language) for lang in profile.languages if lang.regional}


@dataclass(frozen=True)
class ExtraSectionContext:
    """Una sección extra. Objeto y no dict por lo mismo que `SkillGroup` (`x.items`)."""

    title: str
    items: list[dict[str, str]]


def _extra_section(
    section: ExtraSection, item_ids: list[str], lang: CvLanguage
) -> ExtraSectionContext:
    """Una sección extra con el título en el idioma del CV (o en el otro si solo hay ese)."""
    items = {i.id: i for i in section.items}
    title = getattr(section.title, lang) or section.title.es or section.title.en or ""
    return ExtraSectionContext(
        title=title,
        items=[
            {"text": items[i].text, "date": format_month(items[i].date, lang)} for i in item_ids
        ],
    )


def build_context(
    content: CvContent,
    profile: CandidateProfile,
    hidden_sections: list[SectionName],
    accent_color: str | None = None,
    project_links: ProjectLinks = "url",
) -> dict[str, Any]:
    """Variables del contrato, salvo `photo`, que añade cada motor a su manera."""
    lang = content.language
    personal = profile.personal
    experiences = {e.id: e for e in profile.experience}
    projects = {p.id: p for p in profile.projects}
    education = {e.id: e for e in profile.education}
    certifications = {c.id: c for c in profile.certifications}
    extra_sections = {s.id: s for s in profile.extra_sections}

    experience = []
    for item in content.experience:
        exp = experiences[item.experience_id]
        experience.append(
            {
                "role": item.role or exp.role,
                "company": exp.company,
                "city": exp.city or "",
                "start": format_month(exp.start, lang),
                "end": format_month(exp.end, lang),
                "bullets": [b.text for b in item.bullets],
            }
        )

    # Idioma regional (gallego, catalán…) solo si el redactor lo decidió para esta oferta.
    regional = set() if content.include_regional_language else _regional_languages(profile)
    languages = [
        {"language": item.language, "level": item.level}
        for item in content.languages
        if fold(item.language) not in regional
    ]

    marked_links: dict[str, str] = {}

    def project_link(name: str, url: str | None) -> dict[str, str]:
        """`name` y `url` de un proyecto. Con `name`, el nombre va marcado y la dirección, vacía:
        las plantillas no la pintan y el motor convierte el nombre en enlace."""
        if not url or project_links == "url":
            return {"name": name, "url": url or ""}
        mark = LINK_START + chr(_LINK_INDEX + len(marked_links))
        marked_links[mark] = href(url)
        return {"name": f"{mark}{name}{LINK_END}", "url": ""}

    context: dict[str, Any] = {
        "name": personal.name,
        "subtitle": content.subtitle,
        "summary": content.summary,
        "contact": _contact(profile),
        "photo": "",
        "experience": experience,
        "projects": [
            {
                **project_link(projects[p.project_id].name, projects[p.project_id].url),
                "date": format_month(projects[p.project_id].date, lang),
                "bullets": [b.text for b in p.bullets],
            }
            for p in content.projects
        ],
        "education": [
            {
                "title": localized(education[i].title, lang)[0],
                "center": education[i].center,
                "start": format_month(education[i].start, lang),
                "end": format_month(education[i].end, lang),
                "detail": "",  # el perfil no tiene este campo
            }
            for i in content.education_ids
        ],
        "certifications": [
            {
                "name": localized(certifications[i].name, lang)[0],
                "issuer": _issuer(certifications[i], lang),
                "date": format_month(certifications[i].date, lang),
            }
            for i in content.certification_ids
        ],
        "extra_sections": [
            _extra_section(extra_sections[s.section_id], s.item_ids, lang)
            for s in content.extra_sections
        ],
        "skills": [SkillGroup(group=g.group, items=list(g.items)) for g in content.skills],
        "languages": languages,
        "labels": _labels(lang, [certifications[i] for i in content.certification_ids]),
        "accent_color": accent_color or "",
        "marked_links": marked_links,
    }
    # Una sección se muestra si no está oculta y tiene algo que mostrar (sin títulos huérfanos).
    context["show"] = {
        section: section not in hidden_sections and bool(context[section]) for section in SECTIONS
    }
    return context


def _issuer(cert: Certification, lang: CvLanguage) -> str:
    """Quien la expide y, si lo hay, el número (de colegiado, de carné…): «COAG · nº 4567»."""
    number = f"{LABELS[lang]['number']} {cert.number}" if cert.number else ""
    return " · ".join(part for part in (cert.issuer or "", number) if part)


def _labels(lang: CvLanguage, certifications: list[Certification]) -> dict[str, str]:
    """Los títulos del CV. Con una colegiación o un carné entre las certificaciones, su sección se
    llama «Habilitaciones y certificaciones»."""
    labels = dict(LABELS[lang])
    if any(c.kind in ("registration", "license") for c in certifications):
        labels["certifications"] = labels["credentials"]
    return labels


def link_text(url: str) -> str:
    """Cómo se escribe un enlace en el CV: sin `https://`, sin `www.` ni barra final."""
    text = re.sub(r"^https?://", "", url.strip(), flags=re.IGNORECASE)
    return re.sub(r"^www\.", "", text, flags=re.IGNORECASE).rstrip("/")


def _contact(profile: CandidateProfile) -> dict[str, Any]:
    personal = profile.personal
    return {
        "email": personal.email or "",
        "phone": personal.phone or "",
        "city": personal.city or "",
        "linkedin": personal.linkedin or "",
        "github": personal.github or "",
        # Fase 55.4: los enlaces del perfil marcados para el CV (portfolio, web, Behance…).
        "links": [
            {"kind": link.kind, "text": link_text(link.url), "url": link.url}
            for link in personal.links
            if not link.hide_in_cv
        ],
    }


def href(text: str) -> str:
    """URL de un enlace escrito sin esquema en el perfil (`github.com/x` → `https://github.com/x`)."""
    return text if text.lower().startswith(("http://", "https://")) else f"https://{text}"


# Un nombre que es un enlace viaja marcado hasta después del render, para no enlazar el mismo texto
# donde solo se nombra (el resumen, un logro). Caracteres de uso privado del plano 15, que ninguna
# fuente de iconos usa; el que sigue a `LINK_START` dice qué enlace es.
LINK_START, LINK_END = "\U000f0000", "\U000f0001"
_LINK_INDEX = 0xF0100
_LINK_MARKS = re.compile(f"{LINK_START}.?|{LINK_END}", re.DOTALL)


def without_marks(text: str) -> str:
    """El texto como se ve, sin las marcas de enlace."""
    return _LINK_MARKS.sub("", text)


def links(context: dict[str, Any]) -> dict[str, str]:
    """Textos del documento que se convierten en enlace → su URL.

    Solo los enlaces del perfil (LinkedIn, GitHub, los de `personal.links` y el de cada proyecto):
    los pone el código al renderizar, nunca la plantilla, que puede venir de un CV ajeno.
    """
    contact = context.get("contact", {})
    texts = [contact.get("linkedin", ""), contact.get("github", "")]
    texts += [p.get("url", "") for p in context.get("projects", [])]
    targets = {text: href(text) for text in texts if text}
    targets.update({link["text"]: link["url"] for link in contact.get("links", []) if link["text"]})
    targets.update(context.get("marked_links", {}))
    return targets


def split_links(text: str, targets: dict[str, str]) -> list[tuple[str, str | None]]:
    """`text` en trozos `(texto, url)`; `url` es `None` fuera de un enlace. Sin trozos vacíos.

    Un nombre marcado sale entero, con sus marcas: quien lo pinta las quita (`without_marks`)."""
    if not targets:
        return [(text, None)]
    pattern = re.compile(
        "|".join(
            re.escape(t) + (f"[^{LINK_END}]*{LINK_END}" if t.startswith(LINK_START) else "")
            for t in sorted(targets, key=lambda t: (t.startswith(LINK_START), len(t)), reverse=True)
        )
    )

    def target(found: str) -> str:
        return targets[found[:2] if found.startswith(LINK_START) else found]

    pieces: list[tuple[str, str | None]] = []
    position = 0
    for match in pattern.finditer(text):
        pieces += [(text[position : match.start()], None), (match.group(), target(match.group()))]
        position = match.end()
    pieces.append((text[position:], None))
    return [(piece, url) for piece, url in pieces if piece]


def build_letter_context(
    content: CoverLetterContent,
    profile: CandidateProfile,
    subtitle: str,
    accent_color: str | None,
    today: date,
) -> dict[str, Any]:
    """Variables del contrato de la carta (`CV_TEMPLATES.md` §Cartas), salvo `photo`.

    La cabecera es la del CV: `subtitle` es el del CV de la oferta (o el titular del perfil). La
    fecha, el lugar (tu ciudad) y el nombre los pone el código, no el agente.
    """
    lang = content.language
    return {
        "name": profile.personal.name,
        "subtitle": subtitle,
        "contact": _contact(profile),
        "photo": "",
        "accent_color": accent_color or "",
        "labels": dict(LABELS[lang]),
        "date": format_long_date(today, lang),
        "place": profile.personal.city or "",
        "recipient": content.recipient or "",
        "greeting": content.greeting,
        "paragraphs": [p.text for p in content.paragraphs],
        "sign_off": content.sign_off,
    }
