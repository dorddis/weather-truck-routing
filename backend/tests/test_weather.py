from datetime import UTC, datetime, timedelta

import pytest

from planner.weather import (
    Forecast,
    ForecastRangeError,
    TooManyPlacesError,
    forecasts,
    last_forecast_hour,
)
from tests.fakes import FakeServices

NOW = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
SOON = NOW + timedelta(hours=5)
PLACE = (40.0, -100.0)
NINE = datetime(2027, 1, 5, 9, tzinfo=UTC)
FORECAST = Forecast(
    times=[int((NINE + timedelta(hours=h)).timestamp()) for h in range(3)],
    wind_mph=[20.0, 30.0, 10.0],
    gust_mph=[25.0, 45.0, 50.0],
    rain_in=[0.0, 0.2, 0.4],
    snow_in=[0.0, 1.0, 2.0],
)


def test_wind_is_read_between_two_hours() -> None:
    assert FORECAST.at(NINE).wind_mph == 20
    assert FORECAST.at(NINE + timedelta(minutes=30)).wind_mph == 25
    assert FORECAST.at(NINE + timedelta(minutes=90)).wind_mph == 20


def test_rain_and_snow_are_those_of_the_running_hour() -> None:
    # The service stamps an hour's rain with the end of that hour.
    weather = FORECAST.at(NINE + timedelta(minutes=5))
    assert (weather.rain_in, weather.snow_in, weather.gust_mph) == (0.2, 1.0, 45.0)
    weather = FORECAST.at(NINE + timedelta(minutes=65))
    assert (weather.rain_in, weather.snow_in, weather.gust_mph) == (0.4, 2.0, 50.0)


@pytest.mark.parametrize("hours", [-1, 2, 30])
def test_no_weather_outside_the_forecast(hours: int) -> None:
    with pytest.raises(ForecastRangeError):
        FORECAST.at(NINE + timedelta(hours=hours))


def test_showers_count_as_rain(services: FakeServices) -> None:
    services.weather = lambda lat, lon, time: {"rain": 0.1, "showers": 0.05}
    found = forecasts([PLACE], NOW, SOON)
    assert found.source == "Open-Meteo"
    assert found.forecasts[0].at(NOW).rain_in == 0.15


def test_each_place_gets_its_own_forecast(services: FakeServices) -> None:
    services.weather = lambda lat, lon, time: {"wind_speed_10m": lat}
    places = [(30.0 + i / 10, -100.0) for i in range(50)]
    found = forecasts(places, NOW, SOON)
    winds = [forecast.at(NOW).wind_mph for forecast in found.forecasts]
    assert winds == pytest.approx([lat for lat, _ in places])


def test_second_plan_uses_the_cache(services: FakeServices) -> None:
    for _ in range(2):
        forecasts([PLACE], NOW, SOON)
    assert len(services.calls) == 1


def test_a_missing_value_is_never_read_as_calm(services: FakeServices) -> None:
    services.weather = lambda lat, lon, time: {"wind_speed_10m": None}
    assert forecasts([PLACE], NOW, SOON).source == "MET Norway (backup)"


@pytest.mark.parametrize("status", [429, 500, 503])
def test_backup_source(services: FakeServices, status: int) -> None:
    services.down = {"open-meteo": status}
    found = forecasts([PLACE], NOW, SOON)
    weather = found.forecasts[0].at(NOW + timedelta(minutes=30))
    assert found.source == "MET Norway (backup)"
    assert weather.wind_mph == 22.4  # 10 m/s
    assert weather.snow_in == 1.0  # 2.54 mm of water
    assert weather.rain_in == 0
    assert weather.gust_mph is None


def test_trip_past_the_forecast(services: FakeServices) -> None:
    with pytest.raises(ForecastRangeError):
        forecasts([PLACE], NOW, last_forecast_hour(NOW) + timedelta(minutes=1))
    assert services.calls == []


def test_too_many_places(services: FakeServices) -> None:
    places = [(30.0 + i / 100, -100.0) for i in range(451)]
    with pytest.raises(TooManyPlacesError):
        forecasts(places, NOW, SOON)
    assert services.calls == []
