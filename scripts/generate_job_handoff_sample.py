from pathlib import Path
import sys, tempfile
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from fastapi.testclient import TestClient
from backend.main import create_app
from tests.test_hiring import ready
with tempfile.TemporaryDirectory() as root:
    with TestClient(create_app(root)) as client:
        plan=ready(client)
        response=client.post(f"/api/hiring/plans/{plan['id']}/requests/R1/handoff",json={"revision":plan["revision"]})
        response.raise_for_status()
        target=Path(__file__).resolve().parents[1]/"samples/hiring/hr-job-handoff-demo.json"
        target.write_bytes(response.content)
        print(target)
    import gc
    gc.collect()
