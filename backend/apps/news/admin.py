from django.contrib import admin

from .models import News, NewsImage


class NewsImageInline(admin.TabularInline):
    model = NewsImage
    extra = 1


@admin.register(News)
class NewsAdmin(admin.ModelAdmin):
    list_display = ("title", "slug", "is_published", "order", "created_at")
    list_editable = ("is_published", "order")
    list_filter = ("is_published",)
    search_fields = ("title", "content")
    prepopulated_fields = {"slug": ("title",)}
    inlines = [NewsImageInline]
    fieldsets = (
        (None, {"fields": ("title", "slug", "cover_image", "content")}),
        ("Публикация", {"fields": ("is_published", "order")}),
    )
