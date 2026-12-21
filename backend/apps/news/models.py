from django.db import models


class News(models.Model):
    title = models.CharField("Заголовок", max_length=255)
    slug = models.SlugField("URL-slug", unique=True)
    content = models.TextField(
        "Контент (Markdown)",
        help_text="Поддерживается Markdown. Изображения вставляются через связанные фото ниже.",
    )
    cover_image = models.ImageField(
        "Обложка", upload_to="news/covers/", blank=True, null=True,
        help_text="Картинка для списка новостей и шапки статьи. Опционально.",
    )
    is_published = models.BooleanField(
        "Опубликовано", default=True,
        help_text="Снимите галочку, чтобы скрыть новость от резидентов.",
    )
    order = models.PositiveIntegerField(
        "Порядок", default=0,
        help_text="Меньшее значение — выше в списке. При равенстве сортируется по дате.",
    )
    created_at = models.DateTimeField("Создано", auto_now_add=True)

    class Meta:
        verbose_name = "Новость"
        verbose_name_plural = "Новости"
        ordering = ["order", "-created_at"]

    def __str__(self):
        return self.title


class NewsImage(models.Model):
    news = models.ForeignKey(
        News,
        on_delete=models.CASCADE,
        related_name="images",
        verbose_name="Новость",
    )
    image = models.ImageField("Изображение", upload_to="news/images/")
    caption = models.CharField("Подпись", max_length=255, blank=True)
    order = models.PositiveIntegerField("Порядок", default=0)

    class Meta:
        verbose_name = "Изображение к новости"
        verbose_name_plural = "Изображения к новостям"
        ordering = ["order"]

    def __str__(self):
        return f"Фото к «{self.news.title}» #{self.order}"
