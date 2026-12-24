"""Plans the example trips once and saves the complete answers for the frontend."""

import json
import time
from dataclasses import asdict
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from django.core.management.base import BaseCommand, CommandParser

from planner.places import search
from planner.plan import Trip, heatmap_answer, plan_answer

FOLDER = Path(__file__).resolve().parents[4] / "frontend" / "public" / "examples"

# Name of the file, start, destination, days after the given date, load in pounds, miles between
# checkpoints.
EXAMPLES = [
    ("seattle-salt-lake-city", "Seattle", "Salt Lake City", 0, 42_000, 25),
    ("denver-billings", "Denver", "Billings", 1, 42_000, 10),
    ("cheyenne-salt-lake-city", "Cheyenne", "Salt Lake City", 1, 42_000, 25),
]


class Command(BaseCommand):
    help = __doc__

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("day", help="Departure day of the first example, like 2026-12-26.")

    def handle(self, *args: Any, day: str, **options: Any) -> None:
        for index, (name, start, end, days_later, load_lb, every_mi) in enumerate(EXAMPLES):
            if index:
                time.sleep(60)  # The weather service counts places per minute.
            origin, destination = search(start)[0], search(end)[0]
            departure = datetime.fromisoformat(f"{day}T06:00") + timedelta(days=days_later)
            trip = Trip(
                origin=(origin.lat, origin.lon),
                destination=(destination.lat, destination.lon),
                departure=departure.replace(tzinfo=ZoneInfo(origin.timezone)),
                load_lb=load_lb,
                every_mi=every_mi,
                with_rests=False,
            )
            answer = {
                "trip": {
                    "origin": asdict(origin),
                    "destination": asdict(destination),
                    "depart": departure.isoformat(timespec="minutes"),
                    "loadLb": load_lb,
                    "everyMi": every_mi,
                    "withRests": False,
                },
                "plan": plan_answer(trip),
                "heatmap": heatmap_answer(trip.origin, trip.destination, trip.departure, load_lb),
            }
            FOLDER.mkdir(exist_ok=True)
            path = FOLDER / f"{name}.json"
            path.write_text(json.dumps(answer, separators=(",", ":")) + "\n")
            self.stdout.write(f"{path.name}: {path.stat().st_size // 1024} KB")
