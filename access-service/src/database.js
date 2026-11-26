const { DatabaseSync } = require("node:sqlite");

function openDatabase(path, instance, identity) {
  const db = new DatabaseSync(path);
  try {
    db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; BEGIN IMMEDIATE;");
    const version = db.prepare("PRAGMA user_version").get().user_version;
    if (version > 1) throw new Error("Unsupported service database schema.");
    if (version === 0) db.exec(`
      CREATE TABLE deployments (instance TEXT PRIMARY KEY, identity TEXT NOT NULL) STRICT;
      CREATE TABLE challenges (
        instance TEXT REFERENCES deployments(instance), id TEXT, wallet TEXT NOT NULL,
        message TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY (instance, id)
      ) STRICT;
      CREATE TABLE sessions (
        instance TEXT REFERENCES deployments(instance), digest TEXT, wallet TEXT NOT NULL,
        expires INTEGER NOT NULL, PRIMARY KEY (instance, digest)
      ) STRICT;
      CREATE TABLE uploads (
        instance TEXT REFERENCES deployments(instance), id TEXT, wallet TEXT NOT NULL,
        hash TEXT NOT NULL, cid TEXT NOT NULL UNIQUE, wrapped_key BLOB NOT NULL,
        expires INTEGER NOT NULL, state TEXT NOT NULL CHECK (state IN ('pinning', 'pending', 'bound', 'cleanup')),
        record_id TEXT, tx TEXT, block_hash TEXT,
        PRIMARY KEY (instance, id), UNIQUE (instance, record_id)
      ) STRICT;
      CREATE TABLE attempts (
        instance TEXT REFERENCES deployments(instance), request_id TEXT, wallet TEXT NOT NULL,
        record_id TEXT NOT NULL, tx TEXT NOT NULL, block_hash TEXT NOT NULL, reserved_at INTEGER NOT NULL,
        outcome TEXT NOT NULL, finished_at INTEGER, PRIMARY KEY (instance, request_id)
      ) STRICT;
      PRAGMA user_version = 1;
    `);
    db.prepare("INSERT INTO deployments VALUES (?, ?) ON CONFLICT(instance) DO NOTHING").run(instance, identity);
    if (db.prepare("SELECT identity FROM deployments WHERE instance = ?").get(instance).identity !== identity) {
      throw new Error("Deployment instance already belongs to a different chain identity.");
    }
    db.exec("COMMIT");
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

module.exports = { openDatabase };
