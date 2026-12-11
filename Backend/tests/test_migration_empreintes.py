import logging

from alembic import command
from alembic.config import Config

from app.core.keys import stored_key_id
from app.models.key import Key
from tests.conftest import BACKEND, entetes, inscrire


def test_migration_0019_remplace_les_identifiants_en_clair_par_leur_empreinte(client, db):
    cle = inscrire(client)
    compte = db.query(Key).filter(Key.key_id == stored_key_id(cle)).one()
    compte.key_id = cle
    db.commit()

    etats = {nom: journal.disabled for nom, journal in logging.root.manager.loggerDict.items() if isinstance(journal, logging.Logger)}
    configuration = Config(str(BACKEND / "alembic.ini"))
    command.downgrade(configuration, "0018_conversion_par_compte")
    command.upgrade(configuration, "head")
    for nom, desactive in etats.items():
        logging.getLogger(nom).disabled = desactive

    db.expire_all()
    assert db.query(Key).filter(Key.key_id == cle).count() == 0
    assert db.query(Key).filter(Key.key_id == stored_key_id(cle)).count() == 1
    assert client.get("/alias", headers=entetes(cle)).status_code == 200
