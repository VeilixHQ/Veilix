from sqlalchemy import inspect, text
from sqlalchemy.orm import Session

from app.core import config
from app.core.encryption import decrypt
from app.core.envelope import (
    ALIAS_DESTINATION,
    BETA_FEEDBACK_ANSWERS,
    BETA_SIGNUP_EMAIL,
    BLOCKED_PATTERN,
    CATCH_ALL_DESTINATION,
    CONTACT_EMAIL,
    DESTINATION_EMAIL,
    LAUNCH_SIGNUP_EMAIL,
    PGP_FINGERPRINT,
    PGP_PUBLIC_KEY,
    REPLY_SENDER,
    V3_PREFIX,
    V4_VERSION,
    is_bound,
    is_service_sealed,
    needs_rewrap,
    seal,
    seal_service,
    unseal,
    unseal_service,
)
from app.models.key import Key
from app.models.service_key import ServiceKey

FIELDS = (
    ("keys", "contact_email", CONTACT_EMAIL, None, "SELECT id, id, contact_email, 2 FROM keys WHERE contact_email IS NOT NULL AND contact_email NOT LIKE 'v4:%'"),
    ("aliases", "destination_email", ALIAS_DESTINATION, "key_version", "SELECT id, key_id, destination_email, key_version FROM aliases WHERE destination_email NOT LIKE 'v4:%'"),
    ("blocked_senders", "pattern_encrypted", BLOCKED_PATTERN, "key_version", "SELECT b.id, a.key_id, b.pattern_encrypted, b.key_version FROM blocked_senders b JOIN aliases a ON a.id = b.alias_id WHERE b.pattern_encrypted NOT LIKE 'v4:%'"),
    ("reply_routes", "sender_email", REPLY_SENDER, None, "SELECT r.id, a.key_id, r.sender_email, 1 FROM reply_routes r JOIN aliases a ON a.id = r.alias_id WHERE r.sender_email NOT LIKE 'v4:%'"),
    ("custom_domains", "catch_all_destination", CATCH_ALL_DESTINATION, "catch_all_key_version", "SELECT id, key_id, catch_all_destination, COALESCE(catch_all_key_version, 1) FROM custom_domains WHERE catch_all_destination IS NOT NULL AND catch_all_destination NOT LIKE 'v4:%'"),
    ("destination_verifications", "email_encrypted", DESTINATION_EMAIL, None, "SELECT id, key_id, email_encrypted, 3 FROM destination_verifications WHERE email_encrypted IS NOT NULL AND email_encrypted NOT LIKE 'v4:%'"),
)

CLEAR_FIELDS = (
    ("keys", "pgp_public_key", PGP_PUBLIC_KEY, None, "SELECT id, id, pgp_public_key, 3 FROM keys WHERE pgp_public_key IS NOT NULL AND pgp_public_key NOT LIKE 'v4:%'"),
    ("keys", "pgp_fingerprint", PGP_FINGERPRINT, None, "SELECT id, id, pgp_fingerprint, 3 FROM keys WHERE pgp_fingerprint IS NOT NULL AND pgp_fingerprint NOT LIKE 'v4:%'"),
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


def _present(db: Session, table: str, column: str) -> bool:
    inspector = inspect(db.connection())
    return inspector.has_table(table) and column in {item["name"] for item in inspector.get_columns(table)}


def _pending(db: Session):
    for fields, plaintext_of in SOURCES:
        for table, column, context, version_column, query in fields:
            if _present(db, table, column):
                yield table, column, context, version_column, query, plaintext_of


def convert(db: Session) -> int:
    changed = 0
    for table, column, context, version_column, query, plaintext_of in _pending(db):
        changed += _convert_field(db, table, column, context, version_column, query, plaintext_of)
    return changed


def _convert_field(db: Session, table: str, column: str, context: str, version_column: str | None, query: str, plaintext_of) -> int:
    changed = 0
    for row_id, owner, stored, version in db.execute(text(query)).all():
        if not stored or is_bound(stored):
            continue
        if stored.startswith(V3_PREFIX):
            plain = unseal(db, owner, stored, version, context=context, legacy=True)
        else:
            plain = plaintext_of(stored, version)
        sealed, _ = seal(db, owner, plain, context)
        if unseal(db, owner, sealed, V4_VERSION, context=context) != plain:
            raise VerificationError(f"Relecture impossible pour {table}.{column} #{row_id}")
        assignments = f"{column} = :value" + (f", {version_column} = :version" if version_column else "")
        result = db.execute(text(f"UPDATE {table} SET {assignments} WHERE id = :id AND {column} = :old"), {"value": sealed, "version": V4_VERSION, "id": row_id, "old": stored})
        changed += result.rowcount
    return changed


def remaining(db: Session) -> int:
    return sum(len(db.execute(text(query)).all()) for _, _, _, _, query, _ in _pending(db))


def remaining_keys(db: Session) -> int:
    wrapped = [row[0] for row in db.query(Key.dek_wrapped).filter(Key.dek_wrapped.isnot(None)).all()]
    wrapped += [row[0] for row in db.query(ServiceKey.dek_wrapped).all()]
    return sum(1 for value in wrapped if needs_rewrap(value, config.KEK_PROVIDER))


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
            result = db.execute(text(f"UPDATE {table} SET {column} = :value WHERE id = :id AND {column} = :old"), {"value": sealed, "id": row_id, "old": stored})
            changed += result.rowcount
    return changed


def remaining_service(db: Session) -> int:
    return sum(len(db.execute(text(_service_pending_query(table, column))).all()) for table, column, _ in SERVICE_FIELDS)
