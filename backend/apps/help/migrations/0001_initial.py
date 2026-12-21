import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
    ]

    operations = [
        migrations.CreateModel(
            name='HelpArticle',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('title', models.CharField(max_length=255, verbose_name='Заголовок')),
                ('slug', models.SlugField(unique=True, verbose_name='URL-slug')),
                ('content', models.TextField(help_text='Поддерживается Markdown. Изображения вставляются через связанные фото ниже.', verbose_name='Контент (Markdown)')),
                ('platforms', models.JSONField(blank=True, default=list, help_text='Список категорий, например: ["exit", "rooms"]', verbose_name='Категории')),
                ('order', models.PositiveIntegerField(default=0, verbose_name='Порядок')),
                ('created_at', models.DateTimeField(auto_now_add=True, verbose_name='Создано')),
            ],
            options={
                'verbose_name': 'Статья',
                'verbose_name_plural': 'Статьи',
                'ordering': ['order'],
            },
        ),
        migrations.CreateModel(
            name='HelpVideo',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('title', models.CharField(max_length=255, verbose_name='Заголовок')),
                ('description', models.TextField(blank=True, help_text='Поддерживается Markdown: ссылки [текст](url), **жирный**, *курсив*', verbose_name='Описание (Markdown)')),
                ('video_url', models.URLField(blank=True, help_text='YouTube ссылка. Оставьте пустым, если загружаете файл.', verbose_name='Ссылка на видео (YouTube)')),
                ('video_file', models.FileField(blank=True, help_text='Загрузите MP4 файл. Приоритет над YouTube-ссылкой.', upload_to='help/videos/', verbose_name='Видео-файл (MP4)')),
                ('platforms', models.JSONField(blank=True, default=list, help_text='Список категорий, например: ["exit", "arrival"]', verbose_name='Категории')),
                ('order', models.PositiveIntegerField(default=0, verbose_name='Порядок')),
            ],
            options={
                'verbose_name': 'Видео-инструкция',
                'verbose_name_plural': 'Видео-инструкции',
                'ordering': ['order'],
            },
        ),
        migrations.CreateModel(
            name='InstallApp',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(max_length=128, verbose_name='Название (метка вкладки)')),
                ('featured', models.BooleanField(default=False, verbose_name='Рекомендуемое')),
                ('order', models.PositiveIntegerField(default=0, verbose_name='Порядок')),
                ('is_active', models.BooleanField(default=True, verbose_name='Активно')),
            ],
            options={
                'verbose_name': 'Инструкция',
                'verbose_name_plural': 'Инструкции',
                'ordering': ['order'],
            },
        ),
        migrations.CreateModel(
            name='InstallConfig',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('brand_title', models.CharField(blank=True, default='', max_length=255, verbose_name='Название бренда')),
                ('brand_logo_url', models.TextField(blank=True, default='', verbose_name='Логотип (URL или data:)')),
                ('brand_support_url', models.CharField(blank=True, default='', max_length=500, verbose_name='Ссылка поддержки')),
                ('meta_title', models.CharField(blank=True, default='', max_length=255, verbose_name='Заголовок вкладки (meta title)')),
                ('meta_description', models.CharField(blank=True, default='', max_length=500, verbose_name='Описание (meta)')),
                ('locales', models.CharField(blank=True, default='ru,en', help_text='например: ru,en', max_length=100, verbose_name='Локали (через запятую)')),
                ('updated_at', models.DateTimeField(auto_now=True, verbose_name='Обновлено')),
            ],
            options={
                'verbose_name': 'Инструкции (настройки)',
                'verbose_name_plural': 'Инструкции (настройки)',
            },
        ),
        migrations.CreateModel(
            name='InstallIcon',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(max_length=64, unique=True, verbose_name='Ключ (имя)')),
                ('svg', models.TextField(verbose_name='SVG-разметка')),
            ],
            options={
                'verbose_name': 'Иконка доступа',
                'verbose_name_plural': 'Иконки доступа',
                'ordering': ['name'],
            },
        ),
        migrations.CreateModel(
            name='InstallProtocol',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('code', models.SlugField(max_length=32, unique=True, verbose_name='Код')),
                ('name', models.CharField(max_length=64, verbose_name='Название')),
                ('order', models.PositiveIntegerField(default=0, verbose_name='Порядок')),
                ('is_active', models.BooleanField(default=True, verbose_name='Активен')),
            ],
            options={
                'verbose_name': 'Способ входа доступа',
                'verbose_name_plural': 'Способы входа доступа',
                'ordering': ['order'],
            },
        ),
        migrations.CreateModel(
            name='HelpArticleImage',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('image', models.ImageField(upload_to='help/articles/', verbose_name='Изображение')),
                ('caption', models.CharField(blank=True, max_length=255, verbose_name='Подпись')),
                ('order', models.PositiveIntegerField(default=0, verbose_name='Порядок')),
                ('article', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='images', to='help.helparticle', verbose_name='Статья')),
            ],
            options={
                'verbose_name': 'Изображение к статье',
                'verbose_name_plural': 'Изображения к статьям',
                'ordering': ['order'],
            },
        ),
        migrations.CreateModel(
            name='HelpVideoSnippet',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('label', models.CharField(help_text='Например: "Ссылка на Google Play", "Команда для терминала"', max_length=255, verbose_name='Название')),
                ('text', models.TextField(help_text='Текст, который резидент сможет скопировать одной кнопкой', verbose_name='Текст для копирования')),
                ('url', models.URLField(blank=True, help_text='Если заполнено — текст станет кликабельной ссылкой', verbose_name='Ссылка (опционально)')),
                ('order', models.PositiveIntegerField(default=0, verbose_name='Порядок')),
                ('video', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='snippets', to='help.helpvideo', verbose_name='Видео')),
            ],
            options={
                'verbose_name': 'Поле для копирования',
                'verbose_name_plural': 'Поля для копирования',
                'ordering': ['order'],
            },
        ),
        migrations.CreateModel(
            name='InstallBlock',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('title_ru', models.CharField(blank=True, default='', max_length=255, verbose_name='Заголовок (RU)')),
                ('title_en', models.CharField(blank=True, default='', max_length=255, verbose_name='Заголовок (EN)')),
                ('description_ru', models.TextField(blank=True, default='', verbose_name='Описание (RU)')),
                ('description_en', models.TextField(blank=True, default='', verbose_name='Описание (EN)')),
                ('icon_color', models.CharField(blank=True, default='', help_text='например: violet, cyan, teal или hex', max_length=32, verbose_name='Цвет иконки')),
                ('order', models.PositiveIntegerField(default=0, verbose_name='Порядок')),
                ('app', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='blocks', to='help.installapp', verbose_name='Инструкция')),
                ('icon', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to='help.installicon', verbose_name='Иконка')),
            ],
            options={
                'verbose_name': 'Шаг доступа',
                'verbose_name_plural': 'Шаги доступа',
                'ordering': ['order'],
            },
        ),
        migrations.CreateModel(
            name='InstallButton',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('text_ru', models.CharField(blank=True, default='', max_length=255, verbose_name='Текст (RU)')),
                ('text_en', models.CharField(blank=True, default='', max_length=255, verbose_name='Текст (EN)')),
                ('link', models.TextField(blank=True, default='', help_text='Адрес страницы или текст для копирования', verbose_name='Ссылка / значение')),
                ('type', models.CharField(choices=[('external', 'Внешняя ссылка'), ('passes', 'Мои пропуска'), ('copyButton', 'Копировать текст')], default='external', max_length=20, verbose_name='Тип')),
                ('order', models.PositiveIntegerField(default=0, verbose_name='Порядок')),
                ('block', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='buttons', to='help.installblock', verbose_name='Шаг')),
                ('icon', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to='help.installicon', verbose_name='Иконка')),
            ],
            options={
                'verbose_name': 'Кнопка доступа',
                'verbose_name_plural': 'Кнопки доступа',
                'ordering': ['order'],
            },
        ),
        migrations.AddField(
            model_name='installapp',
            name='icon',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to='help.installicon', verbose_name='Иконка'),
        ),
        migrations.CreateModel(
            name='InstallPlatform',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('key', models.CharField(choices=[('arrival', 'Вход'), ('exit', 'Выход'), ('rooms', 'Переговорные'), ('quiet', 'Тихая зона'), ('guests', 'Гости'), ('parking', 'Парковка'), ('support', 'Помощь')], max_length=16, verbose_name='Категория')),
                ('display_name_ru', models.CharField(blank=True, default='', max_length=64, verbose_name='Название (RU)')),
                ('display_name_en', models.CharField(blank=True, default='', max_length=64, verbose_name='Название (EN)')),
                ('order', models.PositiveIntegerField(default=0, verbose_name='Порядок')),
                ('is_active', models.BooleanField(default=True, verbose_name='Активна')),
                ('icon', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to='help.installicon', verbose_name='Иконка')),
                ('protocol', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='platforms', to='help.installprotocol', verbose_name='Способ входа')),
            ],
            options={
                'verbose_name': 'Категория',
                'verbose_name_plural': 'Категории',
                'ordering': ['order'],
                'unique_together': {('protocol', 'key')},
            },
        ),
        migrations.AddField(
            model_name='installapp',
            name='platform',
            field=models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='apps', to='help.installplatform', verbose_name='Категория'),
        ),
    ]
