from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_DIR = Path(__file__).resolve().parent.parent.parent


class Settings(BaseSettings):
    gemini_api_key: str = ""
    deepgram_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    tts_voice: str = "en-US-AriaNeural"
    cors_origins: str = "http://localhost:3000"

    model_config = SettingsConfigDict(
        env_file=str(ROOT_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def has_deepgram(self) -> bool:
        return bool(self.deepgram_api_key and self.deepgram_api_key != "your_deepgram_api_key_here")


@lru_cache
def get_settings() -> Settings:
    return Settings()
