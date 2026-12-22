import argparse

from app.core.encryption import hash_email
from app.db.session import SessionLocal
from app.models.destination import DestinationVerification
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
        email_hmac = hash_email(args.email)
        requested = db.query(DestinationVerification).filter(DestinationVerification.key_id == key.id, DestinationVerification.email_hmac == email_hmac).first()
        if requested is None:
            print("Ce compte n'a pas demandé à ajouter cette adresse : rien n'est confirmé.")
            return
        if requested.verified_at is not None:
            print("Adresse déjà confirmée.")
            return
        if input(f"Confirmer cette adresse pour le compte {key.id} sans le lien reçu par e-mail ? Tapez oui : ").strip().lower() != "oui":
            print("Abandon : rien n'est confirmé.")
            return
        activated = mark_verified(db, key.id, email_hmac)
        print(f"Adresse confirmée. Alias activés : {activated}")
    finally:
        db.close()


if __name__ == "__main__":
    main()
