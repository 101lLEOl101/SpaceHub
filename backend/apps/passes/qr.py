import base64
import io
from functools import lru_cache

import qrcode


@lru_cache(maxsize=512)
def qr_data_url(text: str, *, box_size: int = 8, border: int = 2) -> str:
    img = qrcode.make(text, box_size=box_size, border=border)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
