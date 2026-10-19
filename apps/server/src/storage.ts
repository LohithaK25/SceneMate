import { S3Client } from "@aws-sdk/client-s3";
import { resolve } from "node:path";
import { HouseholdStore, type HouseholdStateStore } from "./household.js";
import { S3HouseholdStore } from "./s3-household.js";

export function createHouseholdStore(
  environment: NodeJS.ProcessEnv = process.env,
): HouseholdStateStore {
  const mode = environment.SCENEMATE_STORAGE ?? "local";
  if (mode === "local") {
    return new HouseholdStore(
      resolve(environment.SCENEMATE_DATA_FILE ?? "apps/server/data/household.json"),
    );
  }
  if (mode === "s3") {
    const bucket = environment.SCENEMATE_S3_BUCKET;
    if (!bucket) {
      throw new Error("SCENEMATE_S3_BUCKET is required when SCENEMATE_STORAGE=s3.");
    }
    return new S3HouseholdStore(
      bucket,
      environment.SCENEMATE_S3_KEY ?? "scenemate/household.json",
      new S3Client({
        region: environment.AWS_REGION ?? environment.AWS_DEFAULT_REGION,
      }),
    );
  }
  throw new Error(`Unsupported SCENEMATE_STORAGE mode: ${mode}`);
}
