import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
        ('passes', '0001_initial'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name='subscription',
            name='user',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='subscriptions', to=settings.AUTH_USER_MODEL, verbose_name='Резидент'),
        ),
        migrations.AddField(
            model_name='mobilepass',
            name='subscription',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='mobile_passes', to='passes.subscription', verbose_name='Абонемент'),
        ),
        migrations.AddField(
            model_name='cardpass',
            name='subscription',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='card_passes', to='passes.subscription', verbose_name='Абонемент'),
        ),
        migrations.AddIndex(
            model_name='webhookevent',
            index=models.Index(fields=['source', 'event'], name='passes_webh_source_30e9eb_idx'),
        ),
        migrations.AddField(
            model_name='plan',
            name='zones',
            field=models.ManyToManyField(blank=True, related_name='plans', to='passes.zone', verbose_name='Зоны / группы доступа'),
        ),
        migrations.AddField(
            model_name='mobilepass',
            name='zones',
            field=models.ManyToManyField(blank=True, related_name='mobile_passes', to='passes.zone', verbose_name='Зоны'),
        ),
        migrations.AddField(
            model_name='cardpass',
            name='zone',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='card_passes', to='passes.zone', verbose_name='Зона'),
        ),
    ]
