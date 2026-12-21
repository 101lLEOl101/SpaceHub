from django.db import models


class Terminal(models.Model):
    address = models.CharField("Код стойки", max_length=100)
    lane = models.PositiveIntegerField("Номер прохода", default=1)
    placement = models.CharField("Место установки", max_length=120, blank=True)
    nodes = models.JSONField("Филиалы", default=list, blank=True)
    remarks = models.JSONField("Описание", default=list, blank=True)
    in_panel = models.BooleanField("Зарегистрирован в СКУД", default=True)
    unprobeable = models.CharField("Причина недоступности", max_length=200, blank=True)
    synced_at = models.DateTimeField(null=True, blank=True)
    name = models.CharField("Имя", max_length=64, blank=True)
    probe_from = models.CharField("Контроллер", max_length=64, blank=True)
    faulty = models.BooleanField("Неисправен", default=False)
    is_monitored = models.BooleanField("Мониторить", default=True)
    kind = models.CharField("Тип считывателя", max_length=32, blank=True)
    provider = models.CharField("Производитель", max_length=64, blank=True)
    note = models.TextField("Заметка", blank=True)
    is_hidden = models.BooleanField("Скрыт", default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["address", "lane"]
        constraints = [models.UniqueConstraint(fields=["address", "lane"], name="uniq_terminal_endpoint")]
        verbose_name = "Терминал"
        verbose_name_plural = "Терминалы"

    @property
    def methods(self):
        # Старые стойки без указанного типа были универсальными.
        return {
            "QR": ("mobile",), "RFID": ("rfid",),
            "": ("mobile", "rfid"), "QR+RFID": ("mobile", "rfid"),
            "QR/RFID": ("mobile", "rfid"),
        }.get(self.kind.upper().replace(" ", ""), ())

    @property
    def site(self):
        return self.nodes[0].get("name", "") if self.nodes else ""

    @property
    def key(self) -> str:
        return f"{self.address}:{self.lane}"

    @property
    def title(self) -> str:
        return self.name or (self.remarks[0] if self.remarks else self.key)

    def __str__(self):
        return self.title


class HealthCheck(models.Model):
    class Target(models.TextChoices):
        TERMINAL = "terminal", "Терминал"
        NODE = "node", "Филиал"
        FRONT = "front", "Фронт"
        ORIGIN = "origin", "Origin"
        OTHER = "other", "Другое"

    key = models.CharField(max_length=128, unique=True)
    target_type = models.CharField(max_length=16, choices=Target.choices)
    target_name = models.CharField(max_length=128)
    title = models.CharField("Что проверяем", max_length=200, blank=True)
    ok = models.BooleanField()
    error = models.TextField(blank=True)
    details = models.JSONField(default=dict, blank=True)
    checked_at = models.DateTimeField()
    since = models.DateTimeField()

    class Meta:
        ordering = ["target_type", "target_name", "key"]
        indexes = [models.Index(fields=["target_type", "target_name"])]

    def __str__(self):
        return f"{self.key}: {'ok' if self.ok else self.error[:40]}"
