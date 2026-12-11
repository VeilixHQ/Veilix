from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.encryption import decrypt
from app.core.envelope import (
    BETA_FEEDBACK_ANSWERS,
    BETA_SIGNUP_EMAIL,
    LAUNCH_SIGNUP_EMAIL,
    V3_VERSION,
    is_sealed,
    is_service_sealed,
    seal,
    seal_service,
    unseal,
    unseal_service,
)

FIELDS = (
    ("keys", "contact_email", None, "SELECT id, id, contact_email, 2 FROM keys WHERE contact_email IS NOT NULL AND contact_email NOT LIKE 'v3:%'"),
    ("aliases", "destination_email", "key_version", "SELECT id, key_id, destination_email, key_version FROM aliases WHERE destination_email NOT LIKE 'v3:%'"),
    ("blocked_senders", "pattern_encrypted", "key_version", "SELECT b.id, a.key_id, b.pattern_encrypted, b.key_version FROM blocked_senders b JOIN aliases a ON a.id = b.alias_id WHERE b.pattern_encrypted NOT LIKE 'v3:%'"),
    ("reply_routes", "sender_email", None, "SELECT r.id, a.key_id, r.sender_email, 1 FROM reply_routes r JOIN aliases a ON a.id = r.alias_id WHERE r.sender_email NOT LIKE 'v3:%'"),
    ("custom_domains", "catch_all_destination", "catch_all_key_version", "SELECT id, key_id, catch_all_destination, COALESCE(catch_all_key_version, 1) FROM custom_domains WHERE catch_all_destination IS NOT NULL AND catch_all_destination NOT LIKE 'v3:%'"),
)

CLEAR_FIELDS = (
    ("keys", "pgp_public_key", None, "SELECT id, id, pgp_public_key, 3 FROM keys WHERE pgp_public_key IS NOT NULL AND pgp_public_key NOT LIKE 'v3:%'"),
    ("keys", "pgp_fingerprint", None, "SELECT id, id, pgp_fingerprint, 3 FROM keys WHERE pgp_fingerprint IS NOT NULL AND pgp_fingerprint NOT LIKE 'v3:%'"),
)

SERVICE_FIELDS = (
    ("beta_signups", "email", BETA_SIGNUP_EMAIL),
    ("launch_signups", "email", LAUNCH_SIGNUP_EMAIL),
    ("beta_feedback", "answers", BETA_FEEDBACK_ANSWERS),
)


def _legacy_plaintext(stored: str, version: int | None) -> str:
    return decrypt(stored, version or 1)


def _clear_plaintext(stored: str, version: int | None) -> str:
    return stored


SOURCES = ((FIELDS, _legacy_plaintext), (CLEAR_FIELDS, _clear_plaintext))


class VerificationError(RuntimeError):
    pass


def convert(db: Session) -> int:
    changed = 0
    for fields, plaintext_of in SOURCES:
        for table, column, version_column, query in fields:
            changed += _convert_field(db, table, column, version_column, query, plaintext_of)
    return changed


def _convert_field(db: Session, table: str, column: str, version_column: str | None, query: str, plaintext_of) -> int:
    changed = 0
    for row_id, owner, stored, version in db.execute(text(query)).all():
        if not stored or is_sealed(stored):
            continue
        plain = plaintext_of(stored, version)
        sealed, _ = seal(db, owner, plain)
        if unseal(db, owner, sealed, V3_VERSION) != plain:
            raise VerificationError(f"Relecture impossible pour {table}.{column} #{row_id}")
        assignments = f"{column} = :value" + (f", {version_column} = :version" if version_column else "")
        db.execute(text(f"UPDATE {table} SET {assignments} WHERE id = :id"), {"value": sealed, "version": V3_VERSION, "id": row_id})
        changed += 1
    return changed


def remaining(db: Session) -> int:
    return sum(len(db.execute(text(query)).all()) for fields, _ in SOURCES for _, _, _, query in fields)


def _service_pending_query(table: str, column: str) -> str:
    return f"SELECT id, {column} FROM {table} WHERE {column} NOT LIKE 's1:%'"


def convert_service(db: Session) -> int:
    changed = 0
    for table, column, purpose in SERVICE_FIELDS:
        for row_id, stored in db.execute(text(_service_pending_query(table, column))).all():
            if not stored or is_service_sealed(stored):
                continue
            plain = decrypt(stored, 2)
            sealed = seal_service(db, purpose, plain)
            if unseal_service(db, purpose, sealed) != plain:
                raise VerificationError(f"Relecture impossible pour {table}.{column} #{row_id}")
            db.execute(text(f"UPDATE {table} SET {column} = :value WHERE id = :id"), {"value": sealed, "id": row_id})
            changed += 1
    return changed


def remaining_service(db: Session) -> int:
    return sum(len(db.execute(text(_service_pending_query(table, column))).all()) for table, column, _ in SERVICE_FIELDS)
