from django.urls import path

from planner import views

urlpatterns = [
    path("api/health", views.health),
    path("api/places", views.places),
    path("api/routes", views.routes),
    path("api/plan", views.plan),
    path("api/heatmap", views.heatmap),
]
