from pathlib import Path
import pytest
from streamlit.testing.v1 import AppTest
from garmin_lab.config import DB


@pytest.mark.skipif(not DB.exists(),reason='Privater Datenbestand noch nicht importiert')
def test_dashboard_all_tabs_and_sport_filters():
    app=AppTest.from_file(str(Path(__file__).parents[1]/'app.py'),default_timeout=60).run()
    assert not app.exception
    assert len(app.tabs)==5
    for sport in ['Krafttraining','Fußball','Radfahren','Laufen']:
        app.sidebar.multiselect[0].set_value([sport]).run()
        assert not app.exception, f'{sport}: {app.exception}'
    app.sidebar.multiselect[0].set_value([]).run()
    assert not app.exception
