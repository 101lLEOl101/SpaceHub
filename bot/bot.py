import asyncio
import os
import logging

from aiogram import Bot, Dispatcher
from aiogram.types import MenuButtonWebApp, WebAppInfo
from handlers import start
from http_client import close_session
from middleware import RegisteredOnlyMiddleware

logging.basicConfig(level=logging.INFO)

BOT_TOKEN = os.environ.get("BOT_TOKEN", "")
API_BASE_URL = os.environ.get("API_BASE_URL", "http://backend:8000/api")


async def _set_menu_button(bot: Bot, webapp_url: str):
    """Глобальная Menu Button с Mini App. Это «круглая» кнопка слева от
    поля ввода — работает на всех клиентах, включая iPad/iOS, в отличие
    от web_app в reply keyboard, который на iPadOS бывает неактивен.
    """
    if not webapp_url:
        return
    tg_auth_url = f"{webapp_url.rstrip('/')}/tg-auth"
    try:
        await bot.set_chat_menu_button(
            menu_button=MenuButtonWebApp(
                text="Личный кабинет",
                web_app=WebAppInfo(url=tg_auth_url),
            )
        )
    except Exception as e:
        logging.warning("Failed to set menu button: %s", e)


async def main():
    if not BOT_TOKEN:
        logging.error("BOT_TOKEN is not set — bot will not start")
        return

    bot = Bot(token=BOT_TOKEN)
    dp = Dispatcher()

    webapp_url = os.environ.get("WEBAPP_URL", "")
    dp["api_base_url"] = API_BASE_URL
    dp["webapp_url"] = webapp_url
    dp["bot_internal_secret"] = os.environ.get("BOT_INTERNAL_SECRET", "")

    dp.message.middleware(RegisteredOnlyMiddleware())
    dp.callback_query.middleware(RegisteredOnlyMiddleware())

    dp.include_router(start.router)

    await _set_menu_button(bot, webapp_url)

    # Закрыть общую aiohttp-сессию при остановке бота.
    dp.shutdown.register(close_session)

    logging.info("Bot starting...")
    await dp.start_polling(bot)


if __name__ == "__main__":
    asyncio.run(main())
