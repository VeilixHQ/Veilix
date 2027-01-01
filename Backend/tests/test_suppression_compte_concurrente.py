import threading

from fastapi import HTTPException

from app.core.keys import stored_key_id
from app.db.session import SessionLocal
from app.models.alias import Alias
from app.models.key import Key
from app.services import alias_service, beta_service, destination_service
from tests.conftest import inscrire


def _pendant(monkeypatch, module, nom, cle, action):
    etat = {}
    original = getattr(module, nom)

    def dans_un_fil():
        session = SessionLocal()
        try:
            action(session, etat["compte"])
            etat["resultat"] = "fait"
        except HTTPException as erreur:
            etat["resultat"] = erreur.status_code
        except Exception as erreur:
            etat["resultat"] = type(erreur).__name__
        finally:
            session.close()

    def puis_laisser_passer(*args, **kwargs):
        resultat = original(*args, **kwargs)
        if "fil" not in etat:
            with SessionLocal() as session:
                etat["compte"] = session.query(Key).filter(Key.key_id == stored_key_id(cle)).one()
            etat["fil"] = threading.Thread(target=dans_un_fil)
            etat["fil"].start()
            etat["fil"].join(timeout=1)
        return resultat

    monkeypatch.setattr(module, nom, puis_laisser_passer)
    return etat


def _compte(db, cle):
    return db.query(Key).filter(Key.key_id == stored_key_id(cle)).one()


def _rien_ne_reste(db, cle):
    db.expire_all()
    assert db.query(Key).filter(Key.key_id == stored_key_id(cle)).count() == 0
    assert db.query(Alias).count() == 0


def test_un_alias_en_cours_de_creation_ne_fait_pas_echouer_la_suppression(client, db, monkeypatch):
    cle = inscrire(client)
    suppression = _pendant(monkeypatch, alias_service, "_reserve_slot", cle, beta_service.delete_account)
    alias_service.create_alias(db, cle, "dest@example.com")
    suppression["fil"].join(timeout=10)
    assert suppression["resultat"] == "fait"
    _rien_ne_reste(db, cle)


def test_un_alias_demande_pendant_la_suppression_est_refuse(client, db, monkeypatch):
    cle = inscrire(client)
    creation = _pendant(monkeypatch, destination_service, "forget_delivery_health", cle, lambda session, compte: alias_service.create_alias(session, compte, "dest@example.com"))
    beta_service.delete_account(db, _compte(db, cle))
    creation["fil"].join(timeout=10)
    assert creation["resultat"] == 401
    _rien_ne_reste(db, cle)


def test_deux_suppressions_simultanees_aboutissent(client, db, monkeypatch):
    cle = inscrire(client)
    seconde = _pendant(monkeypatch, destination_service, "forget_delivery_health", cle, beta_service.delete_account)
    beta_service.delete_account(db, _compte(db, cle))
    seconde["fil"].join(timeout=10)
    assert seconde["resultat"] == "fait"
    _rien_ne_reste(db, cle)
