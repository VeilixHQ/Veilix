import argparse

from app.core import config
from app.core.encryption import decrypt
from app.core.envelope import is_sealed, rewrap, seal
from app.db.session import SessionLocal
from app.models.alias import Alias
from app.models.blocked_sender import BlockedSender
from app.models.custom_domain import CustomDomain
from app.models.key import Key
from app.models.reply_route import ReplyRoute


def _convert(db, owner_id: int, value: str | None, version: int = 1) -> str | None:
    if not value or is_sealed(value):
        return None
    return seal(db, owner_id, decrypt(value, version))[0]


def migrate_key(db, key: Key) -> int:
    changed = 0
    sealed = _convert(db, key.id, key.contact_email, 2)
    if sealed:
        key.contact_email = sealed
        changed += 1
    for alias in db.query(Alias).filter(Alias.key_id == key.id).all():
        sealed = _convert(db, key.id, alias.destination_email, alias.key_version)
        if sealed:
            alias.destination_email, alias.key_version = sealed, 3
            changed += 1
        for block in db.query(BlockedSender).filter(BlockedSender.alias_id == alias.id).all():
            sealed = _convert(db, key.id, block.pattern_encrypted, block.key_version)
            if sealed:
                block.pattern_encrypted, block.key_version = sealed, 3
                changed += 1
        for route in db.query(ReplyRoute).filter(ReplyRoute.alias_id == alias.id).all():
            sealed = _convert(db, key.id, route.sender_email)
            if sealed:
                route.sender_email = sealed
                changed += 1
    for domain in db.query(CustomDomain).filter(CustomDomain.key_id == key.id).all():
        sealed = _convert(db, key.id, domain.catch_all_destination, domain.catch_all_key_version or 1)
        if sealed:
            domain.catch_all_destination, domain.catch_all_key_version = sealed, 3
            changed += 1
    return changed


def main() -> None:
    parser = argparse.ArgumentParser(description="Passe les données chiffrées à une clé par compte et ré-enveloppe les clés de compte.")
    parser.add_argument("--dry-run", action="store_true", help="Compter sans rien enregistrer")
    parser.add_argument("--rewrap", action="store_true", help=f"Ré-envelopper les clés de compte avec le fournisseur actuel ({config.KEK_PROVIDER})")
    args = parser.parse_args()

    db = SessionLocal()
    converted = rewrapped = 0
    try:
        for key_id in [row[0] for row in db.query(Key.id).order_by(Key.id).all()]:
            key = db.get(Key, key_id)
            converted += migrate_key(db, key)
            if args.rewrap and rewrap(db, key, config.KEK_PROVIDER):
                rewrapped += 1
            if args.dry_run:
                db.rollback()
            else:
                db.commit()
    finally:
        db.close()
    verb = "à convertir" if args.dry_run else "convertis"
    print(f"Champs {verb} : {converted}. Clés de compte ré-enveloppées : {rewrapped}.")


if __name__ == "__main__":
    main()
