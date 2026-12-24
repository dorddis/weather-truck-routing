import pytest

from planner.ranking import CRITERIA, RouteScore, rank, score
from planner.risk import Level


def result(
    no_travel: float, severe: float, high: float, average: float, minutes: int
) -> RouteScore:
    miles = {level: 0.0 for level in Level}
    miles |= {Level.NO_TRAVEL: no_travel, Level.SEVERE: severe, Level.HIGH: high}
    return RouteScore(miles, average, minutes)


@pytest.mark.parametrize(
    ("winner", "loser", "criterion"),
    [
        # Each winner is worse in everything that comes later.
        (result(0, 90, 90, 4.0, 900), result(1, 0, 0, 1.0, 300), "Fewest No Travel miles"),
        (result(0, 10, 90, 3.0, 900), result(0, 11, 0, 1.0, 300), "Fewest Severe miles"),
        (result(0, 10, 20, 3.0, 900), result(0, 10, 21, 1.0, 300), "Fewest High miles"),
        (result(0, 10, 20, 1.5, 900), result(0, 10, 20, 1.6, 300), "Lowest average risk"),
        (result(0, 10, 20, 1.5, 300), result(0, 10, 20, 1.5, 301), "Shortest travel time"),
    ],
)
def test_each_criterion_beats_the_later_ones(
    winner: RouteScore, loser: RouteScore, criterion: str
) -> None:
    for scores, order in (([winner, loser], [0, 1]), ([loser, winner], [1, 0])):
        ranking = rank(scores)
        assert ranking.order == order
        assert ranking.decided_by is not None
        assert CRITERIA[ranking.decided_by] == criterion


def test_a_full_tie_keeps_the_given_order() -> None:
    same = result(0, 0, 0, 1.0, 600)
    ranking = rank([same, same, same])
    assert ranking.order == [0, 1, 2]
    assert ranking.decided_by is None


def test_one_route() -> None:
    assert rank([result(0, 0, 0, 1.0, 600)]).order == [0]


def test_score_weighs_levels_by_miles() -> None:
    got = score([(Level.LOW, 75), (Level.NO_TRAVEL, 25)], duration_s=3630)
    assert got.average_risk == 2.0
    assert got.miles_by_level[Level.LOW] == 75
    assert got.miles_by_level[Level.NO_TRAVEL] == 25
    assert got.duration_min == 60
    assert not got.can_travel
