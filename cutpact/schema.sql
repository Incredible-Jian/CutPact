BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS users(
 id TEXT PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE NOT NULL, password TEXT NOT NULL,
 created INTEGER NOT NULL, disabled INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS workspaces(id TEXT PRIMARY KEY,name TEXT NOT NULL,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS members(
 uid TEXT REFERENCES users(id), ws TEXT REFERENCES workspaces(id),
 role TEXT NOT NULL CHECK(role IN ('owner','editor','reviewer','viewer')), PRIMARY KEY(uid,ws)
);
CREATE TABLE IF NOT EXISTS sessions(
 hash TEXT PRIMARY KEY,uid TEXT REFERENCES users(id),ws TEXT REFERENCES workspaces(id),
 csrf TEXT NOT NULL,expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_uid ON sessions(uid);
CREATE TABLE IF NOT EXISTS logins(
 client TEXT NOT NULL,ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS login_client ON logins(client,ts);
CREATE TABLE IF NOT EXISTS projects(
 id TEXT PRIMARY KEY,ws TEXT NOT NULL REFERENCES workspaces(id),name TEXT NOT NULL,contract TEXT NOT NULL,
 created INTEGER NOT NULL,removed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS projects_ws ON projects(ws,removed);
CREATE TABLE IF NOT EXISTS versions(
 id TEXT PRIMARY KEY,pid TEXT REFERENCES projects(id),n INTEGER NOT NULL,author TEXT NOT NULL,
 filename TEXT NOT NULL,ext TEXT NOT NULL,sha256 TEXT NOT NULL,size INTEGER NOT NULL,meta TEXT NOT NULL,
 state TEXT NOT NULL CHECK (state IN ('queued','running','failed','canceled','done')),progress INTEGER DEFAULT 0,
 stage TEXT DEFAULT '',error TEXT DEFAULT '',created INTEGER NOT NULL, updated INTEGER NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0, lease TEXT, lease_until INTEGER DEFAULT 0, report TEXT,
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','approved','returned')),
 review_note TEXT DEFAULT '',reviewer TEXT DEFAULT '',revision INTEGER DEFAULT 0,
 parent TEXT,request_key TEXT NOT NULL, UNIQUE(pid,n),UNIQUE(pid,request_key)
);
CREATE INDEX IF NOT EXISTS version_state ON versions(state,lease_until,created);
CREATE TABLE IF NOT EXISTS decisions(
 vid TEXT REFERENCES versions(id),rule_id TEXT NOT NULL,resolution TEXT NOT NULL,note TEXT NOT NULL,
 actor TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(vid,rule_id)
);
CREATE TABLE IF NOT EXISTS audit(
 seq INTEGER PRIMARY KEY AUTOINCREMENT,ws TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,
 item TEXT NOT NULL,detail TEXT NOT NULL,at INTEGER NOT NULL,prev_hash TEXT NOT NULL,hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_scope ON audit(ws,seq);
CREATE TABLE IF NOT EXISTS worker_heartbeats(id TEXT PRIMARY KEY,ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS supplements(
 id TEXT PRIMARY KEY,vid TEXT NOT NULL REFERENCES versions(id),rule_id TEXT NOT NULL,frame INTEGER NOT NULL,
 record TEXT NOT NULL,jpeg BLOB NOT NULL, UNIQUE(vid,rule_id,frame)
);
PRAGMA user_version=2;
COMMIT;
