/* global db, process */
// Creates a dedicated least-privilege application user on fresh MongoDB volume initialization.
// MongoDB only runs scripts in /docker-entrypoint-initdb.d when the data directory is empty.
const dbName = process.env.MONGO_INITDB_DATABASE || "traceops";
const appUser = process.env.MONGO_APP_USERNAME;
const appPassword = process.env.MONGO_APP_PASSWORD;

if (appUser && appPassword) {
  const targetDb = db.getSiblingDB(dbName);
  targetDb.createUser({
    user: appUser,
    pwd: appPassword,
    roles: [{ role: "readWrite", db: dbName }]
  });
}
