import unicodedata

from pydantic import BaseModel, field_validator

ALLOWED_CONTROLS = "\t\n\r"
REFUSED_CATEGORIES = ("Cc", "Cs")


class RequestModel(BaseModel):
    @field_validator("*", mode="after")
    @classmethod
    def refuse_control_characters(cls, value):
        if isinstance(value, str) and any(unicodedata.category(letter) in REFUSED_CATEGORIES for letter in value if letter not in ALLOWED_CONTROLS):
            raise ValueError("Caractère non autorisé.")
        return value
