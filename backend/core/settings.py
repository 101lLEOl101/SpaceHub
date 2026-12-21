import os
import sys
from datetime import timedelta
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
TESTING = "test" in sys.argv
DEBUG = os.getenv("DEBUG", "0") == "1"
SECRET_KEY = os.environ["SECRET_KEY"]
ALLOWED_HOSTS = os.getenv("ALLOWED_HOSTS", "localhost,127.0.0.1").split(",")

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # third-party
    "rest_framework",
    "rest_framework_simplejwt.token_blacklist",
    "corsheaders",
    # local
    "apps.users",
    "apps.passes",
    "apps.monitoring",
    "apps.help",
    "apps.invites",
    "apps.news",
    "apps.realtime",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "core.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]


ASGI_APPLICATION = "core.asgi.application"
AUTH_USER_MODEL = "users.User"

DATABASES = {"default": {
    "ENGINE": "django.db.backends.postgresql",
    "HOST": os.environ["DB_HOST"],
    "PORT": os.getenv("DB_PORT", "5432"),
    "NAME": os.getenv("DB_NAME", "spacehub"),
    "USER": os.getenv("DB_USER", "spacehub"),
    "PASSWORD": os.environ["DB_PASSWORD"],
}}

REDIS_URL = os.getenv("REDIS_URL")
if REDIS_URL and not TESTING:
    CACHES = {"default": {
        "BACKEND": "django.core.cache.backends.redis.RedisCache",
        "LOCATION": REDIS_URL,
    }}
    CHANNEL_LAYERS = {"default": {
        "BACKEND": "channels_redis.core.RedisChannelLayer",
        "CONFIG": {"hosts": [REDIS_URL]},
    }}
else:
    CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ),
    "DEFAULT_PERMISSION_CLASSES": (
        "rest_framework.permissions.IsAuthenticated",
    ),
    "DEFAULT_THROTTLE_RATES": {
        "auth": None if TESTING else os.environ.get("THROTTLE_AUTH", "15/min"),
        "password_reset": None if TESTING else os.environ.get("THROTTLE_PASSWORD_RESET", "5/min"),
        "register": None if TESTING else os.environ.get("THROTTLE_REGISTER", "10/min"),
    },
    "NUM_PROXIES": int(os.environ.get("DRF_NUM_PROXIES", "0") or "0"),
}

AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
        "OPTIONS": {"min_length": 8},
    },
    {
        "NAME": "django.contrib.auth.password_validation.CommonPasswordValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.NumericPasswordValidator",
    },
]

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(hours=2),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=7),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
}

CORS_ALLOWED_ORIGINS = os.environ.get(
    "CORS_ALLOWED_ORIGINS", "http://localhost:5173"
).split(",")

GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID", "")


BOT_USERNAME = os.getenv("BOT_USERNAME", "").lstrip("@")
BOT_TOKEN = os.getenv("BOT_TOKEN", "")
BOT_INTERNAL_SECRET = os.getenv("BOT_INTERNAL_SECRET", "")
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:5173").rstrip("/")
PASSWORD_RESET_TOKEN_TTL_MINUTES = 15
LOGIN_TOKEN_TTL_SECONDS = 60
TELEGRAM_INIT_DATA_MAX_AGE_SECONDS = 300

LANGUAGE_CODE = "ru-ru"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True
STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

if not DEBUG:
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True

ENCRYPTION_KEY = os.environ["ENCRYPTION_KEY"]
ENCRYPTION_STRICT = True
RFID_ENABLED = True
ACS_AUTO_SYNC_PUSH = False
MONITOR_TOKEN = os.getenv("MONITOR_TOKEN", "")
ACS_WEBHOOK_SECRET = os.getenv("ACS_WEBHOOK_SECRET", "")
DEMO_MODE = os.getenv("DEMO_MODE") == "1"
SUBSCRIPTION_GRACE_DAYS = 0
SUBSCRIPTION_EXPIRY_NOTICE_DAYS = [1, 3, 7]
CELERY_BROKER_URL = os.getenv("CELERY_BROKER_URL", "redis://127.0.0.1:6379/1")
CELERY_BEAT_SCHEDULE = {
    "expire": {"task": "passes.deactivate_expired_subscriptions", "schedule": 300},
    "reminders": {"task": "passes.notify_expiring_subscriptions", "schedule": 3600},
    "heartbeat": {"task": "apps.monitoring.tasks.refresh_terminals", "schedule": 60},
}
