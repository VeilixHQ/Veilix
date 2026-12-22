import argparse

from app.core import config
from app.core.envelope import rewrap
from app.db.session import SessionLocal
from app.models.key import Key
from app.models.service_key import ServiceKey
from app.services.reencryption_service import convert, convert_service, remaining, remaining_keys, remaining_service, rotate_account_dek, rotate_service_dek


def main() -> None:
    parser = argparse.ArgumentParser(description="Passe les données chiffrées à une clé par compte et ré-enveloppe les clés de compte.")
    parser.add_argument("--dry-run", action="store_true", help="Compter sans rien enregistrer")
    parser.add_argument("--rewrap", action="store_true", help=f"Ré-envelopper les clés de compte avec le fournisseur actuel ({config.KEK_PROVIDER}), liées à leur compte")
    parser.add_argument("--rotate-dek", action="store_true", help="Renouveler la clé de chaque compte et rechiffrer ses données. L'API doit être arrêtée")
    args = parser.parse_args()

    db = SessionLocal()
    try:
        if args.dry_run:
            print(f"Champs à convertir : {remaining(db) + remaining_service(db)}. Clés à ré-envelopper : {remaining_keys(db)}.")
            return
        if args.rotate_dek:
            if remaining(db) + remaining_service(db) + remaining_keys(db):
                print("Des données ou des clés sont encore à l'ancien format : lancez d'abord --rewrap.")
                return
            if input("L'API de cette pile est-elle arrêtée et une sauvegarde faite ? Tapez oui : ").strip().lower() != "oui":
                print("Abandon : rien n'est changé.")
                return
            accounts = [row[0] for row in db.query(Key.id).filter(Key.dek_wrapped.isnot(None)).order_by(Key.id).all()]
            changed = sum(rotate_account_dek(db, key_id) for key_id in accounts) + rotate_service_dek(db)
            print(f"Clés de compte renouvelées : {len(accounts)}. Champs rechiffrés : {changed}.")
            return
        rewrapped = 0
        if args.rewrap:
            for key_id in [row[0] for row in db.query(Key.id).filter(Key.dek_wrapped.isnot(None)).order_by(Key.id).all()]:
                if rewrap(db, db.get(Key, key_id), config.KEK_PROVIDER):
                    rewrapped += 1
                    db.commit()
            for service_key in db.query(ServiceKey).order_by(ServiceKey.name).all():
                if rewrap(db, service_key, config.KEK_PROVIDER):
                    rewrapped += 1
                    db.commit()
        converted = convert(db) + convert_service(db)
        db.commit()
        print(f"Champs convertis : {converted}. Clés de compte ré-enveloppées : {rewrapped}. Restants : {remaining(db) + remaining_service(db)}. Clés restantes : {remaining_keys(db)}.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
