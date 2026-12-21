from django.contrib import admin

from .models import HelpArticle, HelpArticleImage, HelpVideo, HelpVideoSnippet


class ImageInline(admin.TabularInline):
    model = HelpArticleImage
    extra = 1


class SnippetInline(admin.TabularInline):
    model = HelpVideoSnippet
    extra = 1


@admin.register(HelpArticle)
class ArticleAdmin(admin.ModelAdmin):
    prepopulated_fields = {"slug": ("title",)}
    inlines = [ImageInline]


@admin.register(HelpVideo)
class VideoAdmin(admin.ModelAdmin):
    inlines = [SnippetInline]
