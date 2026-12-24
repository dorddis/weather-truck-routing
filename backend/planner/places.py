"""Place search and time zones."""

from dataclasses import dataclass
from typing import Any
from zoneinfo import ZoneInfo

import tzfpy
from django.core.cache import cache

from planner.geo import Point, distance_mi
from planner.http import ServiceError, fetch_json

PHOTON_URL = "https://photon.komoot.io/api/"
OPEN_METEO_GEOCODER_URL = "https://geocoding-api.open-meteo.com/v1/search"
MAX_RESULTS = 6
PLACES_TTL_S = 24 * 3600


@dataclass(frozen=True)
class Place:
    label: str
    lat: float
    lon: float
    timezone: str


def zone_at(point: Point) -> ZoneInfo:
    return ZoneInfo(tzfpy.get_tz(point[1], point[0]) or "UTC")


def search(query: str) -> list[Place]:
    key = "places:" + "_".join(query.lower().split())
    found: list[Place] | None = cache.get(key)
    if found is None:
        try:
            found = _photon(query)
        except ServiceError:
            found = _open_meteo(query)
        cache.set(key, found, PLACES_TTL_S)
    return found


def _place(label: str, lat: float, lon: float) -> Place:
    return Place(label, round(lat, 5), round(lon, 5), zone_at((lat, lon)).key)


def _photon(query: str) -> list[Place]:
    # Leans towards the middle of the US without hiding other places.
    params = {"q": query, "limit": 15, "lang": "en", "lat": 39.8, "lon": -98.6, "zoom": 4}
    data = fetch_json("Place search (Photon)", PHOTON_URL, params=params, timeout=5)
    places: list[Place] = []
    for feature in data["features"]:
        lon, lat = feature["geometry"]["coordinates"]
        place = _place(_photon_label(feature["properties"]), lat, lon)
        # The same town is often listed twice, as a town and as an administrative area.
        if not any(
            p.label == place.label and distance_mi((p.lat, p.lon), (lat, lon)) < 30 for p in places
        ):
            places.append(place)
    return places[:MAX_RESULTS]


def _photon_label(found: dict[str, Any]) -> str:
    street = " ".join(filter(None, [found.get("housenumber"), found.get("street")]))
    country = "" if found.get("countrycode") == "US" else found.get("country")
    city = found.get("city") or found.get("county")
    parts = [
        found.get("name") or street,
        city if found.get("type") != "city" else "",
        found.get("state"),
        country,
    ]
    return ", ".join(dict.fromkeys(part for part in parts if part))


def _open_meteo(query: str) -> list[Place]:
    params = {"name": query.split(",", maxsplit=1)[0], "count": MAX_RESULTS, "language": "en"}
    data = fetch_json("Place search", OPEN_METEO_GEOCODER_URL, params=params, timeout=5)
    places = []
    for found in data.get("results", []):
        country = "" if found.get("country_code") == "US" else found.get("country")
        parts = [found["name"], found.get("admin1"), country]
        label = ", ".join(dict.fromkeys(part for part in parts if part))
        places.append(_place(label, found["latitude"], found["longitude"]))
    return places
