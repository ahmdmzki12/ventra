import sys
from pathlib import Path; B = Path(__file__).resolve().parents[2]; sys.path.insert(0, str(B / "src")); sys.path.insert(0, str(B / "tests"))
import uvicorn
from conftest import FakeFetcher, FakeSearch
from test_pipeline import SP_SEARCH, sp_llm
from ventra_api.config import Settings
from ventra_api.main import create_app
from ventra_api.pipeline_core import Providers
llm = sp_llm()
llm.handlers["parse_product"] = {"brand": "Apple", "model": "iPhone 13", "storage": "128GB", "condition": "new", "category": "phone"}
s = Settings(app_env="development", data_dir="/tmp/ventra_ui_smoke", db_path=":memory:")
uvicorn.run(create_app(s, providers=Providers(llm, FakeSearch(SP_SEARCH), FakeFetcher())), host="127.0.0.1", port=8765, log_level="warning")
