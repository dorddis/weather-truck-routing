"""The brief's risk table and load rules.

Reading of the table, where it leaves room:
- A level starts at its lower number and lasts until the next one starts. So 34.6 mph is Moderate
  (High starts at 35) and 0.25 in/hr is High. Nothing falls between two levels.
- Rain and snow become No Travel only above 1.00 and 3.0, because the table says ">" there.
  Wind becomes No Travel at 55 exactly, because the table says "at least".
- A checkpoint gets the worst of its wind, rain and snow levels.
- Wind is the sustained wind. Gusts are shown but not scored.
"""

from dataclasses import dataclass
from enum import IntEnum


class Level(IntEnum):
    LOW = 1
    MODERATE = 2
    HIGH = 3
    SEVERE = 4
    NO_TRAVEL = 5


@dataclass(frozen=True)
class Scale:
    """Where Moderate, High, Severe and No Travel start."""

    moderate: float
    high: float
    severe: float
    no_travel: float
    no_travel_is_above: bool = False  # True: No Travel needs more than the number, not equal.

    def level(self, value: float) -> Level:
        if value > self.no_travel or (value == self.no_travel and not self.no_travel_is_above):
            return Level.NO_TRAVEL
        if value >= self.severe:
            return Level.SEVERE
        if value >= self.high:
            return Level.HIGH
        if value >= self.moderate:
            return Level.MODERATE
        return Level.LOW


WIND_MPH = Scale(25, 35, 45, 55)
RAIN_IN_PER_HR = Scale(0.10, 0.25, 0.50, 1.00, no_travel_is_above=True)
SNOW_IN_PER_HR = Scale(0.5, 1.0, 2.0, 3.0, no_travel_is_above=True)

NO_TRAVEL_LOAD_LB = 30_000
SEVERE_LOAD_LB = 40_000


def wind_scale(load_lb: float) -> Scale:
    """The load rules, written as a stricter wind scale for heavy loads."""
    no_travel, severe = WIND_MPH.no_travel, WIND_MPH.severe
    if load_lb > NO_TRAVEL_LOAD_LB:
        no_travel = WIND_MPH.severe  # 45-54 mph and more than 30,000 lb: No Travel.
    if load_lb > SEVERE_LOAD_LB:
        severe = WIND_MPH.high  # 35-44 mph and more than 40,000 lb: Severe.
    return Scale(WIND_MPH.moderate, WIND_MPH.high, severe, no_travel)


@dataclass(frozen=True)
class Assessment:
    level: Level
    wind: Level
    rain: Level
    snow: Level


def assess(wind_mph: float, rain_in: float, snow_in: float, load_lb: float) -> Assessment:
    wind = wind_scale(load_lb).level(wind_mph)
    rain = RAIN_IN_PER_HR.level(rain_in)
    snow = SNOW_IN_PER_HR.level(snow_in)
    return Assessment(max(wind, rain, snow), wind, rain, snow)
