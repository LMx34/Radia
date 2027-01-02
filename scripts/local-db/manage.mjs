// `npm run db:local -- status | stop | rebuild`: looks after the local test
// database between runs. `npm run test:db` starts it by itself and leaves it
// running (about 750 MB of memory), so the next run is quicker.
import { LocalDbError, localDbStatus, lockLocalDb, MigrationError, prepareLocalDb, setMark, stopLocalDb } from "./stack.mjs";

const command = process.argv[2] ?? "status";

async function change() {
  const release = await lockLocalDb(console.log);
  try {
    if (command === "stop") {
      stopLocalDb();
      console.log("Stopped the local test database and deleted its data. The next test:db makes it again.");
    } else {
      setMark(prepareLocalDb({ rebuild: true }).mark);
    }
  } finally {
    release();
  }
}

if (!["status", "stop", "rebuild"].includes(command)) {
  console.error("Usage: npm run db:local -- status | stop | rebuild");
  process.exitCode = 2;
} else {
  try {
    if (command === "status") console.log(`The local test database is ${localDbStatus()}.`);
    else await change();
  } catch (error) {
    if (!(error instanceof LocalDbError || error instanceof MigrationError)) throw error;
    console.error(error.message);
    process.exitCode = 1;
  }
}
