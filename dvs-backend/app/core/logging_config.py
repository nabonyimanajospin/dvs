import logging
import sys
from contextvars import ContextVar

from app.core.config import settings

# Context variable set by the request_id middleware so every log line
# emitted during a request automatically carries the request ID.
request_id_var: ContextVar[str] = ContextVar("request_id", default="-")


class _RequestIdFilter(logging.Filter):
    """Inject the current request_id context variable into every log record."""

    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = request_id_var.get("-")  # type: ignore[attr-defined]
        return True


def configure_logging() -> None:
    root_logger = logging.getLogger()
    root_logger.handlers.clear()
    root_logger.setLevel(logging.INFO)

    handler = logging.StreamHandler(sys.stdout)
    handler.addFilter(_RequestIdFilter())

    if settings.ENV.lower() == "production":
        from pythonjsonlogger import jsonlogger

        class _PIIScrubbingFormatter(jsonlogger.JsonFormatter):
            """
            V07 — PII scrubbing in structured logs.
            Sensitive fields are redacted before reaching log aggregators
            (Datadog, ELK, CloudWatch, etc.).
            """

            def add_fields(
                self,
                log_record: dict,
                record: logging.LogRecord,
                message_dict: dict,
            ) -> None:
                super().add_fields(log_record, record, message_dict)
                for key in ("email", "holder_email", "student_id", "password"):
                    if log_record.get(key):
                        log_record[key] = "[REDACTED]"
                # Always surface request_id in the JSON payload
                log_record.setdefault("request_id", getattr(record, "request_id", "-"))

        formatter = _PIIScrubbingFormatter(
            "%(asctime)s %(levelname)s %(name)s %(message)s",
            rename_fields={"asctime": "timestamp", "levelname": "level"},
        )
    else:
        formatter = logging.Formatter(
            "%(asctime)s %(levelname)s [%(name)s] [req=%(request_id)s] %(message)s"
        )

    handler.setFormatter(formatter)
    root_logger.addHandler(handler)
