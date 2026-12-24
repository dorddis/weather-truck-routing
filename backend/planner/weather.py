"""Hourly forecasts for a list of places, and the weather at one place at one moment.

Open-Meteo is the main source. When it refuses or fails, MET Norway takes over, so one service
being down does not stop the app. A result always comes from one source and names it.
"""

from bisect import bisect_right
from collections.abc import Iterable, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from itertools import batched
from typing import Any

from django.core.cache import cache

from planner.geo import Point
from planner.http import RateLimiter, ServiceError, fetch_json

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
MET_NORWAY_URL = "https://api.met.no/weatherapi/locationforecast/2.0/complete"

FORECAST_DAYS = 16  # Today included.
OPEN_METEO_MAX_PLACES = 450  # Every place counts as one call, and 600 a minute are allowed.
OPEN_METEO_BATCH = 20
FORECAST_TTL_S = 3600
SKIP_OPEN_METEO_S = 60
MET_NORWAY_GRID_DEG = 0.2

MPH_PER_M_S = 2.23694
MM_PER_INCH = 25.4
SNOW_DEPTH_PER_WATER = 10  # The usual rule of thumb: 1 inch of water makes 10 inches of snow.

_open_meteo_pool = ThreadPoolExecutor(6, thread_name_prefix="open-meteo")
_met_norway_pool = ThreadPoolExecutor(12, thread_name_prefix="met-norway")
_met_norway_limiter = RateLimiter(1 / 18)  # The terms allow 20 requests per second.


class ForecastRangeError(Exception):
    """The trip runs past the last forecast hour."""

    def __init__(self, last_hour: datetime) -> None:
        super().__init__(f"The forecast ends at {last_hour.isoformat()}.")
        self.last_hour = last_hour


class TooManyPlacesError(Exception):
    """More forecasts than the free weather service allows in a minute."""

    def __init__(self, count: int) -> None:
        super().__init__(f"{count} places, but at most {OPEN_METEO_MAX_PLACES} are allowed.")
        self.count = count


@dataclass(frozen=True)
class Weather:
    wind_mph: float
    gust_mph: float | None
    rain_in: float  # Inches per hour.
    snow_in: float  # Inches per hour.


@dataclass(frozen=True)
class Forecast:
    """One place. Wind is the value at each time, the rest covers the time since the last entry."""

    times: list[int]  # Unix seconds.
    wind_mph: list[float]
    gust_mph: list[float | None]
    rain_in: list[float]
    snow_in: list[float]

    def at(self, moment: datetime) -> Weather:
        """Wind between the two nearest entries, and rain and snow of the hour that is running."""
        seconds = moment.timestamp()
        after = bisect_right(self.times, seconds)
        if after == 0 or after == len(self.times):
            raise ForecastRangeError(datetime.fromtimestamp(self.times[-1], UTC))
        start, end = self.times[after - 1], self.times[after]
        part = (seconds - start) / (end - start)
        wind = self.wind_mph[after - 1] * (1 - part) + self.wind_mph[after] * part
        gust = self.gust_mph[after]
        return Weather(
            wind_mph=round(wind, 1),
            gust_mph=None if gust is None else round(max(gust, wind), 1),
            rain_in=round(self.rain_in[after], 3),
            snow_in=round(self.snow_in[after], 3),
        )


@dataclass(frozen=True)
class ForecastSet:
    source: str
    forecasts: list[Forecast]  # Same order as the places asked for.


def last_forecast_hour(now: datetime) -> datetime:
    midnight = now.astimezone(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    return midnight + timedelta(days=FORECAST_DAYS, hours=-1)


def forecasts(places: Sequence[Point], start: datetime, end: datetime) -> ForecastSet:
    """Forecasts that cover start to end. Raises ServiceError only when both sources fail."""
    last_hour = last_forecast_hour(datetime.now(UTC))
    if end >= last_hour:
        raise ForecastRangeError(last_hour)
    if len(set(places)) > OPEN_METEO_MAX_PLACES:
        raise TooManyPlacesError(len(set(places)))
    if not cache.get("skip-open-meteo"):
        try:
            return _open_meteo(places, start, end)
        except ServiceError:
            cache.set("skip-open-meteo", True, SKIP_OPEN_METEO_S)
    return _met_norway(places, end)


def _open_meteo(places: Sequence[Point], start: datetime, end: datetime) -> ForecastSet:
    first_day, last_day = (
        start.astimezone(UTC).date().isoformat(),
        (end + timedelta(hours=1)).astimezone(UTC).date().isoformat(),
    )

    def load(batch: Sequence[Point]) -> list[Forecast]:
        params = {
            "latitude": ",".join(f"{lat:.2f}" for lat, _ in batch),
            "longitude": ",".join(f"{lon:.2f}" for _, lon in batch),
            "hourly": "wind_speed_10m,wind_gusts_10m,rain,showers,snowfall",
            "start_date": first_day,
            "end_date": last_day,
            "wind_speed_unit": "mph",
            "precipitation_unit": "inch",
            "timeformat": "unixtime",
        }
        data = fetch_json("Weather (Open-Meteo)", OPEN_METEO_URL, params=params, timeout=20)
        return [_parse_open_meteo(place) for place in (data if len(batch) > 1 else [data])]

    keys = {p: f"open-meteo:{p[0]:.2f},{p[1]:.2f}:{first_day}:{last_day}" for p in places}
    found: dict[str, Forecast] = cache.get_many(keys.values())
    missing = [p for p, key in keys.items() if key not in found]
    batches = list(batched(missing, OPEN_METEO_BATCH, strict=False))
    for batch, loaded in zip(batches, _open_meteo_pool.map(load, batches), strict=True):
        found |= {keys[p]: forecast for p, forecast in zip(batch, loaded, strict=True)}
    cache.set_many({keys[p]: found[keys[p]] for p in missing}, FORECAST_TTL_S)
    return ForecastSet("Open-Meteo", [found[keys[p]] for p in places])


def _parse_open_meteo(place: dict[str, Any]) -> Forecast:
    hourly = place["hourly"]
    if any(None in hourly[name] for name in ("wind_speed_10m", "rain", "showers", "snowfall")):
        raise ServiceError("Weather (Open-Meteo)", "left out some hours")
    return Forecast(
        times=hourly["time"],
        wind_mph=hourly["wind_speed_10m"],
        gust_mph=hourly["wind_gusts_10m"],
        rain_in=[a + b for a, b in zip(hourly["rain"], hourly["showers"], strict=True)],
        snow_in=hourly["snowfall"],
    )


def _met_norway(places: Sequence[Point], end: datetime) -> ForecastSet:
    """One request per place, so places are moved to a grid of 0.2 degrees (at most 9 miles)."""

    def snap(place: Point) -> Point:
        lat, lon = (round(round(x / MET_NORWAY_GRID_DEG) * MET_NORWAY_GRID_DEG, 1) for x in place)
        return lat, lon

    def load(place: Point) -> Forecast:
        key = f"met-norway:{place[0]},{place[1]}"
        forecast: Forecast | None = cache.get(key)
        if forecast is None:
            _met_norway_limiter.wait()
            params = {"lat": place[0], "lon": place[1]}
            data = fetch_json(
                "Backup weather (MET Norway)", MET_NORWAY_URL, params=params, timeout=20
            )
            forecast = _parse_met_norway(data["properties"]["timeseries"])
            cache.set(key, forecast, FORECAST_TTL_S)
        if end.timestamp() >= forecast.times[-1]:
            raise ServiceError(
                "Weather",
                "the main source is not answering and the backup source does not reach that far",
            )
        return forecast

    cells = dict.fromkeys(snap(p) for p in places)
    loaded = dict(zip(cells, _met_norway_pool.map(load, cells), strict=True))
    return ForecastSet("MET Norway (backup)", [loaded[snap(p)] for p in places])


def _parse_met_norway(series: Iterable[dict[str, Any]]) -> Forecast:
    """Rain and snow are given for the hours after an entry. They are stored with the next one."""
    times: list[int] = []
    wind: list[float] = []
    rain, snow = [0.0], [0.0]
    for entry in series:
        times.append(int(datetime.fromisoformat(entry["time"]).timestamp()))
        data = entry["data"]
        wind.append(data["instant"]["details"]["wind_speed"] * MPH_PER_M_S)
        hours = 1 if "next_1_hours" in data else 6
        if (period := data.get(f"next_{hours}_hours")) is None:
            break  # The last entry has wind only.
        water_in = period["details"]["precipitation_amount"] / hours / MM_PER_INCH
        is_snow = "snow" in period["summary"]["symbol_code"]
        rain.append(0.0 if is_snow else water_in)
        snow.append(water_in * SNOW_DEPTH_PER_WATER if is_snow else 0.0)
    size = len(times)
    return Forecast(times, wind, [None] * size, rain[:size], snow[:size])
