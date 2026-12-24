"""The JSON API. All endpoints are GET, so browsers can keep the answers for a while."""

import logging
from collections.abc import Callable
from dataclasses import asdict
from functools import wraps
from typing import Any

from django.forms import Form
from django.http import HttpRequest, JsonResponse
from django.views.decorators.http import require_GET

from planner.forms import HeatmapForm, PlanForm, RoutesForm
from planner.http import ServiceError
from planner.places import search
from planner.plan import heatmap_answer, plan_answer, routes_answer
from planner.routing import NoRouteError
from planner.weather import ForecastRangeError, TooManyPlacesError

logger = logging.getLogger(__name__)

DAY_S = 24 * 3600
WEATHER_FRESH_S = 15 * 60


class InvalidInput(Exception):
    def __init__(self, form: Form) -> None:
        super().__init__("invalid input")
        self.fields = {name: str(errors[0]) for name, errors in form.errors.items()}


def _error(status: int, code: str, message: str, **extra: Any) -> JsonResponse:
    response = JsonResponse({"error": {"code": code, "message": message, **extra}}, status=status)
    response["Cache-Control"] = "no-store"
    return response


def api(fresh_s: int) -> Callable[..., Callable[[HttpRequest], JsonResponse]]:
    """Turns a function that returns a dict into a view, with errors as JSON."""

    def decorate(
        answer: Callable[[HttpRequest], dict[str, Any]],
    ) -> Callable[[HttpRequest], JsonResponse]:
        @require_GET
        @wraps(answer)
        def view(request: HttpRequest) -> JsonResponse:
            try:
                response = JsonResponse(answer(request))
            except InvalidInput as error:
                message = " ".join(error.fields.values())
                return _error(400, "invalid_input", message, fields=error.fields)
            except NoRouteError:
                return _error(404, "no_route", "No road connects these two places.")
            except ForecastRangeError as error:
                return _error(
                    400,
                    "past_forecast",
                    "Weather forecasts reach 16 days ahead, and this trip runs past that. "
                    "Choose an earlier departure.",
                    last_hour=error.last_hour.isoformat(),
                )
            except TooManyPlacesError as error:
                return _error(
                    400,
                    "too_many_checkpoints",
                    f"This trip needs {error.count} weather lookups at this distance between "
                    "checkpoints, more than the free weather service allows. "
                    "Choose a larger distance.",
                )
            except ServiceError as error:
                logger.warning("service failed: %s", error)
                return _error(
                    502,
                    "service_down",
                    f"{error.service} {error.detail}. Please try again in a minute.",
                )
            response["Cache-Control"] = f"public, max-age={fresh_s}"
            return response

        return view

    return decorate


def _checked[F: Form](form: F) -> F:
    if not form.is_valid():
        raise InvalidInput(form)
    return form


@api(fresh_s=DAY_S)
def places(request: HttpRequest) -> dict[str, Any]:
    query = request.GET.get("q", "").strip()[:100]
    return {"places": [asdict(place) for place in search(query)] if len(query) > 1 else []}


@api(fresh_s=WEATHER_FRESH_S)
def routes(request: HttpRequest) -> dict[str, Any]:
    data = _checked(RoutesForm(request.GET)).cleaned_data
    return routes_answer(data["origin"], data["destination"])


@api(fresh_s=WEATHER_FRESH_S)
def plan(request: HttpRequest) -> dict[str, Any]:
    return plan_answer(_checked(PlanForm(request.GET)).trip())


@api(fresh_s=WEATHER_FRESH_S)
def heatmap(request: HttpRequest) -> dict[str, Any]:
    data = _checked(HeatmapForm(request.GET)).cleaned_data
    return heatmap_answer(data["origin"], data["destination"], data["depart"], data["load"])


@api(fresh_s=0)
def health(request: HttpRequest) -> dict[str, Any]:
    return {"status": "ok"}
