from rest_framework import serializers
from .models import HelpVideo, HelpVideoSnippet, HelpArticle, HelpArticleImage


class HelpVideoSnippetSerializer(serializers.ModelSerializer):
    class Meta:
        model = HelpVideoSnippet
        fields = ("id", "label", "text", "url", "order")


class HelpVideoSerializer(serializers.ModelSerializer):
    snippets = HelpVideoSnippetSerializer(many=True, read_only=True)

    class Meta:
        model = HelpVideo
        fields = ("id", "title", "description", "video_url", "video_file", "platforms", "snippets")


class HelpArticleImageSerializer(serializers.ModelSerializer):
    class Meta:
        model = HelpArticleImage
        fields = ("id", "image", "caption", "order")


class HelpArticleListSerializer(serializers.ModelSerializer):
    preview_image = serializers.SerializerMethodField()

    class Meta:
        model = HelpArticle
        fields = ("id", "title", "slug", "platforms", "preview_image")

    def get_preview_image(self, obj):
        first = obj.images.first()
        if first:
            return HelpArticleImageSerializer(first, context=self.context).data
        return None


class HelpArticleDetailSerializer(serializers.ModelSerializer):
    images = HelpArticleImageSerializer(many=True, read_only=True)

    class Meta:
        model = HelpArticle
        fields = ("id", "title", "slug", "content", "platforms", "images", "created_at")
