import argparse

from app.core import config
from app.core.envelope import rewrap
from app.db.session import SessionLocal
from app.models.key import Key
from app.services.reencryption_service import convert, remaining


def main() -> None:
    parser = argparse.ArgumentParser(description="Passe les données chiffrées à une clé par compte et ré-enveloppe les clés de compte.")
    parser.add_argument("--dry-run", action="store_true", help="Compter sans rien enregistrer")
    parser.add_argument("--rewrap", action="store_true", help=f"Ré-envelopper les clés de compte avec le fournisseur actuel ({config.KEK_PROVIDER})")
    args = parser.parse_args()

    db = SessionLocal()
    try:
        if args.dry_run:
            print(f"Champs à convertir : {remaining(db)}.")
            return
        converted = convert(db)
        db.commit()
        rewrapped = 0
        if args.rewrap:
            for key_id in [row[0] for row in db.query(Key.id).filter(Key.dek_wrapped.isnot(None)).order_by(Key.id).all()]:
                if rewrap(db, db.get(Key, key_id), config.KEK_PROVIDER):
                    rewrapped += 1
                    db.commit()
        print(f"Champs convertis : {converted}. Clés de compte ré-enveloppées : {rewrapped}. Restants : {remaining(db)}.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
