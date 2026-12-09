from datetime import timedelta

from app.models.key import Key
from app.services import beta_service
from tests.conftest import code_d_acces, corps_d_inscription, entetes, nouvelle_cle


def test_un_admin_inscrit_avec_un_code_n_est_jamais_beta_testeur(client, db, emails):
    cle = nouvelle_cle()
    assert client.post("/key/register", json=corps_d_inscription(cle, code_d_acces("private"), "admin@example.com")).status_code == 200
    maintenant = beta_service.now_utc()
    compte = db.query(Key).one()
    compte.is_admin = True
    compte.feedback_due_at = maintenant - timedelta(days=30)
    compte.feedback_reminded_at = maintenant - timedelta(days=30)
    db.commit()

    assert client.get("/beta/me", headers=entetes(cle)).json()["phase"] is None
    assert client.post("/beta/feedback", headers=entetes(cle), json={}).status_code in (404, 422)

    emails.clear()
    beta_service.send_reminders(db, maintenant)
    beta_service.suspend_overdue(db, maintenant)
    beta_service.notify_closing(db, maintenant + timedelta(days=3650))
    db.refresh(compte)
    assert compte.status == "active"
    assert compte.suspension_reason is None
    assert compte.beta_closed_notified_at is None
    assert emails == []
