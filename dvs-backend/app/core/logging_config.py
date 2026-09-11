import logging
import sys

from app.core.config import settings


def configure_logging() -> None:
    root_logger = logging.getLogger()
    root_logger.handlers.clear()
    root_logger.setLevel(logging.INFO)

    handler = logging.StreamHandler(sys.stdout)
    if settings.ENV.lower() == "production":
        from pythonjsonlogger import jsonlogger

        class PIIScrubbingFormatter(jsonlogger.JsonFormatter):
            """
            V07 — PII scrubbing in logs
            Ensure sensitive fields like email and raw student IDs never leak into
            structured aggregation systems like Datadog or ELK.
            """
            def add_fields(self, log_record, record, message_dict):
                super().add_fields(log_record, record, message_dict)
                for key in ["email", "holder_email", "student_id", "password"]:
                    if key in log_record and log_record[key]:
                        log_record[key] = "[REDACTED]"

        formatter = PIIScrubbingFormatter(
            "%(asctime)s %(levelname)s %(name)s %(message)s",
            rename_fields={"asctime": "timestamp", "levelname": "level"},
        )
    else:
        formatter = logging.Formatter(
            "%(asctime)s %(levelname)s [%(name)s] %(message)s"
        )

    handler.setFormatter(formatter)
    root_logger.addHandler(handler)
