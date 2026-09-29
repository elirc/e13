import "dotenv/config";

import { execSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";

import Database from "better-sqlite3";

function resolveSqlitePath(databaseUrl: string) {
  if (!databaseUrl.startsWith("file:")) {
    throw new Error(`Expected a SQLite file URL, received: ${databaseUrl}`);
  }

  const rawPath = databaseUrl.replace(/^file:/, "");
  return path.resolve(process.cwd(), rawPath);
}

const databaseUrl = process.env.DATABASE_URL ?? "file:./dev.db";
const dbPath = resolveSqlitePath(databaseUrl);
const dbDir = path.dirname(dbPath);

if (!existsSync(dbDir)) {
  mkdirSync(dbDir, { recursive: true });
}

rmSync(dbPath, { force: true });
rmSync(`${dbPath}-journal`, { force: true });
rmSync(`${dbPath}-wal`, { force: true });
rmSync(`${dbPath}-shm`, { force: true });

const sql = execSync("npx prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script", {
  cwd: process.cwd(),
  encoding: "utf8",
});

const db = new Database(dbPath);
db.exec(sql);
db.close();

console.log(`SQLite schema applied to ${dbPath}`);
