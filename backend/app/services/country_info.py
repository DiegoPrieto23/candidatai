"""Idioma de búsqueda y moneda de cada país donde se puede buscar (fase 56.3).

El idioma es el de los títulos de las ofertas de sus portales (el agente adapta los puestos del
perfil a él); la moneda, la de los sueldos que se publican allí (la del sueldo mínimo por
defecto). Un país que no está aquí no tiene ni lo uno ni lo otro: se busca como está escrito y el
mínimo se queda en la moneda que tenga.
"""

from typing import NamedTuple


class CountryInfo(NamedTuple):
    language: str  # ISO 639-1
    currency: str  # ISO 4217


COUNTRIES: dict[str, CountryInfo] = {
    # Español
    "ES": CountryInfo("es", "EUR"),
    "MX": CountryInfo("es", "MXN"),
    "AR": CountryInfo("es", "ARS"),
    "CO": CountryInfo("es", "COP"),
    "CL": CountryInfo("es", "CLP"),
    "PE": CountryInfo("es", "PEN"),
    "EC": CountryInfo("es", "USD"),
    "UY": CountryInfo("es", "UYU"),
    "PY": CountryInfo("es", "PYG"),
    "BO": CountryInfo("es", "BOB"),
    "VE": CountryInfo("es", "VES"),
    "CR": CountryInfo("es", "CRC"),
    "PA": CountryInfo("es", "USD"),
    "GT": CountryInfo("es", "GTQ"),
    "HN": CountryInfo("es", "HNL"),
    "SV": CountryInfo("es", "USD"),
    "NI": CountryInfo("es", "NIO"),
    "DO": CountryInfo("es", "DOP"),
    "CU": CountryInfo("es", "CUP"),
    "PR": CountryInfo("es", "USD"),
    # Inglés
    "US": CountryInfo("en", "USD"),
    "GB": CountryInfo("en", "GBP"),
    "IE": CountryInfo("en", "EUR"),
    "CA": CountryInfo("en", "CAD"),
    "AU": CountryInfo("en", "AUD"),
    "NZ": CountryInfo("en", "NZD"),
    "AE": CountryInfo("en", "AED"),
    # Otros
    "PT": CountryInfo("pt", "EUR"),
    "BR": CountryInfo("pt", "BRL"),
    "FR": CountryInfo("fr", "EUR"),
    "BE": CountryInfo("fr", "EUR"),
    "LU": CountryInfo("fr", "EUR"),
    "DE": CountryInfo("de", "EUR"),
    "AT": CountryInfo("de", "EUR"),
    "CH": CountryInfo("de", "CHF"),
    "IT": CountryInfo("it", "EUR"),
    "NL": CountryInfo("nl", "EUR"),
    "DK": CountryInfo("da", "DKK"),
    "SE": CountryInfo("sv", "SEK"),
    "NO": CountryInfo("no", "NOK"),
    "FI": CountryInfo("fi", "EUR"),
    "PL": CountryInfo("pl", "PLN"),
}


def language_of(country: str | None) -> str | None:
    info = COUNTRIES.get(country or "")
    return info.language if info else None


def currency_of(country: str | None) -> str | None:
    info = COUNTRIES.get(country or "")
    return info.currency if info else None
