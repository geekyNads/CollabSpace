import "dotenv/config";
import pg from "pg";

const source = process.env.DATABASE_URL;

if (!source) {
  throw new Error("DATABASE_URL is missing from .env");
}

const sourceUrl = new URL(source);
const sourceDb = decodeURIComponent(
  sourceUrl.pathname.replace(/^\/+/, "")
);

if (
  !["localhost", "127.0.0.1", "::1"].includes(sourceUrl.hostname) ||
  sourceDb !== "collabspace"
) {
  throw new Error(
    "Refusing to modify database: expected local collabspace database."
  );
}

const adminUrl = new URL(sourceUrl);
adminUrl.pathname = "/postgres";
adminUrl.search = "";
adminUrl.hash = "";

const client = new pg.Client({
  connectionString: adminUrl.toString(),
});

await client.connect();

try {
  await client.query(`
    SELECT pg_terminate_backend(pid)
    FROM pg_stat_activity
    WHERE datname = 'gitcollab_it_20261226_gemini_01'
      AND pid <> pg_backend_pid()
  `);

  await client.query('DROP DATABASE IF EXISTS "gitcollab_it_20261226_gemini_01"');
  await client.query('CREATE DATABASE "gitcollab_it_20261226_gemini_01"');

  console.log("Recreated gitcollab_it_20261226_gemini_01.");
} finally {
  await client.end();
}
