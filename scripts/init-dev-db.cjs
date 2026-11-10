const path = require('node:path');
const fs = require('node:fs');
require('dotenv/config');
const { DataSource } = require('typeorm');

async function main() {
  const database = process.env.POSTGRES_DB || '';
  const host = process.env.POSTGRES_HOST || '';
  if (
    process.env.NODE_ENV !== 'development' ||
    !database.endsWith('_dev') ||
    !['127.0.0.1', 'localhost'].includes(host)
  ) {
    throw new Error('Only a local development database ending in _dev can be initialized.');
  }
  const ds = new DataSource({
    type: 'postgres',
    host,
    port: Number(process.env.POSTGRES_PORT || 5432),
    username: process.env.POSTGRES_USER,
    password: process.env.POSTGRES_PASSWORD,
    database,
    ssl: false,
    synchronize: false,
    entities: [path.resolve(__dirname, '../dist/**/*.entity.js')],
  });
  await ds.initialize();
  try {
    const [{ count }] = await ds.query(
      "SELECT COUNT(*)::int AS count FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'",
    );
    if (count !== 0)
      throw new Error('Database is not empty. Review migrations instead of reinitializing it.');
    await ds.synchronize();
    await ds.query(fs.readFileSync(path.join(__dirname, 'dev-search.sql'), 'utf8'));
    console.log(
      `Initialized ${ds.entityMetadatas.length} entities in the empty local development database.`,
    );
  } finally {
    await ds.destroy();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
