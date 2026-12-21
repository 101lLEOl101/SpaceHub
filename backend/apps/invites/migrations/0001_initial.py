from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
        ('help', '0001_initial'),
    ]

    operations = [
        migrations.CreateModel(
            name='Invite',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('token', models.CharField(blank=True, help_text='Генерируется автоматически', max_length=32, unique=True, verbose_name='Токен')),
                ('recipient_label', models.CharField(blank=True, max_length=128, verbose_name='Имя получателя')),
                ('max_uses', models.PositiveIntegerField(default=1, help_text='0 = безлимитно', verbose_name='Макс. использований')),
                ('times_used', models.PositiveIntegerField(default=0, verbose_name='Использовано раз')),
                ('is_active', models.BooleanField(default=True, verbose_name='Активен')),
                ('created_at', models.DateTimeField(auto_now_add=True, verbose_name='Создан')),
                ('linked_articles', models.ManyToManyField(blank=True, help_text='Статьи, которые увидит резидент сразу после регистрации', to='help.helparticle', verbose_name='Инструкции для показа')),
                ('linked_videos', models.ManyToManyField(blank=True, to='help.helpvideo', verbose_name='Видео для показа')),
            ],
            options={
                'verbose_name': 'Приглашение',
                'verbose_name_plural': 'Приглашения',
                'ordering': ['-created_at'],
            },
        ),
    ]
