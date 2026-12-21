"""Данные для локальной демонстрации. Команда не заменяет существующие аккаунты."""
import os
import secrets
from datetime import timedelta

from django.conf import settings
from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.help.models import (
    HelpArticle, HelpArticleImage, InstallConfig, InstallProtocol, InstallPlatform, InstallApp, InstallBlock, InstallButton,
)
from apps.invites.models import Invite
from apps.monitoring.models import Terminal
from apps.monitoring.tasks import refresh_terminals
from apps.news.models import News
from apps.passes.models import ControllerAccount, Plan, Zone
from apps.passes.services import grant_full_subscription, sync_acs_users
from apps.users.models import User


def demo_photo(filename):
    path = settings.BASE_DIR / "demo_photos" / filename
    return ContentFile(path.read_bytes(), name=filename)


def attach_demo_photos():
    for slug, filename in [("rooms", "meeting.jpg"), ("community", "community.jpg")]:
        post = News.objects.filter(slug=slug).first()
        if post and not post.cover_image:
            post.cover_image = demo_photo(filename)
            post.save(update_fields=["cover_image"])

    for slug, filename, caption in [
        ("weekend", "arrival.jpg", "Главный холл коворкинга"),
        ("quiet", "quiet.jpg", "Рабочее место у окна в тихой зоне"),
    ]:
        article = HelpArticle.objects.filter(slug=slug).first()
        if article and not article.images.exists():
            HelpArticleImage.objects.create(article=article, image=demo_photo(filename), caption=caption)


def add_demo_passes():
    """Обновить старое демо без повторной выдачи и сброса использованных часов."""
    alex = User.objects.filter(username="alex").first()
    plan = Plan.objects.filter(name="Команда").first()
    if not alex or not plan:
        raise CommandError("Сначала создайте демоданные SpaceHub.")
    Terminal.objects.filter(address="T-01", kind="QR + RFID", name="Атриум · главный вход").update(kind="QR")
    Terminal.objects.get_or_create(address="T-04", lane=1, defaults={
        "name": "Атриум · боковой турникет", "nodes": [{"name": "Атриум"}],
        "placement": "Этаж 1", "kind": "RFID", "provider": "SpaceHub",
    })
    if not alex.subscriptions.filter(plan=plan).exists():
        team = grant_full_subscription(
            alex, plan, name="alex-team", expires_at=timezone.now() + timedelta(days=14),
        )
        for mobile in team.mobile_passes.all():
            minutes = 720 if mobile.user_name == "Атриум" else 330
            ControllerAccount.objects.filter(kind="mobile", name=mobile.admin_name).update(
                minutes=minutes, lifetime=minutes, last_site=mobile.user_name,
            )
        for card in team.card_passes.all():
            ControllerAccount.objects.filter(kind="rfid", ref=card.card_id).update(
                minutes=180, lifetime=180, last_site=card.zone.site,
            )
    refresh_terminals()


class Command(BaseCommand):
    help = "Заполнить пустую базу SpaceHub и создать администратора"

    def add_arguments(self, parser):
        group = parser.add_mutually_exclusive_group()
        group.add_argument(
            "--passes-only", action="store_true",
            help="Добавить второй абонемент alex и отдельный турникет для карт в существующее демо",
        )
        group.add_argument(
            "--photos-only", action="store_true",
            help="Добавить недостающие фото в существующие демонстрационные материалы",
        )

    @transaction.atomic
    def handle(self, *args, **options):
        if not settings.DEMO_MODE or not settings.DEBUG:
            raise CommandError("Для демо нужны DEBUG=1 и DEMO_MODE=1")
        if options["passes_only"]:
            add_demo_passes()
            return
        if options["photos_only"]:
            attach_demo_photos()
            return
        if User.objects.exists() or Plan.objects.exists() or Terminal.objects.exists():
            raise CommandError("Демо требует пустую базу. Существующие записи сохранены.")
        password = os.getenv("DEMO_PASSWORD") or secrets.token_urlsafe(16)
        User.objects.create_superuser(username="admin", password=password)
        now = timezone.now()
        zones = []
        for i, site in enumerate(["Атриум", "Панорама", "Маяк"], 1):
            zones.append(Zone.objects.create(
                name=f"{site} · рабочий зал", site=site, external_code=f"hall-{i}", panel_type="acs",
                description="Свободная рассадка и переговорные",
            ))
            Terminal.objects.create(
                address=f"T-0{i}", name=f"{site} · главный вход", nodes=[{"name": site}],
                placement="Этаж 1", kind="QR" if i == 1 else "QR + RFID", provider="SpaceHub", faulty=i == 3,
            )
        desk = Zone.objects.create(name="Атриум · карта", site="Атриум", panel_type="carddesk")
        plans = []
        for i, (name, hours, access) in enumerate([
            ("Гибкий", 40, zones[:1]), ("Команда", 120, [*zones[:2], desk]), ("Безлимит", 0, zones),
        ]):
            plan = Plan.objects.create(name=name, hours=hours, order=i, description=(
                f"{hours} часов работы" if hours else "Все филиалы без ограничения по времени"))
            plan.zones.set(access)
            plans.append(plan)
        for i, name in enumerate(["alex", "nina", "nikita", "irina", "maria", "max", "dasha",
                                  "olga", "viktor", "denis", "lena", "ivan", "yana", "boris"]):
            user = User.objects.create_user(username=name, password=password if i == 0 else None,
                                            date_joined=now - timedelta(days=i))
            sub = grant_full_subscription(user, plans[i % 3], expires_at=now + timedelta(days=30-i))
            row = ControllerAccount.objects.get(name=sub.mobile_passes.get(zones=zones[0]).admin_name, kind="mobile")
            row.minutes = row.lifetime = (i + 2) * 63
            row.last_site = "Атриум"
            if i in (1, 2, 5, 6):
                row.entered_at = now - timedelta(minutes=10*i)
            row.save()
        add_demo_passes()
        for i in range(3):
            invite = Invite.objects.create(recipient_label=f"guest-{i+1}")
            grant_full_subscription(None, plans[i], name=invite.recipient_label,
                                    expires_at=now+timedelta(days=14), invite=invite)
        sync_acs_users()
        ControllerAccount.objects.filter(name="ivan", kind="mobile").update(enabled=False)
        News.objects.create(
            title="В «Панораме» открылись две переговорные", slug="rooms",
            content=(
                "На втором этаже теперь можно провести встречу в комнате на четыре или шесть человек. "
                "В обеих есть экран для презентаций и розетки у каждого места.\n\n"
                "Чтобы занять комнату, назовите администратору время начала и количество участников."
            ),
        )
        community = News.objects.create(
            title="В «Маяке» пройдёт встреча резидентов", slug="community", order=1,
            content=(
                "В четверг в 18:30 собираемся за общим столом на первом этаже. "
                "Познакомимся с новыми резидентами и покажем, над чем работаем.\n\n"
                "Если хотите рассказать о своём проекте, запишитесь на стойке. На каждое выступление отведём пять минут."
            ),
        )
        News.objects.filter(pk=community.pk).update(created_at=now - timedelta(days=3))
        HelpArticle.objects.create(
            title="Как попасть в коворкинг в выходные", slug="weekend", platforms=["arrival"],
            content=(
                "Перед поездкой откройте [Мои пропуска](/) и проверьте, что абонемент действует "
                "и нужный филиал входит в ваш тариф.\n\n"
                "## На входе\n\n"
                "В субботу и воскресенье заходите через главный вход. Покажите мобильный пропуск "
                "на стойке и поднесите QR-код к считывателю. Если пользуетесь картой RFID, "
                "приложите её к терминалу.\n\n"
                "## На выходе\n\n"
                "Отметьте выход тем же пропуском, чтобы завершить визит и остановить учёт времени."
            ),
        )
        HelpArticle.objects.create(title="Правила тихой зоны", slug="quiet", platforms=["quiet"], order=1,
                                   content="В тихой зоне отключите звук. Для звонков используйте кабины у входа.")
        attach_demo_photos()
        settings_obj = InstallConfig.get_solo()
        settings_obj.brand_title = "SpaceHub"
        settings_obj.save()
        for code, name, text in [
            ("mobile", "Мобильный пропуск", "Откройте QR-код и поднесите экран к считывателю у входа."),
            ("rfid", "Карта RFID", "Получите карту у администратора. Приложите её при входе и выходе."),
        ]:
            protocol = InstallProtocol.objects.create(code=code, name=name)
            for step, label in [("arrival", "Вход"), ("exit", "Выход")]:
                target = InstallPlatform.objects.create(protocol=protocol, key=step, display_name_ru=label)
                app = InstallApp.objects.create(platform=target, name="Начало визита" if step == "arrival" else "Завершение визита", featured=True)
                leaving = "Используйте тот же пропуск, что и при входе. После выхода проверьте остаток часов в кабинете."
                block = InstallBlock.objects.create(
                    app=app, title_ru="Как пройти в офис" if step == "arrival" else "Как завершить визит",
                    description_ru=text if step == "arrival" else leaving,
                )
                InstallButton.objects.create(block=block, text_ru="Мои пропуска", type="passes")
        if not os.getenv("DEMO_PASSWORD"):
            self.stdout.write("Пароль для локальных аккаунтов admin и alex — " + password)
