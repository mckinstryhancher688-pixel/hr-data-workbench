"""Playwright-owned service. Never opens the user's data/ database or model account."""
import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
OUTPUT = ROOT / 'output'
OUTPUT.mkdir(exist_ok=True)
os.environ['HR_DATA_DIR'] = tempfile.mkdtemp(prefix='e2e-', dir=OUTPUT)
os.environ['HR_TEST_MODE'] = '1'
for key in ('LLM_BASE_URL', 'LLM_API_KEY', 'LLM_MODEL'):
    os.environ[key] = ''

if __name__ == '__main__':
    import uvicorn
    uvicorn.run('backend.main:app', host='127.0.0.1', port=8798)
