import django.contrib.auth.models
import django.contrib.auth.validators
import django.utils.timezone
from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
        ('auth', '0012_alter_user_first_name_max_length'),
    ]

    operations = [
        migrations.CreateModel(
            name='User',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('password', models.CharField(max_length=128, verbose_name='password')),
                ('last_login', models.DateTimeField(blank=True, null=True, verbose_name='last login')),
                ('is_superuser', models.BooleanField(default=False, help_text='Designates that this user has all permissions without explicitly assigning them.', verbose_name='superuser status')),
                ('username', models.CharField(error_messages={'unique': 'A user with that username already exists.'}, help_text='Required. 150 characters or fewer. Letters, digits and @/./+/-/_ only.', max_length=150, unique=True, validators=[django.contrib.auth.validators.UnicodeUsernameValidator()], verbose_name='username')),
                ('first_name', models.CharField(blank=True, max_length=150, verbose_name='first name')),
                ('last_name', models.CharField(blank=True, max_length=150, verbose_name='last name')),
                ('is_staff', models.BooleanField(default=False, help_text='Designates whether the user can log into this admin site.', verbose_name='staff status')),
                ('is_active', models.BooleanField(default=True, help_text='Designates whether this user should be treated as active. Unselect this instead of deleting accounts.', verbose_name='active')),
                ('date_joined', models.DateTimeField(default=django.utils.timezone.now, verbose_name='date joined')),
                ('email', models.EmailField(blank=True, max_length=254, null=True, unique=True, verbose_name='email address')),
                ('telegram_id', models.BigIntegerField(blank=True, null=True, unique=True)),
                ('google_sub', models.CharField(blank=True, help_text='Идентификатор резидента в Google (поле `sub` из ID-токена).', max_length=64, null=True, unique=True, verbose_name='Google subject ID')),
                ('link_token', models.CharField(blank=True, help_text='Автоматически генерируется. Используется для привязки Telegram.', max_length=32, unique=True, verbose_name='Токен привязки')),
                ('password_reset_token', models.CharField(blank=True, help_text='Одноразовый токен, выдаётся ботом по запросу. Обнуляется после использования.', max_length=64, null=True, unique=True, verbose_name='Токен сброса пароля')),
                ('password_reset_expires_at', models.DateTimeField(blank=True, null=True, verbose_name='Срок действия токена сброса')),
                ('login_token', models.CharField(blank=True, help_text='Одноразовый токен, выдаётся ботом по нажатию «Открыть личный кабинет». TTL короткий (~60с). Обнуляется сразу после использования.', max_length=64, null=True, unique=True, verbose_name='Токен авто-логина из Telegram')),
                ('login_token_expires_at', models.DateTimeField(blank=True, null=True, verbose_name='Срок действия токена авто-логина')),
                ('platforms', models.JSONField(blank=True, default=list, help_text='Список категорий резидента, например: ["exit", "rooms"]', verbose_name='Категории')),
                ('admin_label', models.CharField(blank=True, help_text='Кто это для админа («Вася Пупкин»). Заполняется автоматически из Invite.recipient_label при регистрации по приглашению. Видно только в админке, резиденту не показывается.', max_length=128, verbose_name='Имя от админа')),
                ('note', models.TextField(blank=True, help_text='Заметка админа о пользователе')),
                ('groups', models.ManyToManyField(blank=True, help_text='The groups this user belongs to. A user will get all permissions granted to each of their groups.', related_name='user_set', related_query_name='user', to='auth.group', verbose_name='groups')),
                ('user_permissions', models.ManyToManyField(blank=True, help_text='Specific permissions for this user.', related_name='user_set', related_query_name='user', to='auth.permission', verbose_name='user permissions')),
            ],
            options={
                'verbose_name': 'Резидент',
                'verbose_name_plural': 'Резиденты',
            },
            managers=[
                ('objects', django.contrib.auth.models.UserManager()),
            ],
        ),
    ]
