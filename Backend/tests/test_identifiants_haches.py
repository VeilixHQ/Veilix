import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.core.keys import stored_key_id
from app.models.key import Key
from tests.conftest import entetes, migrations_rejouees_depuis, nouvelle_cle


def test_migration_hache_les_identifiants_herites_restes_en_clair(client, db):
    herite = nouvelle_cle()
    with migrations_rejouees_depuis("0027_empreinte_jetons_webhook"):
        db.execute(text("INSERT INTO keys (key_id, plan, status) VALUES (:key_id, 'pro', 'active')"), {"key_id": herite})
        db.commit()

    db.expire_all()
    assert db.query(Key.key_id).one()[0] == stored_key_id(herite)
    assert db.execute(text("SELECT count(*) FROM keys WHERE key_id NOT LIKE 'h:%'")).scalar() == 0
    assert client.get("/alias", headers=entetes(herite)).status_code == 200


def test_identifiant_en_clair_refuse_par_la_base(db):
    db.add(Key(key_id=nouvelle_cle(), plan="pro", status="active"))
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()


def test_un_compte_cree_sans_offre_ni_statut_n_obtient_aucun_privilege(db):
    db.execute(text("INSERT INTO keys (key_id) VALUES (:cle)"), {"cle": "h:" + "0" * 64})
    db.commit()
    assert tuple(db.execute(text("SELECT plan, status FROM keys WHERE key_id = :cle"), {"cle": "h:" + "0" * 64}).one()) == ("credits", "pending_payment")
    compte = Key(key_id="h:" + "1" * 64)
    db.add(compte)
    db.commit()
    assert (compte.plan, compte.status) == ("credits", "pending_payment")
