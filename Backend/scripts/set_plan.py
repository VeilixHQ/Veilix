import argparse

from app.db.session import SessionLocal
from app.models.key import Key
from app.plans import STORED_PLANS
from app.services import pack_service


def _describe(key) -> str:
    return f"plan={key.plan!r}, status={key.status!r}, credits={key.credits}, fondateur={key.founder_number}"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--id", type=int, required=True, help="Numéro du compte (colonne « clé » de beta_codes.py list ou de l'administration), jamais la clé secrète")
    parser.add_argument("--plan", choices=STORED_PLANS)
    parser.add_argument("--status", choices=["active", "suspended", "pending_payment"])
    parser.add_argument("--add-credits", type=int, help="Nombre de crédits à ajouter (négatif pour en retirer)")
    parser.add_argument("--show", action="store_true", help="Afficher plan, statut et crédits sans rien modifier")
    args = parser.parse_args()

    db = SessionLocal()
    try:
        key = db.get(Key, args.id)
        if not key:
            print("Clé introuvable.")
            return

        print(f"Avant : {_describe(key)}")
        if args.show or (not args.plan and not args.status and not args.add_credits):
            return

        if args.add_credits and key.credits + args.add_credits < 0:
            print("Refusé : le solde de crédits deviendrait négatif.")
            return

        if args.plan == "pack" and key.plan != "pack" and not key.is_admin:
            try:
                numero = pack_service.grant_pack(db, key)
            except pack_service.PackSoldOut:
                db.rollback()
                print(f"Refusé : les {pack_service.PACK_TOTAL} Packs de lancement sont tous attribués.")
                return
            print(f"Pack de lancement n° {numero} attribué.")
        elif args.plan:
            key.plan = args.plan
        if args.status:
            key.status = args.status
        if args.add_credits:
            key.credits += args.add_credits
        db.commit()
        db.refresh(key)
        print(f"Après : {_describe(key)}")
    finally:
        db.close()


if __name__ == "__main__":
    main()
