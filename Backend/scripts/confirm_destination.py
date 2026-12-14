import argparse

from app.core.encryption import hash_email
from app.db.session import SessionLocal
from app.models.key import Key
from app.services.destination_service import mark_verified


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--id", type=int, required=True, help="Numéro du compte (colonne « clé » de beta_codes.py list ou de l'administration), jamais la clé secrète")
    parser.add_argument("--email", required=True)
    args = parser.parse_args()

    db = SessionLocal()
    try:
        key = db.get(Key, args.id)
        if not key:
            print("Clé introuvable.")
            return
        activated = mark_verified(db, key.id, hash_email(args.email))
        print(f"Adresse confirmée. Alias activés : {activated}")
    finally:
        db.close()


if __name__ == "__main__":
    main()
