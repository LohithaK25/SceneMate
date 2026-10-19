import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { defaultHouseholdPreferences } from "@scene-mate/shared";
import { S3HouseholdStore, type S3JsonObjectClient } from "../src/s3-household.js";
import { createHouseholdStore } from "../src/storage.js";

class MemoryS3Objects implements S3JsonObjectClient {
  readonly objects = new Map<string, string>();
  failReads = false;
  failWrites = false;

  async get(bucket: string, key: string): Promise<string | null> {
    if (this.failReads) throw new Error("AccessDenied");
    return this.objects.get(`${bucket}/${key}`) ?? null;
  }

  async put(bucket: string, key: string, value: string): Promise<void> {
    if (this.failWrites) throw new Error("AccessDenied");
    this.objects.set(`${bucket}/${key}`, value);
  }
}

test("S3 adapter reads defaults without writing, then persists state across instances", async () => {
  const objects = new MemoryS3Objects();
  const first = new S3HouseholdStore("test-bucket", "household/state.json", undefined, objects);
  assert.deepEqual(await first.getPreferences(), defaultHouseholdPreferences);
  assert.equal(objects.objects.size, 0);

  await first.updatePreferences({ maxAgeRating: "G" });
  await first.createWatchlist({ titleIds: ["paper-comet"] });
  const restarted = new S3HouseholdStore("test-bucket", "household/state.json", undefined, objects);
  assert.equal((await restarted.getPreferences()).maxAgeRating, "G");
  assert.deepEqual(await restarted.getWatchlistIds(), ["paper-comet"]);
});

test("S3 malformed data and service errors surface without success-shaped fallback", async () => {
  const malformed = new MemoryS3Objects();
  malformed.objects.set("test-bucket/state.json", "{broken");
  const malformedStore = new S3HouseholdStore("test-bucket", "state.json", undefined, malformed);
  await assert.rejects(malformedStore.getState(), /invalid JSON/);

  const unavailable = new MemoryS3Objects();
  unavailable.failReads = true;
  const unavailableStore = new S3HouseholdStore("test-bucket", "state.json", undefined, unavailable);
  await assert.rejects(unavailableStore.getPreferences(), /S3 household state read failed/);
  unavailable.failReads = false;
  unavailable.failWrites = true;
  await assert.rejects(
    unavailableStore.updatePreferences({ maxAgeRating: "G" }),
    /S3 household state write failed/,
  );
  assert.equal(unavailable.objects.size, 0);
});

test("local mode works without AWS configuration; S3 mode requires an explicit bucket", async () => {
  const directory = await mkdtemp(join(tmpdir(), "scene-mate-local-"));
  try {
    const store = createHouseholdStore({
      SCENEMATE_STORAGE: "local",
      SCENEMATE_DATA_FILE: join(directory, "state.json"),
    });
    assert.deepEqual(await store.getPreferences(), defaultHouseholdPreferences);
    assert.throws(
      () => createHouseholdStore({ SCENEMATE_STORAGE: "s3" }),
      /SCENEMATE_S3_BUCKET is required/,
    );
    assert.throws(
      () => createHouseholdStore({ SCENEMATE_STORAGE: "remote" }),
      /Unsupported SCENEMATE_STORAGE mode/,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
