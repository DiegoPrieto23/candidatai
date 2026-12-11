"""Comprobaciones del CV: el contenido antes de guardarlo y el PDF después de renderizarlo.

- `validate_content`: lo que el código puede comprobar de `POLICIES.md` §1 sin IA (ids y evidencias
  que existen en el perfil, skills del perfil, skills básicas solo si la oferta las pide). Lo demás
  (que un bullet diga lo mismo que su evidencia) lo revisa el rol `verifier`.
- `render_warnings` y `keyword_coverage`: los avisos de `CV_TEMPLATES.md` §Avisos y qué keywords
  de la oferta aparecen de verdad en el PDF.
"""

import re
from collections.abc import Iterable

from pydantic import BaseModel

from app.core.policies import get_skill_aliases
from app.core.validation import quoted, similar
from app.schemas.cv import CvContent, fold_key
from app.schemas.llm_io import JobExtraction
from app.schemas.profile import CandidateProfile, LocalizedTitle, localized
from app.services.documents.options import RenderWarning, ResolvedOptions
from app.services.documents.templates import Template
from app.services.matching.skills import alias_index, canonical
from app.services.normalize import fold

_KEEP = "+#"  # C++, C#

# Cómo presenta el redactor una skill básica (POLICIES §1): «conocimientos de dbt».
_BASIC_PREFIXES = (
    "conocimientos basicos de",
    "conocimientos de",
    "nociones de",
    "basic knowledge of",
    "working knowledge of",
    "knowledge of",
    "familiarity with",
)


# La forma que se pide para una skill básica, según el idioma del CV.
_BASIC_FORM = {"es": "Conocimientos de {}", "en": "Knowledge of {}"}


class ContentIssue(BaseModel):
    field: str  # relativo al contenido; la interfaz para agentes le pone delante `root` y puntos
    received: str | None
    reason: str
    expected: str | None = None
    hint: str | None = None


def similar_hint(value: str, valid: Iterable[str], what: str) -> str | None:
    """«<what> del perfil más parecidos: `a`, `b`…» (los 5 más cercanos), o None si no hay."""
    close = similar(value, sorted(valid), n=5)
    return f"{what} del perfil más parecidos: {quoted(close)}." if close else None


def skill_hint(value: str, profile: CandidateProfile) -> str:
    """Una skill que no está en el perfil, a menudo traducida: el nombre tal cual del perfil."""
    names = [s.name for s in profile.skills] + list(profile.basic_skills)
    close = similar(value, names, n=3, cutoff=0.5)
    base = "Usa el nombre tal como aparece en el perfil, sin traducirlo aunque el CV sea en otro "
    if close:
        return base + f"idioma: {quoted(close)}."
    return base + "idioma (`get_profile` con `skills`). Si no la tienes, quítala."


class CvContentError(ValueError):
    """El contenido incumple las reglas; `issues` dice dónde y por qué, para corregir."""

    root = "content"  # el campo de la entrada que lo lleva (`save_cv_content`)

    def __init__(self, issues: list[ContentIssue]) -> None:
        self.issues = issues
        count = len(issues)
        noun = "problema" if count == 1 else "problemas"
        super().__init__(
            f"El contenido del CV no es válido ({count} {noun}): "
            + ", ".join(i.field for i in issues)
            + "."
        )


def _strip_basic_prefix(item: str) -> str:
    words = item.split()
    for prefix in _BASIC_PREFIXES:
        n = len(prefix.split())
        if len(words) > n and fold(" ".join(words[:n])) == prefix:
            return " ".join(words[n:])
    return item


def skill_key(name: str, index: dict[str, str]) -> str:
    return canonical(_strip_basic_prefix(name), index)


def citable_refs(profile: CandidateProfile) -> dict[str, str]:
    """Lo que una carta o una respuesta puede citar: lo del CV y, además, las historias STAR."""
    refs = profile.evidence_refs()
    for story in profile.stories:
        refs[story.id] = f"Historia «{story.title}»: {story.result}"
    return refs


def requested_skills(extraction: JobExtraction | None) -> list[str]:
    if extraction is None:
        return []
    return [*extraction.must_have_skills, *extraction.nice_to_have_skills]


def validate_content(
    content: CvContent, profile: CandidateProfile, extraction: JobExtraction | None
) -> None:
    """Lanza `CvContentError` con todos los problemas juntos, o no hace nada si está bien."""
    issues: list[ContentIssue] = []
    refs = profile.evidence_refs()
    experiences = {e.id for e in profile.experience}
    projects = {p.id for p in profile.projects}

    def check_ids(field: str, ids: Iterable[str], valid: set[str], what: str) -> None:
        for i, value in enumerate(ids):
            if value not in valid:
                issues.append(
                    ContentIssue(
                        field=f"{field}[{i}]",
                        received=value,
                        reason=f"No existe {what} con ese id en el perfil.",
                        hint=similar_hint(value, valid, "Ids"),
                    )
                )

    def check_bullets(field: str, bullets: Iterable[object]) -> None:
        for b, bullet in enumerate(bullets):
            for e, ref in enumerate(bullet.evidence):  # type: ignore[attr-defined]
                if ref not in refs:
                    issues.append(
                        ContentIssue(
                            field=f"{field}.bullets[{b}].evidence[{e}]",
                            received=ref,
                            reason="La evidencia no existe en el perfil (p. ej. `exp-acme/a2`).",
                            hint=similar_hint(ref, refs, "Evidencias"),
                        )
                    )

    for i, item in enumerate(content.experience):
        field = f"experience[{i}]"
        if item.experience_id not in experiences:
            issues.append(
                ContentIssue(
                    field=f"{field}.experience_id",
                    received=item.experience_id,
                    reason="No existe una experiencia con ese id en el perfil.",
                    hint=similar_hint(item.experience_id, experiences, "Experiencias"),
                )
            )
        check_bullets(field, item.bullets)
    for i, item in enumerate(content.projects):
        field = f"projects[{i}]"
        if item.project_id not in projects:
            issues.append(
                ContentIssue(
                    field=f"{field}.project_id",
                    received=item.project_id,
                    reason="No existe un proyecto con ese id en el perfil.",
                    hint=similar_hint(item.project_id, projects, "Proyectos"),
                )
            )
        check_bullets(field, item.bullets)
    check_ids(
        "education_ids", content.education_ids, {e.id for e in profile.education}, "una formación"
    )
    check_ids(
        "certification_ids",
        content.certification_ids,
        {c.id for c in profile.certifications},
        "una certificación",
    )
    extra_sections = {s.id: {i.id for i in s.items} for s in profile.extra_sections}
    for i, section in enumerate(content.extra_sections):
        field = f"extra_sections[{i}]"
        if section.section_id not in extra_sections:
            issues.append(
                ContentIssue(
                    field=f"{field}.section_id",
                    received=section.section_id,
                    reason="No existe una sección extra con ese id en el perfil.",
                    hint=similar_hint(section.section_id, extra_sections, "Secciones"),
                )
            )
            continue
        check_ids(
            f"{field}.item_ids",
            section.item_ids,
            extra_sections[section.section_id],
            f"un item de `{section.section_id}`",
        )

    index = alias_index()
    levels = {canonical(s.name, index): s.level for s in profile.skills}
    basics = {canonical(name, index) for name in profile.basic_skills}
    requested = {canonical(s, index) for s in requested_skills(extraction)}

    def is_basic(key: str) -> bool:
        return (key in basics and key not in levels) or levels.get(key) == "B"

    for g, group in enumerate(content.skills):
        for s, item in enumerate(group.items):
            key = skill_key(item, index)
            field = f"skills[{g}].items[{s}]"
            if key not in levels and key not in basics:
                issues.append(
                    ContentIssue(
                        field=field,
                        received=item,
                        reason="Esta skill no está en el perfil (`skills` ni `basic_skills`). Si "
                        "la tienes, añádela primero con el skill `update-profile`.",
                        hint=skill_hint(item, profile),
                    )
                )
            elif is_basic(key) and key not in requested:
                issues.append(
                    ContentIssue(
                        field=field,
                        received=item,
                        reason="Es una skill básica (nivel B o `basic_skills`) y la oferta no la "
                        "pide: quítala del CV.",
                    )
                )
            elif is_basic(key) and _strip_basic_prefix(item) == item:
                # Suelta en la lista se lee como experiencia; POLICIES §1.2 pide decir que son
                # conocimientos.
                issues.append(
                    ContentIssue(
                        field=field,
                        received=item,
                        reason="Es una skill básica (nivel B o `basic_skills`): solo puede salir "
                        "como conocimientos, nunca como una skill más de la lista.",
                        expected=_BASIC_FORM[content.language].format(item),
                    )
                )

    issues += _subtitle_issues(content, levels, basics, index)
    issues += _group_language_issues(content)
    languages = {language_key(item.language) for item in profile.languages}
    issues += _coverage_issues(content, refs, set(levels) | basics, languages, index, extraction)
    issues += _coverage_where_issues(content, refs, set(levels) | basics, languages, index)

    if issues:
        raise CvContentError(issues)


# Palabras sueltas que delatan un nombre de grupo escrito en el otro idioma («Testing y calidad del
# dato» en un CV en inglés). Solo palabras gramaticales: los nombres de skills no se traducen. Hacen
# falta dos para rechazarlo: una sola puede ser parte de un nombre propio o una mezcla habitual
# («Cloud and DevOps» en un CV en español); eso lo revisa el verificador.
_FOREIGN_WORDS: dict[str, frozenset[str]] = {
    "en": frozenset({"y", "de", "del", "la", "las", "los", "el", "para", "con", "datos"}),
    "es": frozenset({"and", "of", "the", "for", "with"}),
}


MIN_FOREIGN_WORDS = 2


def foreign_words(text: str, language: str) -> list[str]:
    """Las palabras gramaticales del otro idioma que trae `text` (vacío si no hay o si el idioma
    no tiene lista)."""
    foreign = _FOREIGN_WORDS.get(language, frozenset())
    return [w for w in re.split(r"[^\w]+", fold(text)) if w in foreign]


_LANGUAGE_NAMES = {"es": "español", "en": "inglés"}


def _in_cv_language(value: str | LocalizedTitle, language: str) -> bool:
    """Si lo que saldría en el CV está en su idioma. Un texto sin idioma (`str`) se da por bueno
    salvo que traiga palabras gramaticales del otro («Grado en Ciencia de Datos» en inglés)."""
    text, own = localized(value, language)
    if not own:
        return False
    if isinstance(value, LocalizedTitle):
        return True
    return len(foreign_words(text, language)) < MIN_FOREIGN_WORDS


def untranslated_warnings(content: CvContent, profile: CandidateProfile) -> list[RenderWarning]:
    """`untranslated` (fase 49.5): la formación o la certificación que sale tal cual del perfil no
    tiene versión en el idioma del CV. Sale con la que hay: el render nunca traduce."""
    language = content.language
    education = {e.id: e for e in profile.education}
    certifications = {c.id: c for c in profile.certifications}
    missing = [
        f"la formación «{localized(education[i].title, language)[0]}»"
        for i in content.education_ids
        if i in education and not _in_cv_language(education[i].title, language)
    ]
    missing += [
        f"la certificación «{localized(certifications[i].name, language)[0]}»"
        for i in content.certification_ids
        if i in certifications and not _in_cv_language(certifications[i].name, language)
    ]
    if not missing:
        return []
    name = _LANGUAGE_NAMES.get(language, language)
    return [
        RenderWarning(
            code="untranslated",
            message=f"Sin versión en {name} en el perfil: {', '.join(missing)}. El CV la lleva "
            f"como está; añade el título en {name} en «Mi perfil» y vuelve a generar el diseño.",
        )
    ]


def _group_language_issues(content: CvContent) -> list[ContentIssue]:
    issues: list[ContentIssue] = []
    for g, group in enumerate(content.skills):
        found = foreign_words(group.group, content.language)
        if len(found) >= MIN_FOREIGN_WORDS:
            issues.append(
                ContentIssue(
                    field=f"skills[{g}].group",
                    received=group.group,
                    reason=f"El nombre del grupo no está en el idioma del CV (`{content.language}`)"
                    f": {quoted(found)}.",
                    hint="Escribe el nombre del grupo en el idioma del CV; las skills, con su "
                    "nombre del perfil o un alias.",
                )
            )
    return issues


def requirement_names(extraction: JobExtraction | None) -> dict[str, tuple[str, str]]:
    """Lo que puede citar `coverage.requirement`, por clave: (texto literal, kind).

    Los requisitos de la extracción; si es anterior a ellos, las skills obligatorias (`basic`) y
    deseables (`preferred`).
    """
    if extraction is None:
        return {}
    names: dict[str, tuple[str, str]] = {}
    if extraction.requirements:
        for r in extraction.requirements:
            names.setdefault(fold_key(r.text), (r.text, r.kind))
        return names
    for skill in extraction.must_have_skills:
        names.setdefault(fold_key(skill), (skill, "basic"))
    for skill in extraction.nice_to_have_skills:
        names.setdefault(fold_key(skill), (skill, "preferred"))
    return names


def language_key(name: str) -> str:
    """«Inglés (C1)» o «inglés» -> «ingles»: un idioma del perfil, con su nivel o sin él."""
    return fold(re.sub(r"\s*\([^)]*\)\s*$", "", name))


def _coverage_issues(
    content: CvContent,
    refs: dict[str, str],
    skills: set[str],
    languages: set[str],
    index: dict[str, str],
    extraction: JobExtraction | None,
) -> list[ContentIssue]:
    """`coverage` cita requisitos de la extracción y pruebas del perfil: ids (`exp-x/a1`), el
    nombre de una skill del perfil, cuando solo la respalda la lista de skills, o un idioma del
    perfil."""
    issues: list[ContentIssue] = []
    names = requirement_names(extraction)
    texts = [n for n, _ in names.values()]
    for c, item in enumerate(content.coverage):
        field = f"coverage[{c}]"
        known = names.get(fold_key(item.requirement))
        if known is None:
            issues.append(
                ContentIssue(
                    field=f"{field}.requirement",
                    received=item.requirement,
                    reason="No es un requisito de la extracción de la oferta: copia su texto "
                    "literal (o, sin requisitos, el nombre de una skill que pide).",
                    hint=similar_hint(item.requirement, texts, "Requisitos")
                    if names
                    else "La oferta no tiene extracción: deja `coverage` vacío.",
                )
            )
        elif known[1] != item.kind:
            issues.append(
                ContentIssue(
                    field=f"{field}.kind",
                    received=item.kind,
                    reason="No coincide con el tipo del requisito en la extracción.",
                    expected=known[1],
                )
            )
        for e, ref in enumerate(item.evidence):
            if (
                ref not in refs
                and canonical(ref, index) not in skills
                and language_key(ref) not in languages
            ):
                issues.append(
                    ContentIssue(
                        field=f"{field}.evidence[{e}]",
                        received=ref,
                        reason="La evidencia no existe en el perfil: un id (`exp-acme/a2`), el "
                        "nombre de una skill del perfil o un idioma del perfil («Inglés»).",
                        hint=similar_hint(ref, refs, "Evidencias"),
                    )
                )
    return issues


def _subtitle_issues(
    content: CvContent, levels: dict[str, str], basics: set[str], index: dict[str, str]
) -> list[ContentIssue]:
    """El subtítulo destaca solo skills F/C+: una C, una B o una básica va dentro de un logro."""
    issues: list[ContentIssue] = []
    for part in (p.strip() for p in content.subtitle.split("·")):
        if not part:
            continue
        key = canonical(part, index)
        level = levels.get(key, "basic" if key in basics else None)
        if level in ("C", "B", "basic"):
            issues.append(
                ContentIssue(
                    field="subtitle",
                    received=part,
                    reason="El subtítulo solo destaca skills de nivel F o C+: esta es de nivel "
                    f"{'B' if level == 'basic' else level}. Cámbiala por una F o C+ que pida la "
                    "oferta, o quítala; puede seguir en el logro que la respalda.",
                )
            )
    return issues


def _coverage_where_issues(
    content: CvContent,
    refs: dict[str, str],
    skills: set[str],
    languages: set[str],
    index: dict[str, str],
) -> list[ContentIssue]:
    """Un requisito `covered` sale de verdad donde dice `where`.

    Se comprueba lo que se puede sin IA: las skills citadas (en el resumen, en la lista o en un
    bullet) y los ids (un bullet que cita esa evidencia, una formación o certificación incluida).
    Si la prueba no se puede comprobar así (un id en el resumen), se da por buena.
    """
    summary = fold_text(content.summary)
    listed = {skill_key(item, index) for group in content.skills for item in group.items}
    sections = {
        "experience": [(e.experience_id, e.bullets) for e in content.experience],
        "projects": [(p.project_id, p.bullets) for p in content.projects],
    }
    included = {
        "education": set(content.education_ids),
        "certifications": set(content.certification_ids),
    }
    cv_languages = {language_key(item.language) for item in content.languages}
    issues: list[ContentIssue] = []
    for c, item in enumerate(content.coverage):
        if item.status != "covered":
            continue
        ids = [e for e in item.evidence if e in refs]
        named = [e for e in item.evidence if e not in refs and canonical(e, index) in skills]
        spoken = [
            language_key(e)
            for e in item.evidence
            if e not in refs and e not in named and language_key(e) in languages
        ]
        if not ids and not named and not spoken:
            continue  # ninguna evidencia existe: ya lo dice `_coverage_issues`
        for where in item.where:
            found = True
            if where == "summary":
                found = (
                    bool(ids)
                    or any(skill_mentioned(summary, s, index) for s in named)
                    or any(re.search(rf"\b{re.escape(lang)}\b", summary) for lang in spoken)
                )
            elif where == "languages":
                found = any(lang in cv_languages for lang in spoken)
            elif where == "skills":
                found = not named or any(canonical(s, index) in listed for s in named)
            elif where in sections:
                entries = sections[where]
                cited = {ev for _, bullets in entries for b in bullets for ev in b.evidence}
                text = fold_text(" ".join(b.text for _, bullets in entries for b in bullets))
                found = any(
                    ref in cited or any(ref == entry_id for entry_id, _ in entries) for ref in ids
                ) or any(skill_mentioned(text, s, index) for s in named)
            elif where in included:
                found = any(ref in included[where] for ref in ids)
            if not found:
                issues.append(
                    ContentIssue(
                        field=f"coverage[{c}].where",
                        received=where,
                        reason=f"El requisito «{item.requirement}» no sale en `{where}` con la "
                        "evidencia citada: menciónalo ahí o quita esa sección de `where` (si no "
                        "sale en ninguna, es `gap`).",
                    )
                )
    return issues


# --- Tras el render -------------------------------------------------------------------------


class KeywordCoverage(BaseModel):
    """Keywords de la oferta (skills obligatorias y deseables) en el texto del PDF."""

    present: list[str]
    missing: list[str]


def _names_for(keyword: str, index: dict[str, str]) -> set[str]:
    key = canonical(keyword, index)
    names = {fold(keyword, keep=_KEEP)}
    for name, aliases in get_skill_aliases().items():
        if canonical(name, index) == key:
            names |= {fold(n, keep=_KEEP) for n in (name, *aliases)}
    return {n for n in names if n}


def skill_mentioned(folded_text: str, skill: str, index: dict[str, str]) -> bool:
    """¿Aparece la skill (o uno de sus alias) en el texto ya normalizado con `fold_text`?"""
    return any(
        re.search(rf"(?<![\w+#]){re.escape(name)}(?![\w+#])", folded_text)
        for name in _names_for(skill, index)
    )


def fold_text(text: str) -> str:
    return fold(text, keep=_KEEP)


def keyword_coverage(text: str, extraction: JobExtraction | None) -> KeywordCoverage:
    index = alias_index()
    haystack = fold(text, keep=_KEEP)
    present: list[str] = []
    missing: list[str] = []
    seen: set[str] = set()
    for keyword in requested_skills(extraction):
        key = canonical(keyword, index)
        if not key or key in seen:
            continue
        seen.add(key)
        found = skill_mentioned(haystack, keyword, index)
        (present if found else missing).append(keyword)
    return KeywordCoverage(present=present, missing=missing)


def render_warnings(
    content: CvContent,
    template: Template,
    resolved: ResolvedOptions,
    pages: int,
    substituted_fonts: list[str],
) -> list[RenderWarning]:
    """Avisos del render (`CV_TEMPLATES.md` §Avisos), además de los de la resolución de opciones."""
    warnings = list(resolved.warnings)
    meta = template.meta
    if pages > resolved.max_pages:
        warnings.append(
            RenderWarning(
                code="too_long",
                message=f"El CV ocupa {pages} páginas y el máximo es {resolved.max_pages}. "
                "Recorta contenido (nunca márgenes ni fuente).",
            )
        )
    if resolved.offer.ats and not meta.ats_friendly:
        warnings.append(
            RenderWarning(
                code="not_ats_friendly",
                message=f"La oferta usa {resolved.offer.ats} y la plantilla «{meta.id}» no es apta "
                "para ATS: considera `ats-simple`.",
            )
        )
    present = {
        "summary": bool(content.summary),
        "experience": bool(content.experience),
        "projects": bool(content.projects),
        "education": bool(content.education_ids),
        "certifications": bool(content.certification_ids),
        "extra_sections": bool(content.extra_sections),
        "skills": bool(content.skills),
        "languages": bool(content.languages),
    }
    unsupported = [
        s
        for s, has in present.items()
        if has and s not in meta.sections and s not in resolved.hidden_sections
    ]
    if unsupported:
        warnings.append(
            RenderWarning(
                code="section_not_supported",
                message=f"La plantilla «{meta.id}» no muestra: {', '.join(unsupported)}.",
            )
        )
    if meta.engine == "html":
        warnings.append(
            RenderWarning(
                code="pdf_only",
                message=f"La plantilla «{meta.id}» es html: solo hay PDF. Si el portal pide Word, "
                "renderiza con una plantilla docx (p. ej. `ats-simple`).",
            )
        )
    if substituted_fonts:
        warnings.append(
            RenderWarning(
                code="font_substituted",
                message="Falta la fuente "
                + ", ".join(substituted_fonts)
                + " y el PDF usa otra: instalada, se ve como la plantilla.",
            )
        )
    return warnings
