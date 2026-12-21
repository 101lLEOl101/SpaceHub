from rest_framework.generics import ListAPIView, RetrieveAPIView
from rest_framework.permissions import AllowAny

from .models import News
from .serializers import NewsDetailSerializer, NewsListSerializer


class NewsListView(ListAPIView):
    serializer_class = NewsListSerializer
    permission_classes = [AllowAny]
    queryset = News.objects.filter(is_published=True)


class NewsDetailView(RetrieveAPIView):
    serializer_class = NewsDetailSerializer
    permission_classes = [AllowAny]
    queryset = News.objects.filter(is_published=True)
    lookup_field = "slug"
