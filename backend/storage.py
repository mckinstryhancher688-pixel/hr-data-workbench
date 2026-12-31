import copy
import json
import sqlite3
import zlib
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from .domain import DEFAULT_RULES, issues_for


def now():
    return datetime.now(timezone.utc).isoformat()


def dump(value):
    return json.dumps(value, ensure_ascii=False)


class Store:
    def __init__(self, root):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            db.executescript('''
            CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY, state TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS changes(id INTEGER PRIMARY KEY AUTOINCREMENT, task TEXT NOT NULL, at TEXT NOT NULL, label TEXT NOT NULL, details TEXT NOT NULL, snapshot BLOB NOT NULL, undone INTEGER NOT NULL DEFAULT 0);
            CREATE TABLE IF NOT EXISTS templates(id TEXT PRIMARY KEY, name TEXT NOT NULL, headers TEXT NOT NULL, mapping TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS ai_runs(id TEXT PRIMARY KEY, task TEXT NOT NULL, source TEXT NOT NULL, at TEXT NOT NULL, result TEXT NOT NULL);
            ''')

    def connect(self):
        connection = sqlite3.connect(self.root / 'workbench.sqlite3', timeout=30)
        connection.row_factory = sqlite3.Row
        return connection

    def create(self, name):
        state = {'id': uuid4().hex, 'name': name, 'created_at': now(), 'updated_at': now(), 'sources': [], 'records': [], 'issues': [], 'rules': copy.deepcopy(DEFAULT_RULES), 'dirty': True, 'cleaned': False}
        with self.connect() as db:
            db.execute('INSERT INTO tasks VALUES (?,?)', (state['id'], dump(state)))
        return state

    def get(self, task):
        with self.connect() as db:
            row = db.execute('SELECT state FROM tasks WHERE id=?', (task,)).fetchone()
        if not row:
            raise KeyError('任务不存在')
        state = json.loads(row['state'])
        migrate_reviews(state)
        return state

    @contextmanager
    def edit(self, task):
        db = self.connect()
        try:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT state FROM tasks WHERE id=?', (task,)).fetchone()
            if not row:
                raise KeyError('任务不存在')
            state = json.loads(row['state'])
            migrate_reviews(state)
            yield db, state
            state['updated_at'] = now()
            db.execute('UPDATE tasks SET state=? WHERE id=?', (dump(state), task))
            db.commit()
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    def checkpoint(self, db, state, label, details):
        snapshot = zlib.compress(dump(state).encode('utf-8'))
        db.execute('INSERT INTO changes(task,at,label,details,snapshot) VALUES (?,?,?,?,?)', (state['id'], now(), label, dump(details), snapshot))

    def history(self, task):
        self.get(task)
        with self.connect() as db:
            rows = db.execute('SELECT id,at,label,details,undone FROM changes WHERE task=? ORDER BY id DESC', (task,)).fetchall()
        return [{**dict(r), 'details': json.loads(r['details'])} for r in rows]

    def log_ai(self, task, source, result):
        run_id = uuid4().hex
        with self.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            if not db.execute('SELECT id FROM tasks WHERE id=?', (task,)).fetchone():
                raise KeyError('任务不存在')
            db.execute('INSERT INTO ai_runs VALUES (?,?,?,?,?)', (run_id, task, source, now(), dump(result)))
        return {**result, 'run_id': run_id}

    def ai_history(self, task):
        history = self.history(task)
        with self.connect() as db:
            rows = db.execute('SELECT * FROM ai_runs WHERE task=? ORDER BY at DESC', (task,)).fetchall()
        return [{**dict(r), 'result': json.loads(r['result']), 'confirmations': [
            {'operation_id': h['id'], 'undone': bool(h['undone']), 'decisions': h['details']['ai_decisions']}
            for h in history if h['details'].get('ai_run_id') == r['id']
        ]} for r in rows]

    def undo(self, task):
        with self.edit(task) as (db, state):
            entry = db.execute('SELECT id,snapshot FROM changes WHERE task=? AND undone=0 ORDER BY id DESC LIMIT 1', (task,)).fetchone()
            if not entry:
                raise ValueError('没有可撤销的操作。')
            restored = json.loads(zlib.decompress(entry['snapshot']))
            state.clear()
            state.update(restored)
            migrate_reviews(state)
            db.execute('UPDATE changes SET undone=1 WHERE id=?', (entry['id'],))
        return state


def refresh(state):
    state['issues'] = issues_for(state['records'])
    reviews = state.get('reviews', {})
    state['reviews'] = {i['id']: reviews[i['id']] for i in state['issues'] if i['id'] in reviews}


def migrate_reviews(state):
    if 'reviews' not in state:
        refresh(state)


def summary(state):
    return {k: state[k] for k in ('id', 'name', 'created_at', 'updated_at', 'dirty', 'cleaned')} | {
        'source_count': len(state['sources']), 'raw_count': sum(len(s['rows']) for s in state['sources']),
        'record_count': len(state['records']), 'issue_count': sum(i['id'] not in state.get('reviews', {}) for i in state['issues']),
        'reviewed_count': len(state.get('reviews', {})),
        'rules': state['rules'],
        'sources': [{k: v for k, v in s.items() if k not in ('rows', 'path')} | {'count': len(s['rows']), 'preview': s['rows'][:5]} for s in state['sources']],
    }
