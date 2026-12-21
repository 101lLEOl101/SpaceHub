from dataclasses import dataclass


class PanelError(Exception):
    """Ошибка выдачи, чтения или изменения пропуска в контроллере."""


class PanelAuthError(PanelError):
    pass


@dataclass
class PanelClient:
    external_id: str
    credential_ref: str = ""
    card_number: str = ""
