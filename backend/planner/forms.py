"""Checks the query parameters. Error texts are written for the person using the page."""

from datetime import UTC, datetime, timedelta
from typing import Any

from django import forms

from planner.geo import Point, distance_mi
from planner.places import zone_at
from planner.plan import Trip


class PointField(forms.Field):
    """A place as "lat,lon"."""

    def to_python(self, value: Any) -> Point | None:
        if value in self.empty_values:
            return None
        try:
            lat, lon = (float(part) for part in value.split(","))
        except ValueError as error:
            raise forms.ValidationError("Pick a place from the list.") from error
        if not (-85 <= lat <= 85 and -180 <= lon <= 180):
            raise forms.ValidationError("Pick a place from the list.")
        return lat, lon


class RoutesForm(forms.Form):
    origin = PointField(error_messages={"required": "Choose where the trip starts."})
    destination = PointField(error_messages={"required": "Choose where the trip ends."})

    def clean(self) -> dict[str, Any]:
        data = super().clean() or {}
        origin, destination = data.get("origin"), data.get("destination")
        if origin and destination and distance_mi(origin, destination) < 1:
            self.add_error("destination", "Start and destination are the same place.")
        return data


class HeatmapForm(RoutesForm):
    """`depart` is the wall clock time at the origin."""

    depart = forms.DateTimeField(
        input_formats=["%Y-%m-%dT%H:%M"],
        error_messages={
            "required": "Choose a departure time.",
            "invalid": "Choose a departure time.",
        },
    )

    load = forms.FloatField(
        min_value=0,
        max_value=100_000,
        error_messages={
            "required": "Enter the load weight.",
            "invalid": "Enter the load weight as a number.",
            "min_value": "The load weight cannot be negative.",
            "max_value": "Enter a load of at most 100,000 lb.",
        },
    )

    def clean(self) -> dict[str, Any]:
        data = super().clean()
        if (origin := data.get("origin")) and (depart := data.get("depart")):
            departure: datetime = depart.replace(tzinfo=zone_at(origin))
            data["depart"] = departure
            if departure < datetime.now(UTC) - timedelta(hours=1):
                self.add_error("depart", "The departure time has passed.")
        return data


class PlanForm(HeatmapForm):
    every = forms.TypedChoiceField(choices=[(10, "10"), (25, "25"), (50, "50")], coerce=int)
    rests = forms.BooleanField(required=False)

    def trip(self) -> Trip:
        data = self.cleaned_data
        return Trip(
            origin=data["origin"],
            destination=data["destination"],
            departure=data["depart"],
            load_lb=data["load"],
            every_mi=data["every"],
            with_rests=data["rests"],
        )
