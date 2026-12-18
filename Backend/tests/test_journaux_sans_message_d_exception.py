import importlib
import logging

ADRESSE = "camille.secrete@example.com"


def _lever():
    from app.services import reply_service

    try:
        reply_service.reply_token(None)
    except AttributeError:
        pass
    raise RuntimeError(f"valeur inattendue pour {ADRESSE}")


def test_exception_ordinaire_journalisee_sans_son_message(caplog):
    importlib.import_module("app.main")
    caplog.set_level(logging.ERROR)
    try:
        _lever()
    except RuntimeError as erreur:
        logging.getLogger("uvicorn.error").error("Exception in ASGI application\n", exc_info=erreur)
    [enregistrement] = caplog.records
    assert ADRESSE not in caplog.text
    assert enregistrement.exc_info is None
    assert "RuntimeError" in caplog.text
    assert "tests/test_journaux_sans_message_d_exception.py" not in caplog.text


def test_exception_d_une_route_situee_dans_le_code_de_l_application(caplog):
    importlib.import_module("app.main")
    from app.services import reply_service

    caplog.set_level(logging.ERROR)
    try:
        reply_service.find_route(None, "a" * 32)
    except AttributeError as erreur:
        logging.getLogger("uvicorn.error").error("Exception in ASGI application\n", exc_info=erreur)
    assert "AttributeError" in caplog.text
    assert "app/services/reply_service.py:" in caplog.text
    assert "NoneType" not in caplog.text


def test_journal_du_pack_epuise_sans_numero_de_compte():
    import inspect

    from app.services import billing_service

    source = inspect.getsource(billing_service._refuse_sold_out_pack)
    assert "key.id" not in source.split("cancel_and_refund")[0]
