from django.urls import path
from rest_framework.routers import SimpleRouter

from . import admin_api
from .views import NewsDetailView, NewsListView

router = SimpleRouter()
router.register("manage/news", admin_api.AdminNewsViewSet, basename="manage-news")
router.register(
    "manage/news-images", admin_api.AdminNewsImageViewSet, basename="manage-news-image",
)


urlpatterns = router.urls + [
    path("", NewsListView.as_view(), name="news-list"),
    path("<slug:slug>/", NewsDetailView.as_view(), name="news-detail"),
]
