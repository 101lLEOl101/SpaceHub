from django.db import models


class PlatformTag(models.TextChoices):
    ROOMS = "rooms", "Переговорные"
    QUIET = "quiet", "Тихая зона"
    GUESTS = "guests", "Гости"
    EXIT = "exit", "Выход"
    ARRIVAL = "arrival", "Вход"


class HelpVideo(models.Model):
    title = models.CharField("Заголовок", max_length=255)
    description = models.TextField(
        "Описание (Markdown)", blank=True,
        help_text="Поддерживается Markdown: ссылки [текст](url), **жирный**, *курсив*",
    )
    video_url = models.URLField(
        "Ссылка на видео (YouTube)", blank=True,
        help_text="YouTube ссылка. Оставьте пустым, если загружаете файл.",
    )
    video_file = models.FileField(
        "Видео-файл (MP4)", upload_to="help/videos/", blank=True,
        help_text="Загрузите MP4 файл. Приоритет над YouTube-ссылкой.",
    )
    platforms = models.JSONField(
        "Категории", default=list, blank=True,
        help_text='Список категорий, например: ["exit", "arrival"]',
    )
    order = models.PositiveIntegerField("Порядок", default=0)

    class Meta:
        verbose_name = "Видео-инструкция"
        verbose_name_plural = "Видео-инструкции"
        ordering = ["order"]

    def __str__(self):
        return self.title


class HelpVideoSnippet(models.Model):
    video = models.ForeignKey(
        HelpVideo,
        on_delete=models.CASCADE,
        related_name="snippets",
        verbose_name="Видео",
    )
    label = models.CharField(
        "Название", max_length=255,
        help_text='Например: "Ссылка на Google Play", "Команда для терминала"',
    )
    text = models.TextField(
        "Текст для копирования",
        help_text="Текст, который резидент сможет скопировать одной кнопкой",
    )
    url = models.URLField(
        "Ссылка (опционально)", blank=True,
        help_text="Если заполнено — текст станет кликабельной ссылкой",
    )
    order = models.PositiveIntegerField("Порядок", default=0)

    class Meta:
        verbose_name = "Поле для копирования"
        verbose_name_plural = "Поля для копирования"
        ordering = ["order"]

    def __str__(self):
        return f"{self.label} — {self.video.title}"


class HelpArticle(models.Model):
    title = models.CharField("Заголовок", max_length=255)
    slug = models.SlugField("URL-slug", unique=True)
    content = models.TextField(
        "Контент (Markdown)",
        help_text="Поддерживается Markdown. Изображения вставляются через связанные фото ниже.",
    )
    platforms = models.JSONField(
        "Категории", default=list, blank=True,
        help_text='Список категорий, например: ["exit", "rooms"]',
    )
    order = models.PositiveIntegerField("Порядок", default=0)
    created_at = models.DateTimeField("Создано", auto_now_add=True)

    class Meta:
        verbose_name = "Статья"
        verbose_name_plural = "Статьи"
        ordering = ["order"]

    def __str__(self):
        return self.title


class HelpArticleImage(models.Model):
    article = models.ForeignKey(
        HelpArticle,
        on_delete=models.CASCADE,
        related_name="images",
        verbose_name="Статья",
    )
    image = models.ImageField("Изображение", upload_to="help/articles/")
    caption = models.CharField("Подпись", max_length=255, blank=True)
    order = models.PositiveIntegerField("Порядок", default=0)

    class Meta:
        verbose_name = "Изображение к статье"
        verbose_name_plural = "Изображения к статьям"
        ordering = ["order"]

    def __str__(self):
        return f"Фото к «{self.article.title}» #{self.order}"


class InstallConfig(models.Model):
    brand_title = models.CharField("Название бренда", max_length=255, blank=True, default="")
    brand_logo_url = models.TextField(
        "Логотип (URL или data:)", blank=True, default="",
    )
    brand_support_url = models.CharField("Ссылка поддержки", max_length=500, blank=True, default="")
    meta_title = models.CharField("Заголовок вкладки (meta title)", max_length=255, blank=True, default="")
    meta_description = models.CharField("Описание (meta)", max_length=500, blank=True, default="")
    locales = models.CharField(
        "Локали (через запятую)", max_length=100, blank=True, default="ru,en",
        help_text="например: ru,en",
    )
    updated_at = models.DateTimeField("Обновлено", auto_now=True)

    class Meta:
        verbose_name = "Инструкции (настройки)"
        verbose_name_plural = "Инструкции (настройки)"

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)

    @classmethod
    def get_solo(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj

    def locales_list(self):
        return [s.strip() for s in (self.locales or "").split(",") if s.strip()] or ["ru", "en"]

    def __str__(self):
        return "Настройки инструкций"


class InstallIcon(models.Model):
    name = models.CharField("Ключ (имя)", max_length=64, unique=True)
    svg = models.TextField("SVG-разметка")

    class Meta:
        verbose_name = "Иконка доступа"
        verbose_name_plural = "Иконки доступа"
        ordering = ["name"]

    def __str__(self):
        return self.name


class InstallProtocol(models.Model):
    code = models.SlugField("Код", max_length=32, unique=True)
    name = models.CharField("Название", max_length=64)
    order = models.PositiveIntegerField("Порядок", default=0)
    is_active = models.BooleanField("Активен", default=True)

    class Meta:
        verbose_name = "Способ входа доступа"
        verbose_name_plural = "Способы входа доступа"
        ordering = ["order"]

    def __str__(self):
        return self.name


class InstallPlatform(models.Model):
    class Key(models.TextChoices):
        ARRIVAL = "arrival", "Вход"
        EXIT = "exit", "Выход"
        ROOMS = "rooms", "Переговорные"
        QUIET = "quiet", "Тихая зона"
        GUESTS = "guests", "Гости"
        PARKING = "parking", "Парковка"
        SUPPORT = "support", "Помощь"

    protocol = models.ForeignKey(
        InstallProtocol, on_delete=models.CASCADE,
        related_name="platforms", verbose_name="Способ входа",
    )
    key = models.CharField("Категория", max_length=16, choices=Key.choices)
    display_name_ru = models.CharField("Название (RU)", max_length=64, blank=True, default="")
    display_name_en = models.CharField("Название (EN)", max_length=64, blank=True, default="")
    icon = models.ForeignKey(
        InstallIcon, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="+", verbose_name="Иконка",
    )
    order = models.PositiveIntegerField("Порядок", default=0)
    is_active = models.BooleanField("Активна", default=True)

    class Meta:
        verbose_name = "Категория"
        verbose_name_plural = "Категории"
        ordering = ["order"]
        unique_together = [("protocol", "key")]

    def __str__(self):
        return f"{self.get_key_display()} ({self.protocol.code})"


class InstallApp(models.Model):
    platform = models.ForeignKey(
        InstallPlatform, on_delete=models.CASCADE,
        related_name="apps", verbose_name="Категория",
    )
    name = models.CharField("Название (метка вкладки)", max_length=128)
    featured = models.BooleanField("Рекомендуемое", default=False)
    icon = models.ForeignKey(
        InstallIcon, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="+", verbose_name="Иконка",
    )
    order = models.PositiveIntegerField("Порядок", default=0)
    is_active = models.BooleanField("Активно", default=True)

    class Meta:
        verbose_name = "Инструкция"
        verbose_name_plural = "Инструкции"
        ordering = ["order"]

    def __str__(self):
        return f"{self.name} ({self.platform.key})"


class InstallBlock(models.Model):
    app = models.ForeignKey(
        InstallApp, on_delete=models.CASCADE,
        related_name="blocks", verbose_name="Инструкция",
    )
    title_ru = models.CharField("Заголовок (RU)", max_length=255, blank=True, default="")
    title_en = models.CharField("Заголовок (EN)", max_length=255, blank=True, default="")
    description_ru = models.TextField("Описание (RU)", blank=True, default="")
    description_en = models.TextField("Описание (EN)", blank=True, default="")
    icon = models.ForeignKey(
        InstallIcon, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="+", verbose_name="Иконка",
    )
    icon_color = models.CharField(
        "Цвет иконки", max_length=32, blank=True, default="",
        help_text="например: violet, cyan, teal или hex",
    )
    order = models.PositiveIntegerField("Порядок", default=0)

    class Meta:
        verbose_name = "Шаг доступа"
        verbose_name_plural = "Шаги доступа"
        ordering = ["order"]

    def __str__(self):
        return self.title_ru or self.title_en or f"Шаг #{self.order}"


class InstallButton(models.Model):
    class Type(models.TextChoices):
        EXTERNAL = "external", "Внешняя ссылка"
        PROFILE = "passes", "Мои пропуска"
        COPY_BUTTON = "copyButton", "Копировать текст"

    block = models.ForeignKey(
        InstallBlock, on_delete=models.CASCADE,
        related_name="buttons", verbose_name="Шаг",
    )
    text_ru = models.CharField("Текст (RU)", max_length=255, blank=True, default="")
    text_en = models.CharField("Текст (EN)", max_length=255, blank=True, default="")
    link = models.TextField(
        "Ссылка / значение", blank=True, default="",
        help_text="Адрес страницы или текст для копирования",
    )
    type = models.CharField(
        "Тип", max_length=20, choices=Type.choices, default=Type.EXTERNAL,
    )
    icon = models.ForeignKey(
        InstallIcon, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="+", verbose_name="Иконка",
    )
    order = models.PositiveIntegerField("Порядок", default=0)

    class Meta:
        verbose_name = "Кнопка доступа"
        verbose_name_plural = "Кнопки доступа"
        ordering = ["order"]

    def __str__(self):
        return self.text_ru or self.text_en or self.get_type_display()
