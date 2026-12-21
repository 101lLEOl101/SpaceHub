from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
        ('invites', '0001_initial'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name='invite',
            name='used_by',
            field=models.ManyToManyField(blank=True, related_name='used_invites', to=settings.AUTH_USER_MODEL, verbose_name='Кто использовал'),
        ),
    ]
