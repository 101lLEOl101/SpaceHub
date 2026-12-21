import uuid

from django.db import models
from django.conf import settings
from core.encryption import EncryptedTextField


def _generate_scan_token() -> str:
    return uuid.uuid4().hex


class Zone(models.Model):
    class PanelType(models.TextChoices):
        ACS = "acs", "AccessControl"
        CARD_DESK = "carddesk", "card-desk"
        MANUAL = "manual", "Manual"

    name = models.CharField("Название", max_length=255)
    site = models.CharField("Филиал", max_length=100)
    description = models.TextField("Описание", blank=True)
    panel_type = models.CharField(
        "Тип панели",
        max_length=20,
        choices=PanelType.choices,
        default=PanelType.MANUAL,
    )
    external_code = EncryptedTextField(
        "Код группы СКУД",
        blank=True,
    )
    is_active = models.BooleanField("Активен", default=True)

    class Meta:
        verbose_name = "Группа доступа"
        verbose_name_plural = "Группы доступа"
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class Plan(models.Model):
    name = models.CharField("Название", max_length=64, unique=True)
    hours = models.PositiveIntegerField("Часов на срок абонемента (0 — без ограничения)", default=0)
    description = models.TextField("Описание", blank=True)
    zones = models.ManyToManyField(
        Zone,
        related_name="plans",
        verbose_name="Зоны / группы доступа",
        blank=True,
    )
    is_active = models.BooleanField("Активен", default=True)
    order = models.PositiveIntegerField("Порядок", default=0)

    class Meta:
        verbose_name = "Тариф"
        verbose_name_plural = "Тарифы"
        ordering = ["order", "name"]

    def __str__(self) -> str:
        return self.name


class Subscription(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        related_name="subscriptions",
        verbose_name="Резидент",
        null=True,
        blank=True,
    )
    invite = models.ForeignKey(
        "invites.Invite",
        on_delete=models.SET_NULL,
        related_name="subscriptions",
        verbose_name="Приглашение",
        null=True,
        blank=True,
    )
    name = models.CharField(
        "Название",
        max_length=128,
    )
    plan = models.ForeignKey(
        Plan,
        on_delete=models.SET_NULL,
        related_name="subscriptions",
        verbose_name="Тариф",
        null=True,
        blank=True,
    )
    expires_at = models.DateTimeField(
        "Действует до",
        null=True,
        blank=True,
    )
    is_active = models.BooleanField("Активна", default=True)


    expiry_notified_days = models.PositiveSmallIntegerField(
        "Уведомление об истечении отправлено (порог, дней)",
        null=True,
        blank=True,
    )
    created_at = models.DateTimeField("Создана", auto_now_add=True)

    class Meta:
        verbose_name = "Абонемент"
        verbose_name_plural = "Абонементы"
        ordering = ["-created_at"]

    def __str__(self) -> str:
        owner = self.user.username if self.user else "без владельца"
        return f"{self.name} ({owner})"


class MobilePass(models.Model):
    class Source(models.TextChoices):
        AUTO = "auto", "Auto (панель)"
        MANUAL = "manual", "Manual"


    invite = models.ForeignKey(
        "invites.Invite",
        on_delete=models.SET_NULL,
        related_name="mobile_passes",
        verbose_name="Приглашение",
        null=True,
        blank=True,
    )
    subscription = models.ForeignKey(
        "passes.Subscription",
        on_delete=models.SET_NULL,
        related_name="mobile_passes",
        verbose_name="Абонемент",
        null=True,
        blank=True,
    )
    admin_name = models.CharField(
        "Имя для админа / username панели",
        max_length=64,
        unique=True,
    )
    user_name = models.CharField(
        "Название для резидента",
        max_length=128,
        blank=True,
    )
    description = models.TextField(
        "Описание для клиента",
        blank=True,
    )
    zones = models.ManyToManyField(
        Zone,
        related_name="mobile_passes",
        verbose_name="Зоны",
        blank=True,
    )
    credential_ref = EncryptedTextField(
        "Код в СКУД",
        blank=True,
    )
    scan_token = models.CharField(
        "Идентификатор для сканирования",
        max_length=32,
        unique=True,
        default=_generate_scan_token,
        editable=False,
    )
    source = models.CharField(
        "Источник",
        max_length=20,
        choices=Source.choices,
        default=Source.AUTO,
    )
    last_synced_at = models.DateTimeField(
        "Последняя синхронизация", null=True, blank=True,
    )


    panel_base = models.JSONField(
        "Согласованное состояние с панелью", default=dict, blank=True,
    )
    linked_articles = models.ManyToManyField(
        "help.HelpArticle",
        blank=True,
        related_name="mobile_passes",
        verbose_name="Привязанные инструкции",
    )
    linked_videos = models.ManyToManyField(
        "help.HelpVideo",
        blank=True,
        related_name="mobile_passes",
        verbose_name="Привязанные видео",
    )
    is_active = models.BooleanField("Активен", default=True)
    created_at = models.DateTimeField("Создан", auto_now_add=True)

    class Meta:
        verbose_name = "QR абонемент"
        verbose_name_plural = "QR абонемента"
        ordering = ["-created_at"]

    def __str__(self) -> str:
        sub_owner = self.subscription.user if self.subscription else None
        owner = sub_owner.username if sub_owner else "ничейный"
        return f"{self.admin_name} ({owner})"


class CardPass(models.Model):
    class Source(models.TextChoices):
        AUTO = "auto", "Auto (card-desk)"
        MANUAL = "manual", "Manual"


    invite = models.ForeignKey(
        "invites.Invite",
        on_delete=models.SET_NULL,
        related_name="card_passes",
        verbose_name="Приглашение",
        null=True,
        blank=True,
    )
    subscription = models.ForeignKey(
        "passes.Subscription",
        on_delete=models.SET_NULL,
        related_name="card_passes",
        verbose_name="Абонемент",
        null=True,
        blank=True,
    )
    admin_name = models.CharField(
        "Имя для админа",
        max_length=64,
    )
    user_name = models.CharField(
        "Название для резидента",
        max_length=128,
        blank=True,
    )
    description = models.TextField("Описание для клиента", blank=True)
    zone = models.ForeignKey(
        Zone,
        on_delete=models.SET_NULL,
        related_name="card_passes",
        verbose_name="Зона",
        null=True, blank=True,
    )
    card_number = EncryptedTextField(
        "Номер RFID-карты",
        blank=True,
    )
    card_id = models.CharField(
        "card-desk client ID",
        max_length=64,
        null=True, blank=True, unique=True,
    )
    source = models.CharField(
        "Источник",
        max_length=20,
        choices=Source.choices,
        default=Source.MANUAL,
    )
    last_synced_at = models.DateTimeField(
        "Последняя синхронизация", null=True, blank=True,
    )
    linked_articles = models.ManyToManyField(
        "help.HelpArticle",
        blank=True,
        related_name="card_passes",
        verbose_name="Привязанные инструкции",
    )
    linked_videos = models.ManyToManyField(
        "help.HelpVideo",
        blank=True,
        related_name="card_passes",
        verbose_name="Привязанные видео",
    )
    is_active = models.BooleanField("Активен", default=True)
    created_at = models.DateTimeField("Создан", auto_now_add=True)

    class Meta:
        verbose_name = "RFID пропуск"
        verbose_name_plural = "RFID пропуска"
        ordering = ["-created_at"]

    def __str__(self) -> str:
        sub_owner = self.subscription.user if self.subscription else None
        owner = sub_owner.username if sub_owner else "ничейный"
        return f"{self.admin_name} ({owner})"


class WebhookEvent(models.Model):
    class Source(models.TextChoices):
        ACS = "acs", "AccessControl"

    source = models.CharField(
        "Источник", max_length=20, choices=Source.choices, default=Source.ACS,
    )
    scope = models.CharField("Scope", max_length=64, blank=True)
    event = models.CharField("Событие", max_length=128, blank=True)
    event_timestamp = models.DateTimeField("Метка времени события", null=True, blank=True)
    dedup_key = models.CharField("Ключ дедупликации", max_length=64, unique=True)
    payload = models.JSONField("Payload", default=dict)
    processed = models.BooleanField("Обработано хендлером", default=False)
    received_at = models.DateTimeField("Получено", auto_now_add=True)

    class Meta:
        verbose_name = "Вебхук-событие"
        verbose_name_plural = "Вебхук-события"
        ordering = ["-received_at"]
        indexes = [models.Index(fields=["source", "event"])]

    def __str__(self) -> str:
        return f"{self.source}:{self.event} @ {self.received_at:%Y-%m-%d %H:%M:%S}"


class ControllerAccount(models.Model):
    """Отдельная копия состояния пропуска в эмуляторе СКУД."""
    ref = models.UUIDField(default=uuid.uuid4, unique=True)
    name = models.CharField(max_length=64)
    kind = models.CharField(max_length=10, choices=[("mobile", "QR"), ("rfid", "RFID")])
    groups = models.JSONField(default=list)
    enabled = models.BooleanField(default=True)
    minutes = models.PositiveIntegerField(default=0)
    lifetime = models.PositiveIntegerField(default=0)
    entered_at = models.DateTimeField(null=True)
    last_site = models.CharField(max_length=100, blank=True)
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["name"], condition=models.Q(kind="mobile"),
                                    name="one_mobile_identity"),
        ]

    @property
    def elapsed(self):
        from django.utils import timezone
        return max(0, int((timezone.now() - self.entered_at).total_seconds() // 60)) if self.entered_at else 0
