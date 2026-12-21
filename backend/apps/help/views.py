from django.db.models import Prefetch
from rest_framework.generics import ListAPIView, RetrieveAPIView
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from .models import (
    HelpVideo,
    HelpArticle,
    InstallConfig,
    InstallIcon,
    InstallProtocol,
    InstallPlatform,
    InstallApp,
    InstallBlock,
    InstallButton,
)
from .serializers import (
    HelpVideoSerializer,
    HelpArticleListSerializer,
    HelpArticleDetailSerializer,
)


def _build_platforms(protocol):
    buttons_qs = InstallButton.objects.select_related("icon").order_by("order")
    blocks_qs = (
        InstallBlock.objects.select_related("icon").order_by("order")
        .prefetch_related(Prefetch("buttons", queryset=buttons_qs))
    )
    apps_qs = (
        InstallApp.objects.filter(is_active=True).select_related("icon").order_by("order")
        .prefetch_related(Prefetch("blocks", queryset=blocks_qs))
    )
    platforms_qs = (
        InstallPlatform.objects.filter(protocol=protocol, is_active=True)
        .select_related("icon").order_by("order")
        .prefetch_related(Prefetch("apps", queryset=apps_qs))
    )

    def icon_key(obj):
        return obj.icon.name if obj.icon_id else ""

    platforms = {}
    for p in platforms_qs:
        platforms[p.key] = {
            "displayName": {"ru": p.display_name_ru, "en": p.display_name_en},
            "svgIconKey": icon_key(p),
            "apps": [
                {
                    "name": a.name,
                    "featured": a.featured,
                    "svgIconKey": icon_key(a),
                    "blocks": [
                        {
                            "title": {"ru": b.title_ru, "en": b.title_en},
                            "description": {"ru": b.description_ru, "en": b.description_en},
                            "svgIconKey": icon_key(b),
                            "svgIconColor": b.icon_color,
                            "buttons": [
                                {
                                    "text": {"ru": bt.text_ru, "en": bt.text_en},
                                    "link": bt.link,
                                    "type": bt.type,
                                    "svgIconKey": icon_key(bt),
                                }
                                for bt in b.buttons.all()
                            ],
                        }
                        for b in a.blocks.all()
                    ],
                }
                for a in p.apps.all()
            ],
        }
    return platforms


def build_install_config():
    settings_obj = InstallConfig.get_solo()
    icons = dict(InstallIcon.objects.values_list("name", "svg"))

    protocols = {}
    for proto in InstallProtocol.objects.filter(is_active=True).order_by("order"):
        protocols[proto.code] = {
            "name": proto.name,
            "order": proto.order,
            "platforms": _build_platforms(proto),
        }

    return {
        "version": "1",
        "locales": settings_obj.locales_list(),
        "brandingSettings": {
            "title": settings_obj.brand_title,
            "logoUrl": settings_obj.brand_logo_url,
            "supportUrl": settings_obj.brand_support_url,
        },
        "baseSettings": {
            "metaTitle": settings_obj.meta_title,
            "metaDescription": settings_obj.meta_description,
        },
        "svgLibrary": icons,
        "protocols": protocols,
    }


class HelpVideoListView(ListAPIView):
    serializer_class = HelpVideoSerializer
    permission_classes = [AllowAny]
    queryset = HelpVideo.objects.all()

    def get_queryset(self):
        qs = super().get_queryset()
        platform = self.request.query_params.get("platform")
        if platform:
            qs = qs.filter(platforms__contains=[platform])
        return qs


class HelpArticleListView(ListAPIView):
    serializer_class = HelpArticleListSerializer
    permission_classes = [AllowAny]
    queryset = HelpArticle.objects.all()

    def get_queryset(self):
        qs = super().get_queryset()
        platform = self.request.query_params.get("platform")
        if platform:
            qs = qs.filter(platforms__contains=[platform])
        return qs


class HelpArticleDetailView(RetrieveAPIView):
    serializer_class = HelpArticleDetailSerializer
    permission_classes = [AllowAny]
    queryset = HelpArticle.objects.all()
    lookup_field = "slug"


class InstallConfigView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        return Response(build_install_config())
