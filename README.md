# Weather-Aware Truck Routing

A React and Django app that helps a truck driver pick the safest of three routes. You enter a start, a destination, a departure time and a load weight. The app reads the forecast for each place at the hour the truck gets there, scores the risk with the brief's rules, and says which route to take and why.

## What it does

- Finds up to three truck routes that are really different from each other.
- Checks the weather every 10, 25 or 50 miles, at the truck's arrival time at each checkpoint.
- Scores wind, rain and snow with the brief's table, and applies the load rules.
- Recommends a route. It names the rule that decided, why the fastest route lost, and what the safer one costs in time and miles.
- Says "Do not leave at this time" when every route has No Travel miles.
- Shows the routes, checkpoints, risk levels and arrival times on a map, with a weather heatmap from 0 to 48 hours after departure.
- Opens three saved examples with one click. They are real results, and the page shows the date they were made.

## Run it

You need no API key, account or database.

**With Docker**

```sh
docker build -t truck-routing .
docker run --rm -p 8000:8000 -e DJANGO_SECRET_KEY=any-long-random-text truck-routing
```

Open http://localhost:8000.

**On Render**

`render.yaml` describes the service, so [this link](https://render.com/deploy?repo=https://github.com/dorddis/weather-truck-routing) sets it up on the free plan. That plan sleeps after 15 minutes without visitors, and the next visit then takes about a minute.

**For development**

You need [uv](https://docs.astral.sh/uv/) and Node 22 or newer. Use two terminals, both starting in this folder.

```sh
cd backend
uv sync
DJANGO_DEBUG=1 uv run python manage.py runserver
```

```sh
cd frontend
npm ci
npm run dev
```

Open http://localhost:5173.

**Checks**

```sh
(cd backend && uv run pytest && uv run mypy && uv run ruff check .)
(cd frontend && npm run typecheck && npm run lint && npm test && npm run build)
```

**Settings**, all from the environment

| Name | Meaning | Default |
|---|---|---|
| `DJANGO_SECRET_KEY` | Django's secret key. The app does not start without it unless debug is on. | none |
| `DJANGO_ALLOWED_HOSTS` | Host names, separated by commas | `localhost,127.0.0.1` |
| `DJANGO_DEBUG` | `1` turns debug on. For your own machine only. | off |
| `PORT` | Port inside the container | `8000` |
| `APP_USER_AGENT` | How the app names itself to the free services | `weather-truck-routing/1.0` |

## How it works

```
 Browser: React, Material UI, MapLibre
   |  /api/places    names to coordinates and time zones
   |  /api/routes    asked for as soon as both places are chosen
   |  /api/plan      checkpoints, risk, recommendation
   |  /api/heatmap   49 hours of weather in one answer
   v
 Django: one process, cache in memory, no database
   |
   |-- routing.py   Valhalla truck profile  -> backup: OSRM, cars
   |-- trip.py      checkpoints and arrival times
   |-- weather.py   Open-Meteo              -> backup: MET Norway
   |-- risk.py      the brief's table and load rules
   |-- ranking.py   the brief's order of preference
   |-- corridor.py  grid of weather points along the routes
   `-- places.py    Photon                  -> backup: Open-Meteo search
```

- **Three routes.** Valhalla returns the fastest route and sometimes alternatives. If there are fewer than three, the app sends the truck through a large interstate city that lies between the two places. Every candidate must pass the same test: at most 50% longer in time than the fastest, at most 80% shared with a route already chosen, and no doubling back over 2 miles. If there is no third route like that, the page says so.
- **Heatmap.** The server sends all 49 hours at once. The browser draws them on a canvas and blends between hours, so moving the slider sends no request to the server.
- **Speed.** Routes are kept for 24 hours and forecasts for one hour. The routes are requested as soon as both places are chosen, while you fill in the rest of the form.
- **When a service fails.** The backup takes over and the page names the source it used. If both weather services fail, the routes still show, with no risk and no recommendation. A missing value is never treated as good weather.

## Decisions the brief left open

- **No Travel in the ranking.** The brief's order starts with Severe miles. Read literally, a route through 60 mph wind has no Severe miles and could win. So the app compares No Travel miles first, then follows the brief's order exactly.
- **Gaps in the table.** The table goes from "25-34" to "35-44" mph. A level lasts until the next one starts, so 34.6 mph is Moderate.
- **Shared edges.** 0.25 in/hr of rain is in two rows. It counts as the higher one, High. Exactly 1.00 in/hr of rain and exactly 3.0 in/hr of snow are Severe, because the table says "more than" for No Travel.
- **Load rules.** "More than 30,000 lb" does not include 30,000 lb. A load above 40,000 lb is also above 30,000 lb, so 45 to 54 mph wind is No Travel for it.
- **Several kinds of weather.** A checkpoint gets the worst of its wind, rain and snow levels.
- **Miles per level.** Each checkpoint stands for the road halfway to the checkpoints next to it. Average risk is weighted by miles, from 1 (Low) to 5 (No Travel).
- **Gusts.** The brief says wind, so the sustained wind is scored. Gusts are shown next to it and do not count.
- **Time.** The departure time is local time at the start. Every arrival is shown in the time zone of that checkpoint. Wind is read between the two nearest forecast hours, and rain and snow come from the hour that is running.
- **Rest.** A switch adds a 10-hour rest after every 11 hours of driving, as US rules require. It is off at first, because the brief does not ask for it.

## Limits

- The free routers and weather services are shared, for non-commercial use, and have no guarantee. The truck router accepts one request per second and sometimes takes several seconds. That is most of the waiting time.
- Open-Meteo allows 600 places a minute and 5,000 an hour for each server address. A new trip uses about 300. Past that, MET Norway takes over. It is a different forecast model, so its numbers can differ. It reaches about 9 days and has no gusts.
- One plan can have at most 450 checkpoints. Checks every 10 miles on a very long trip go over that, and the page asks for 25 or 50 miles.
- Forecasts reach 16 days ahead. A trip that ends later is refused.
- The truck is always 13 ft 6 in high, 8 ft 6 in wide, 72 ft long and 80,000 lb. The load weight you enter changes the risk, not the roads.
- Trips over about 930 miles in a straight line are too long for the truck router. They use a car profile, and the page says so.
- Driving time does not change with the weather or live traffic. Road closures are not included, also not mountain passes that close in winter.
- The cache and the request limits live in one process, so run one instance.

## Tests

The backend tests cover every threshold in the table from both sides, the three load rules, each step of the ranking with ties, arrival times across time zones, rest stops, the route checks, and each service failing. The frontend tests cover the form, the recommendation text, error states, the heatmap values and the promise that the slider sends no request. No test needs the network.

## Use of AI

Built with Claude Code; decisions and checks are described above.

## Data

Roads and places: OpenStreetMap contributors (ODbL), through the public Valhalla and OSRM servers and Photon by komoot. Weather: Open-Meteo (CC BY 4.0) and MET Norway (CC BY 4.0). Map tiles: OpenFreeMap and OpenMapTiles.
