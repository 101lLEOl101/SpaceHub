import apps.passes.models
import core.encryption
import django.db.models.deletion
import uuid
from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
        ('help', '0001_initial'),
        ('invites', '0001_initial'),
    ]

    operations = [
        migrations.CreateModel(
            name='Plan',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(max_length=64, unique=True, verbose_name='Название')),
                ('hours', models.PositiveIntegerField(default=0, verbose_name='Часов на срок абонемента (0 — без ограничения)')),
                ('description', models.TextField(blank=True, verbose_name='Описание')),
                ('is_active', models.BooleanField(default=True, verbose_name='Активен')),
                ('order', models.PositiveIntegerField(default=0, verbose_name='Порядок')),
            ],
            options={
                'verbose_name': 'Тариф',
                'verbose_name_plural': 'Тарифы',
                'ordering': ['order', 'name'],
            },
        ),
        migrations.CreateModel(
            name='WebhookEvent',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('source', models.CharField(choices=[('acs', 'AccessControl')], default='acs', max_length=20, verbose_name='Источник')),
                ('scope', models.CharField(blank=True, max_length=64, verbose_name='Scope')),
                ('event', models.CharField(blank=True, max_length=128, verbose_name='Событие')),
                ('event_timestamp', models.DateTimeField(blank=True, null=True, verbose_name='Метка времени события')),
                ('dedup_key', models.CharField(max_length=64, unique=True, verbose_name='Ключ дедупликации')),
                ('payload', models.JSONField(default=dict, verbose_name='Payload')),
                ('processed', models.BooleanField(default=False, verbose_name='Обработано хендлером')),
                ('received_at', models.DateTimeField(auto_now_add=True, verbose_name='Получено')),
            ],
            options={
                'verbose_name': 'Вебхук-событие',
                'verbose_name_plural': 'Вебхук-события',
                'ordering': ['-received_at'],
            },
        ),
        migrations.CreateModel(
            name='Zone',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(max_length=255, verbose_name='Название')),
                ('site', models.CharField(max_length=100, verbose_name='Филиал')),
                ('description', models.TextField(blank=True, verbose_name='Описание')),
                ('panel_type', models.CharField(choices=[('acs', 'AccessControl'), ('carddesk', 'card-desk'), ('manual', 'Manual')], default='manual', max_length=20, verbose_name='Тип панели')),
                ('external_code', core.encryption.EncryptedTextField(blank=True, verbose_name='Код группы СКУД')),
                ('is_active', models.BooleanField(default=True, verbose_name='Активен')),
            ],
            options={
                'verbose_name': 'Группа доступа',
                'verbose_name_plural': 'Группы доступа',
                'ordering': ['name'],
            },
        ),
        migrations.CreateModel(
            name='CardPass',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('admin_name', models.CharField(max_length=64, verbose_name='Имя для админа')),
                ('user_name', models.CharField(blank=True, max_length=128, verbose_name='Название для резидента')),
                ('description', models.TextField(blank=True, verbose_name='Описание для клиента')),
                ('card_number', core.encryption.EncryptedTextField(blank=True, verbose_name='Номер RFID-карты')),
                ('card_id', models.CharField(blank=True, max_length=64, null=True, unique=True, verbose_name='card-desk client ID')),
                ('source', models.CharField(choices=[('auto', 'Auto (card-desk)'), ('manual', 'Manual')], default='manual', max_length=20, verbose_name='Источник')),
                ('last_synced_at', models.DateTimeField(blank=True, null=True, verbose_name='Последняя синхронизация')),
                ('is_active', models.BooleanField(default=True, verbose_name='Активен')),
                ('created_at', models.DateTimeField(auto_now_add=True, verbose_name='Создан')),
                ('invite', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='card_passes', to='invites.invite', verbose_name='Приглашение')),
                ('linked_articles', models.ManyToManyField(blank=True, related_name='card_passes', to='help.helparticle', verbose_name='Привязанные инструкции')),
                ('linked_videos', models.ManyToManyField(blank=True, related_name='card_passes', to='help.helpvideo', verbose_name='Привязанные видео')),
            ],
            options={
                'verbose_name': 'RFID пропуск',
                'verbose_name_plural': 'RFID пропуска',
                'ordering': ['-created_at'],
            },
        ),
        migrations.CreateModel(
            name='ControllerAccount',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('ref', models.UUIDField(default=uuid.uuid4, unique=True)),
                ('name', models.CharField(max_length=64)),
                ('kind', models.CharField(choices=[('mobile', 'QR'), ('rfid', 'RFID')], max_length=10)),
                ('groups', models.JSONField(default=list)),
                ('enabled', models.BooleanField(default=True)),
                ('minutes', models.PositiveIntegerField(default=0)),
                ('lifetime', models.PositiveIntegerField(default=0)),
                ('entered_at', models.DateTimeField(null=True)),
                ('last_site', models.CharField(blank=True, max_length=100)),
                ('created', models.DateTimeField(auto_now_add=True)),
            ],
            options={
                'constraints': [models.UniqueConstraint(condition=models.Q(('kind', 'mobile')), fields=('name',), name='one_mobile_identity')],
            },
        ),
        migrations.CreateModel(
            name='MobilePass',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('admin_name', models.CharField(max_length=64, unique=True, verbose_name='Имя для админа / username панели')),
                ('user_name', models.CharField(blank=True, max_length=128, verbose_name='Название для резидента')),
                ('description', models.TextField(blank=True, verbose_name='Описание для клиента')),
                ('credential_ref', core.encryption.EncryptedTextField(blank=True, verbose_name='Код в СКУД')),
                ('scan_token', models.CharField(default=apps.passes.models._generate_scan_token, editable=False, max_length=32, unique=True, verbose_name='Идентификатор для сканирования')),
                ('source', models.CharField(choices=[('auto', 'Auto (панель)'), ('manual', 'Manual')], default='auto', max_length=20, verbose_name='Источник')),
                ('last_synced_at', models.DateTimeField(blank=True, null=True, verbose_name='Последняя синхронизация')),
                ('panel_base', models.JSONField(blank=True, default=dict, verbose_name='Согласованное состояние с панелью')),
                ('is_active', models.BooleanField(default=True, verbose_name='Активен')),
                ('created_at', models.DateTimeField(auto_now_add=True, verbose_name='Создан')),
                ('invite', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='mobile_passes', to='invites.invite', verbose_name='Приглашение')),
                ('linked_articles', models.ManyToManyField(blank=True, related_name='mobile_passes', to='help.helparticle', verbose_name='Привязанные инструкции')),
                ('linked_videos', models.ManyToManyField(blank=True, related_name='mobile_passes', to='help.helpvideo', verbose_name='Привязанные видео')),
            ],
            options={
                'verbose_name': 'QR абонемент',
                'verbose_name_plural': 'QR абонемента',
                'ordering': ['-created_at'],
            },
        ),
        migrations.CreateModel(
            name='Subscription',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(max_length=128, verbose_name='Название')),
                ('expires_at', models.DateTimeField(blank=True, null=True, verbose_name='Действует до')),
                ('is_active', models.BooleanField(default=True, verbose_name='Активна')),
                ('expiry_notified_days', models.PositiveSmallIntegerField(blank=True, null=True, verbose_name='Уведомление об истечении отправлено (порог, дней)')),
                ('created_at', models.DateTimeField(auto_now_add=True, verbose_name='Создана')),
                ('invite', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='subscriptions', to='invites.invite', verbose_name='Приглашение')),
                ('plan', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='subscriptions', to='passes.plan', verbose_name='Тариф')),
            ],
            options={
                'verbose_name': 'Абонемент',
                'verbose_name_plural': 'Абонементы',
                'ordering': ['-created_at'],
            },
        ),
    ]
