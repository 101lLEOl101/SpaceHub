from html import escape

from aiogram import Router, F
from aiogram.filters import CommandStart, CommandObject
from aiogram.types import (
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    KeyboardButton,
    Message,
    ReplyKeyboardMarkup,
)

from http_client import session_cm

router = Router()

# Тексты reply-кнопок главного меню. Используются и при показе меню,
# и в @router.message(F.text == ...) хэндлерах.
BTN_SET_PASSWORD = "Установить пароль"
BTN_CHANGE_PASSWORD = "Изменить пароль"

@router.message(CommandStart(deep_link=True))
async def cmd_start_link(
    message: Message, command: CommandObject, api_base_url: str = "", **kwargs
):
    """Handle /start <token> — link account or register via invite."""
    token = command.args

    # Invite deep link: /start inv_<token>
    if token.startswith("inv_"):
        return await _handle_invite(message, token[4:], api_base_url, kwargs)

    # Regular account linking
    return await _handle_link(message, token, api_base_url, kwargs)


async def _handle_invite(message: Message, token: str, api_base_url: str, kwargs: dict):
    tg_user = message.from_user
    try:
        async with session_cm() as session:
            async with session.post(
                f"{api_base_url}/invites/bot-register/",
                json={
                    "bot_secret": kwargs.get("bot_internal_secret", ""),
                    "token": token,
                    "telegram_id": tg_user.id,
                    "tg_username": tg_user.username or "",
                },
            ) as resp:
                data = await resp.json()
                if resp.status in (200, 201):
                    if data.get("existing"):
                        await message.answer(
                            f"Абонемент активирован для <b>{escape(data['username'])}</b>!",
                            parse_mode="HTML",
                        )
                    else:
                        await message.answer(
                            f"Аккаунт <b>{escape(data['username'])}</b> создан!\n\n"
                            "Можно открыть личный кабинет.",
                            parse_mode="HTML",
                        )
                    # Новый пользователь — пароля нет
                    has_password = data.get("existing", False)
                    if has_password:
                        has_password = await _check_has_password(
                            api_base_url,
                            kwargs.get("bot_internal_secret", ""),
                            tg_user.id,
                        )
                    return await show_main_menu(
                        message,
                        kwargs.get("webapp_url", ""),
                        has_password=has_password,
                    )
                elif resp.status in (409, 410):
                    await message.answer("Эта ссылка уже использована.")
                else:
                    await message.answer("Ссылка недействительна.")
    except Exception:
        await message.answer("Не удалось связаться с сервером. Попробуйте позже.")


async def _handle_link(message: Message, token: str, api_base_url: str, kwargs: dict):
    try:
        async with session_cm() as session:
            async with session.post(
                f"{api_base_url}/users/link-telegram/",
                json={
                    "bot_secret": kwargs.get("bot_internal_secret", ""),
                    "token": token,
                    "telegram_id": message.from_user.id,
                },
            ) as resp:
                data = await resp.json()
                if resp.status == 200:
                    if data.get("already"):
                        await message.answer(
                            f"Вы уже привязаны к аккаунту <b>{escape(data['username'])}</b>.",
                            parse_mode="HTML",
                        )
                    else:
                        await message.answer(
                            f"Аккаунт <b>{escape(data['username'])}</b> успешно привязан!\n\n"
                            "Теперь можно войти в коворкинг через Telegram.",
                            parse_mode="HTML",
                        )
                    has_password = await _check_has_password(
                        api_base_url,
                        kwargs.get("bot_internal_secret", ""),
                        message.from_user.id,
                    )
                    return await show_main_menu(
                        message,
                        kwargs.get("webapp_url", ""),
                        has_password=has_password,
                    )
                elif resp.status == 409:
                    error = data.get("error")
                    if error == "telegram_already_used":
                        await message.answer(
                            "Ваш Telegram уже привязан к другому аккаунту. "
                            "Обратитесь к администратору."
                        )
                    else:
                        await message.answer(
                            "Этот аккаунт уже привязан к другому Telegram. "
                            "Обратитесь к администратору."
                        )
                    return
                else:
                    await message.answer("Ссылка недействительна или устарела.")
                    return
    except Exception:
        await message.answer("Не удалось связаться с сервером. Попробуйте позже.")


@router.message(CommandStart())
async def cmd_start(
    message: Message,
    webapp_url: str = "",
    api_base_url: str = "",
    bot_internal_secret: str = "",
    **kwargs,
):
    has_password = await _check_has_password(
        api_base_url, bot_internal_secret, message.from_user.id
    )
    await show_main_menu(message, webapp_url, has_password=has_password)


async def _check_has_password(
    api_base_url: str, bot_internal_secret: str, telegram_id: int
) -> bool:
    """Спрашиваем бэкенд, есть ли у резидента пароль. При ошибке — считаем что нет."""
    if not api_base_url or not bot_internal_secret:
        return False
    try:
        async with session_cm() as session:
            async with session.post(
                f"{api_base_url}/users/bot-user-status/",
                json={
                    "bot_secret": bot_internal_secret,
                    "telegram_id": telegram_id,
                },
            ) as resp:
                if resp.status == 200:
                    data = await resp.json()
                    return data.get("has_password", False)
    except Exception:
        pass
    return False


def _main_menu_keyboard(webapp_url: str, has_password: bool) -> ReplyKeyboardMarkup:
    """Reply-клавиатура главного меню. Persistent — висит снизу всегда.

    «Открыть личный кабинет» здесь НЕТ — web_app в reply keyboard
    нестабильно работает на iPadOS. Mini App открывается через bot
    Menu Button (круглая кнопка слева от поля ввода), которая
    устанавливается глобально в bot.py при старте.
    """
    rows: list[list[KeyboardButton]] = [
        [KeyboardButton(text=BTN_CHANGE_PASSWORD if has_password else BTN_SET_PASSWORD)],
        [KeyboardButton(text="Мой абонемент")],
    ]
    return ReplyKeyboardMarkup(
        keyboard=rows,
        resize_keyboard=True,
        is_persistent=True,
    )


async def show_main_menu(
    message: Message, webapp_url: str = "", has_password: bool = False
):
    """Главное меню. Mini App открывается через Menu Button (круглая
    кнопка слева от поля ввода) — она устанавливается глобально при
    старте бота. Reply keyboard содержит только текстовые действия.
    """
    text = (
        "Добро пожаловать в SpaceHub!\n\n"
        "Здесь можно посмотреть остаток часов и настроить пароль.\n\n"
        "Чтобы открыть личный кабинет — нажмите кнопку «Личный кабинет» "
        "рядом с полем ввода сообщения."
    )
    if not has_password:
        text += (
            "\n\n"
            "Вход в личный кабинет — без пароля, прямо через Telegram. "
            "Если хотите запасной способ входа (на случай потери доступа "
            "к Telegram), установите пароль."
        )

    await message.answer(
        text,
        reply_markup=_main_menu_keyboard(webapp_url, has_password),
    )


@router.message(F.text.in_({BTN_SET_PASSWORD, BTN_CHANGE_PASSWORD}))
async def on_set_web_password(
    message: Message,
    api_base_url: str = "",
    bot_internal_secret: str = "",
    **kwargs,
):
    """Запрашиваем у бэка одноразовую ссылку на установку/смену пароля.

    Сама ссылка приходит как inline URL-кнопка под отдельным сообщением —
    в reply-клавиатуре URL-кнопок нет, а ссылку всё равно надо открывать
    в браузере.
    """
    if not bot_internal_secret:
        await message.answer("Функция не настроена на сервере.")
        return

    url = ""
    ttl = 15
    api_error = None

    try:
        async with session_cm() as session:
            async with session.post(
                f"{api_base_url}/users/bot-init-password-reset/",
                json={
                    "bot_secret": bot_internal_secret,
                    "telegram_id": message.from_user.id,
                },
            ) as resp:
                data = await resp.json()
                if resp.status == 200:
                    url = data.get("url", "")
                    ttl = data.get("ttl_minutes", 15)
                elif resp.status == 404:
                    api_error = (
                        "Ваш Telegram не привязан ни к одному аккаунту.\n\n"
                        "Если у вас уже есть аккаунт на сайте — привяжите Telegram "
                        "в профиле на сайте. Если нет — зарегистрируйтесь по "
                        "инвайт-ссылке от администратора."
                    )
                elif resp.status == 403:
                    api_error = "Функция не настроена на сервере."
                else:
                    api_error = "Не удалось создать ссылку. Попробуйте позже."
    except Exception:
        await message.answer("Не удалось связаться с сервером.")
        return

    if api_error:
        await message.answer(api_error)
        return

    if not url:
        await message.answer("Не удалось создать ссылку. Попробуйте позже.")
        return

    try:
        await message.answer(
            "Нажмите кнопку ниже, чтобы установить или "
            f"изменить пароль для веб-страницы.\n\n"
            f"Ссылка действует {ttl} минут.",
            reply_markup=InlineKeyboardMarkup(inline_keyboard=[
                [InlineKeyboardButton(text="Установить пароль", url=url)]
            ]),
        )
    except Exception:
        # Inline-кнопка не прошла (localhost и т.п.) — Markdown-ссылка
        await message.answer(
            "Нажмите на ссылку, чтобы установить или "
            f"изменить пароль для веб-страницы:\n\n"
            f"[Установить пароль]({url})\n\n"
            f"Ссылка действует {ttl} минут.",
            parse_mode="Markdown",
        )


def format_summary(items):
    lines = []
    for item in items:
        until = "до " + item["expiry"] if item["expiry"] else "бессрочно"
        if not item["hours"]:
            balance = "безлимит"
        elif item["used"] is None:
            balance = "остаток неизвестен"
        else:
            left = max(0, item["hours"] * 60 - item["used"])
            balance = f"осталось {left // 60} ч {left % 60} мин"
        lines.append(f'{item["name"]} · {until} · {balance}')
    return "\n".join(lines) or "Нет действующих абонементов."


@router.message(F.text == "Мой абонемент")
async def membership(message: Message, api_base_url: str, bot_internal_secret: str):
    if message.chat.type != "private":
        await message.answer("Откройте личный чат с ботом.")
        return
    try:
        async with session_cm() as session:
            async with session.post(
                f"{api_base_url}/passes/bot/",
                json={"bot_secret": bot_internal_secret, "telegram_id": message.from_user.id},
            ) as response:
                response.raise_for_status()
                result = format_summary(await response.json())
    except Exception:
        result = "Не удалось получить абонементы. Попробуйте позже."
    await message.answer(result)
