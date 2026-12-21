import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
    ]

    operations = [
        migrations.CreateModel(
            name='News',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('title', models.CharField(max_length=255, verbose_name='Заголовок')),
                ('slug', models.SlugField(unique=True, verbose_name='URL-slug')),
                ('content', models.TextField(help_text='Поддерживается Markdown. Изображения вставляются через связанные фото ниже.', verbose_name='Контент (Markdown)')),
                ('cover_image', models.ImageField(blank=True, help_text='Картинка для списка новостей и шапки статьи. Опционально.', null=True, upload_to='news/covers/', verbose_name='Обложка')),
                ('is_published', models.BooleanField(default=True, help_text='Снимите галочку, чтобы скрыть новость от резидентов.', verbose_name='Опубликовано')),
                ('order', models.PositiveIntegerField(default=0, help_text='Меньшее значение — выше в списке. При равенстве сортируется по дате.', verbose_name='Порядок')),
                ('created_at', models.DateTimeField(auto_now_add=True, verbose_name='Создано')),
            ],
            options={
                'verbose_name': 'Новость',
                'verbose_name_plural': 'Новости',
                'ordering': ['order', '-created_at'],
            },
        ),
        migrations.CreateModel(
            name='NewsImage',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('image', models.ImageField(upload_to='news/images/', verbose_name='Изображение')),
                ('caption', models.CharField(blank=True, max_length=255, verbose_name='Подпись')),
                ('order', models.PositiveIntegerField(default=0, verbose_name='Порядок')),
                ('news', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='images', to='news.news', verbose_name='Новость')),
            ],
            options={
                'verbose_name': 'Изображение к новости',
                'verbose_name_plural': 'Изображения к новостям',
                'ordering': ['order'],
            },
        ),
    ]
