from rest_framework import serializers

from .models import News, NewsImage


class NewsImageSerializer(serializers.ModelSerializer):
    class Meta:
        model = NewsImage
        fields = ("id", "image", "caption", "order")


class NewsListSerializer(serializers.ModelSerializer):
    cover_image = serializers.ImageField(read_only=True)

    class Meta:
        model = News
        fields = ("id", "title", "slug", "cover_image", "created_at")


class NewsDetailSerializer(serializers.ModelSerializer):
    images = NewsImageSerializer(many=True, read_only=True)
    cover_image = serializers.ImageField(read_only=True)

    class Meta:
        model = News
        fields = ("id", "title", "slug", "content", "cover_image", "images", "created_at")
