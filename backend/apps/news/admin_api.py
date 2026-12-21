"""Редактирование и публикация новостей."""
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from core.admin_api import ReorderMixin, StaffStealthMixin, parse_bulk, run_bulk

from .models import News, NewsImage


class AdminNewsSerializer(serializers.ModelSerializer):
    class Meta:
        model = News
        fields = (
            "id", "title", "slug", "content", "cover_image",
            "is_published", "order", "created_at",
        )
        read_only_fields = ("created_at",)


class AdminNewsImageSerializer(serializers.ModelSerializer):
    class Meta:
        model = NewsImage
        fields = ("id", "news", "image", "caption", "order")


class AdminNewsViewSet(StaffStealthMixin, ReorderMixin, viewsets.ModelViewSet):
    queryset = News.objects.all()
    serializer_class = AdminNewsSerializer

    @action(detail=False, methods=["post"])
    def bulk(self, request):
        """POST bulk/ {action, ids}: publish / hide / delete."""
        parsed = parse_bulk(request, {"publish", "hide", "delete"})
        if isinstance(parsed, Response):
            return parsed
        act, ids, _ = parsed

        def fn(n):
            if act == "delete":
                n.delete()
            elif n.is_published != (act == "publish"):
                n.is_published = act == "publish"
                n.save(update_fields=["is_published"])

        return run_bulk(News.objects.filter(pk__in=ids), ids, fn, label=lambda n: n.title)


class AdminNewsImageViewSet(StaffStealthMixin, ReorderMixin, viewsets.ModelViewSet):
    serializer_class = AdminNewsImageSerializer

    def get_queryset(self):
        qs = NewsImage.objects.all()
        news = self.request.query_params.get("news")
        if news:
            qs = qs.filter(news_id=news)
        return qs
