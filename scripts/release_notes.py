# /// script
# requires-python = ">=3.11"
# ///
"""Saca de los changelogs las notas de una versión, para la release de GitHub (fase 25.6).

Hay dos: `CHANGELOG.md` (español) y `CHANGELOG.en.md` (inglés), con las mismas versiones, fechas,
grupos y número de entradas. Las notas de la release van en inglés, que es lo que lee quien llega
desde la web en inglés o desde GitHub, con el español debajo en un desplegable.

Uso (desde la raíz del repo):
    python scripts/release_notes.py v0.2.0     # escribe en la salida las notas de [0.2.0]
    python scripts/release_notes.py --check    # comprueba los dos changelogs

Sale con 1, con el motivo en la salida de errores, si la etiqueta no es una versión semántica, si
un changelog no tiene su sección o la tiene vacía, si su estructura no es la esperada o si los dos
no van a la par.
Solo usa la biblioteca estándar: el workflow de release lo ejecuta sin instalar nada.
"""

from __future__ import annotations

import argparse
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CHANGELOG = ROOT / "CHANGELOG.md"
CHANGELOG_EN = ROOT / "CHANGELOG.en.md"


@dataclass(frozen=True)
class Language:
    unreleased: str
    groups: tuple[str, ...]  # los grupos de Keep a Changelog 1.1.0, en su orden


ES = Language(
    "Sin publicar", ("Añadido", "Cambiado", "Obsoleto", "Eliminado", "Corregido", "Seguridad")
)
EN = Language("Unreleased", ("Added", "Changed", "Deprecated", "Removed", "Fixed", "Security"))
UNRELEASED = ES.unreleased
GROUPS = ES.groups
SPANISH_SUMMARY = "Notas en español"

SEMVER = r"(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)"
TAG_RE = re.compile(rf"^v?({SEMVER})$")
VERSION_RE = re.compile(rf"^## \[({SEMVER})\] - (\d{{4}}-\d{{2}}-\d{{2}})$")
LINK_RE = re.compile(r"^\[([^\]]+)\]: (https://\S+)$")


@dataclass
class Section:
    name: str  # «Sin publicar» («Unreleased») o la versión, sin la «v»
    date: str | None
    line: int
    body: list[str] = field(default_factory=list)

    def text(self) -> str:
        return "\n".join(self.body).strip()

    def groups(self) -> list[tuple[str, int]]:
        """Sus grupos `### …`, cada uno con su número de entradas `- …`."""
        groups: list[tuple[str, int]] = []
        for line in self.body:
            if line.startswith("### "):
                groups.append((line[4:], 0))
            elif line.startswith("- ") and groups:
                name, count = groups[-1]
                groups[-1] = (name, count + 1)
        return groups


class ChangelogError(Exception):
    pass


def parse(text: str, lang: Language = ES) -> tuple[list[Section], dict[str, str]]:
    """Las secciones `## [...]`, en orden, y los enlaces `[nombre]: url` del final."""
    sections: list[Section] = []
    links: dict[str, str] = {}
    for number, line in enumerate(text.splitlines(), start=1):
        version = VERSION_RE.match(line)
        link = LINK_RE.match(line)
        if version:
            sections.append(Section(version.group(1), version.group(2), number))
        elif line == f"## [{lang.unreleased}]":
            sections.append(Section(lang.unreleased, None, number))
        elif line.startswith("## "):
            raise ChangelogError(
                f"Línea {number}: «{line}» no es «## [{lang.unreleased}]» "
                "ni «## [X.Y.Z] - AAAA-MM-DD»."
            )
        elif link:
            links[link.group(1)] = link.group(2)
        elif sections:
            sections[-1].body.append(line)
    return sections, links


def _semver(version: str) -> tuple[int, ...]:
    return tuple(int(part) for part in version.split("."))


def check(text: str, lang: Language = ES) -> list[str]:
    """Lo que no cumple la estructura esperada (vacío si está bien)."""
    unreleased, valid_groups = lang.unreleased, lang.groups
    try:
        sections, links = parse(text, lang)
    except ChangelogError as exc:
        return [str(exc)]
    errors: list[str] = []
    if not text.startswith("# Changelog\n"):
        errors.append("Tiene que empezar por «# Changelog».")
    if not sections or sections[0].name != unreleased:
        errors.append(f"La primera sección tiene que ser «## [{unreleased}]».")
    if [s.name for s in sections].count(unreleased) > 1:
        errors.append(f"Hay más de una sección «{unreleased}».")
    released = [s for s in sections if s.name != unreleased]
    if not released:
        errors.append("No hay ninguna versión publicada.")
    for newer, older in zip(released, released[1:], strict=False):
        if _semver(newer.name) <= _semver(older.name):
            errors.append(
                f"Las versiones van de la más nueva a la más vieja: {newer.name}, {older.name}."
            )
        if newer.date and older.date and newer.date < older.date:
            errors.append(f"La fecha de {newer.name} es anterior a la de {older.name}.")
    for section in sections:
        groups = [name for name, _ in section.groups()]
        unknown = [g for g in groups if g not in valid_groups]
        if unknown:
            errors.append(
                f"[{section.name}]: grupos desconocidos {unknown}; valen {', '.join(valid_groups)}."
            )
        known = [g for g in groups if g in valid_groups]
        if known != sorted(known, key=valid_groups.index) or len(set(known)) != len(known):
            errors.append(
                f"[{section.name}]: los grupos van una vez y en el orden {', '.join(valid_groups)}."
            )
        if section.name != unreleased and not any(x.startswith("- ") for x in section.body):
            errors.append(f"[{section.name}] no tiene ninguna entrada.")
        if section.name not in links:
            errors.append(f"Falta el enlace «[{section.name}]: https://…» al final.")
    return errors


def check_pair(es_text: str, en_text: str) -> list[str]:
    """Lo que no va a la par entre el changelog en español y el inglés en las versiones publicadas:
    las mismas, con la misma fecha, los mismos grupos y el mismo número de entradas en cada uno.
    Lo que está sin publicar no se compara: basta con que esté traducido al publicar la versión."""
    try:
        es_sections, _ = parse(es_text, ES)
        en_sections, _ = parse(en_text, EN)
    except ChangelogError:
        return []  # ya lo cuenta check()
    es_released = {s.name: s for s in es_sections if s.name != ES.unreleased}
    en_released = {s.name: s for s in en_sections if s.name != EN.unreleased}
    errors: list[str] = []
    if list(es_released) != list(en_released):
        errors.append(
            "CHANGELOG.md y CHANGELOG.en.md no tienen las mismas versiones: "
            f"{', '.join(es_released)} frente a {', '.join(en_released)}."
        )
    to_en = dict(zip(ES.groups, EN.groups, strict=True))
    for name, es_section in es_released.items():
        en_section = en_released.get(name)
        if en_section is None:
            continue
        if es_section.date != en_section.date:
            errors.append(
                f"[{name}]: fecha {es_section.date} en español y {en_section.date} en inglés."
            )
        es_groups = [(to_en.get(g, g), n) for g, n in es_section.groups()]
        en_groups = en_section.groups()
        if es_groups != en_groups:
            errors.append(
                f"[{name}]: los grupos o su número de entradas no coinciden: "
                f"{es_groups} en español y {en_groups} en inglés."
            )
    return errors


def notes_for(tag: str, text: str, lang: Language = ES) -> str:
    """El cuerpo de la sección de `tag` (`v0.2.0` o `0.2.0`), sin su título."""
    match = TAG_RE.match(tag)
    if not match:
        raise ChangelogError(f"«{tag}» no es una versión semántica (vX.Y.Z).")
    version = match.group(1)
    sections, _ = parse(text, lang)
    for section in sections:
        if section.name == version:
            body = section.text()
            if not body:
                raise ChangelogError(f"la sección [{version}] está vacía.")
            return body + "\n"
    raise ChangelogError(
        f"no hay sección «## [{version}] - AAAA-MM-DD». Pasa lo de "
        f"«{lang.unreleased}» a esa versión antes de poner la etiqueta."
    )


def release_notes(tag: str, es_text: str, en_text: str) -> str:
    """Las notas de la release: la sección en inglés y, debajo, la española en un desplegable."""
    english = notes_for(tag, en_text, EN)
    spanish = notes_for(tag, es_text, ES)
    return f"{english}\n<details>\n<summary>{SPANISH_SUMMARY}</summary>\n\n{spanish}\n</details>\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("tag", nargs="?", help="Etiqueta de la release, p. ej. v0.2.0.")
    parser.add_argument("--check", action="store_true", help="Solo comprueba los changelogs.")
    parser.add_argument("--changelog", type=Path, default=CHANGELOG)
    parser.add_argument("--changelog-en", type=Path, default=CHANGELOG_EN)
    args = parser.parse_args(argv)
    # En Windows la consola no es UTF-8: tildes, «» y → saldrían rotas.
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    if not args.check and not args.tag:
        parser.error("Indica una etiqueta (p. ej. v0.2.0) o --check.")
    es_text = args.changelog.read_text(encoding="utf-8")
    en_text = args.changelog_en.read_text(encoding="utf-8")
    errors = [f"CHANGELOG.md: {error}" for error in check(es_text, ES)]
    errors += [f"CHANGELOG.en.md: {error}" for error in check(en_text, EN)]
    errors += check_pair(es_text, en_text)
    if errors:
        for error in errors:
            print(error, file=sys.stderr)
        return 1
    if args.check:
        print("CHANGELOG.md y CHANGELOG.en.md: estructura correcta y a la par.")
        return 0
    try:
        notes = release_notes(args.tag, es_text, en_text)
    except ChangelogError as exc:
        print(f"Changelog: {exc}", file=sys.stderr)
        return 1
    sys.stdout.write(notes)
    return 0


if __name__ == "__main__":
    sys.exit(main())
