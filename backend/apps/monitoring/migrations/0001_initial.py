from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
    ]

    operations = [
        migrations.CreateModel(
            name='HealthCheck',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('key', models.CharField(max_length=128, unique=True)),
                ('target_type', models.CharField(choices=[('terminal', 'Терминал'), ('node', 'Филиал'), ('front', 'Фронт'), ('origin', 'Origin'), ('other', 'Другое')], max_length=16)),
                ('target_name', models.CharField(max_length=128)),
                ('title', models.CharField(blank=True, max_length=200, verbose_name='Что проверяем')),
                ('ok', models.BooleanField()),
                ('error', models.TextField(blank=True)),
                ('details', models.JSONField(blank=True, default=dict)),
                ('checked_at', models.DateTimeField()),
                ('since', models.DateTimeField()),
            ],
            options={
                'ordering': ['target_type', 'target_name', 'key'],
                'indexes': [models.Index(fields=['target_type', 'target_name'], name='monitoring__target__faa256_idx')],
            },
        ),
        migrations.CreateModel(
            name='Terminal',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('address', models.CharField(max_length=100, verbose_name='Код стойки')),
                ('lane', models.PositiveIntegerField(default=1, verbose_name='Номер прохода')),
                ('placement', models.CharField(blank=True, max_length=120, verbose_name='Место установки')),
                ('nodes', models.JSONField(blank=True, default=list, verbose_name='Филиалы')),
                ('remarks', models.JSONField(blank=True, default=list, verbose_name='Описание')),
                ('in_panel', models.BooleanField(default=True, verbose_name='Зарегистрирован в СКУД')),
                ('unprobeable', models.CharField(blank=True, max_length=200, verbose_name='Причина недоступности')),
                ('synced_at', models.DateTimeField(blank=True, null=True)),
                ('name', models.CharField(blank=True, max_length=64, verbose_name='Имя')),
                ('probe_from', models.CharField(blank=True, max_length=64, verbose_name='Контроллер')),
                ('faulty', models.BooleanField(default=False, verbose_name='Неисправен')),
                ('is_monitored', models.BooleanField(default=True, verbose_name='Мониторить')),
                ('kind', models.CharField(blank=True, max_length=32, verbose_name='Тип считывателя')),
                ('provider', models.CharField(blank=True, max_length=64, verbose_name='Производитель')),
                ('note', models.TextField(blank=True, verbose_name='Заметка')),
                ('is_hidden', models.BooleanField(default=False, verbose_name='Скрыт')),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
            ],
            options={
                'verbose_name': 'Терминал',
                'verbose_name_plural': 'Терминалы',
                'ordering': ['address', 'lane'],
                'constraints': [models.UniqueConstraint(fields=('address', 'lane'), name='uniq_terminal_endpoint')],
            },
        ),
    ]
