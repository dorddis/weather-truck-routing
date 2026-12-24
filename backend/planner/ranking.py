"""Which route to recommend.

The brief's order: fewest Severe miles, fewest High miles, lowest average risk, shortest time.
It does not mention No Travel miles. Read literally, a route through 60 mph wind has no Severe
miles and could win, so fewest No Travel miles comes first here.
"""

from collections.abc import Sequence
from dataclasses import dataclass

from planner.risk import Level


@dataclass(frozen=True)
class RouteScore:
    miles_by_level: dict[Level, float]
    average_risk: float
    duration_min: int

    @property
    def can_travel(self) -> bool:
        return self.miles_by_level[Level.NO_TRAVEL] == 0


CRITERIA = (
    "Fewest No Travel miles",
    "Fewest Severe miles",
    "Fewest High miles",
    "Lowest average risk",
    "Shortest travel time",
)


def score(stretches: Sequence[tuple[Level, float]], duration_s: float) -> RouteScore:
    """`stretches` holds the level and length in miles of every checkpoint's part of the route.

    Values are rounded to what the page shows, so a tie on the page is a tie in the ranking.
    """
    totals = {level: 0.0 for level in Level}
    for level, miles in stretches:
        totals[level] += miles
    average = sum(level * miles for level, miles in totals.items()) / sum(totals.values())
    return RouteScore(
        miles_by_level={level: round(miles, 1) for level, miles in totals.items()},
        average_risk=round(average, 2),
        duration_min=round(duration_s / 60),
    )


def ranking_key(result: RouteScore) -> tuple[float, ...]:
    """Smaller is better. The positions match CRITERIA."""
    miles = result.miles_by_level
    return (
        miles[Level.NO_TRAVEL],
        miles[Level.SEVERE],
        miles[Level.HIGH],
        result.average_risk,
        result.duration_min,
    )


@dataclass(frozen=True)
class Ranking:
    order: list[int]  # Route indexes, best first.
    decided_by: int | None  # Index in CRITERIA that separated the best from the second best.


def rank(scores: Sequence[RouteScore]) -> Ranking:
    keys = [ranking_key(result) for result in scores]
    order = sorted(range(len(keys)), key=lambda i: keys[i])
    if len(order) == 1:
        return Ranking(order, None)
    best, second = keys[order[0]], keys[order[1]]
    differs = (i for i, (a, b) in enumerate(zip(best, second, strict=True)) if a != b)
    return Ranking(order, next(differs, None))
