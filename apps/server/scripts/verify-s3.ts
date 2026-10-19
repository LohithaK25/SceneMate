import { randomUUID } from "node:crypto";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

async function main(): Promise<void> {
  if (!process.argv.includes("--confirm-s3-write")) {
    throw new Error(
      "Refusing to write to AWS without explicit confirmation. Re-run with --confirm-s3-write only after authorizing a temporary object write and delete.",
    );
  }
  const bucket = process.env.SCENEMATE_S3_BUCKET;
  if (!bucket) throw new Error("Set SCENEMATE_S3_BUCKET to an existing test bucket.");
  const region = process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION;
  if (!region) throw new Error("Set AWS_REGION (or AWS_DEFAULT_REGION) for the test bucket.");

  const prefix = (process.env.SCENEMATE_S3_TEST_PREFIX ?? "scenemate-integration-checks")
    .replace(/^\/+|\/+$/g, "");
  if (!prefix) throw new Error("SCENEMATE_S3_TEST_PREFIX must contain a non-empty S3 key prefix.");
  const key = `${prefix}/${randomUUID()}.json`;
  const client = new S3Client({ region });
  const payload = JSON.stringify({
    service: "SceneMate S3 verification",
    nonce: randomUUID(),
    createdAt: new Date().toISOString(),
  });
  let objectWritten = false;
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: payload,
        ContentType: "application/json",
        ServerSideEncryption: "AES256",
      }),
    );
    objectWritten = true;
    const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!response.Body) throw new Error("S3 returned no body for the verification object.");
    const actual = await response.Body.transformToString();
    if (actual !== payload) throw new Error("S3 verification read did not match the written payload.");
    console.log(`S3 read/write round trip verified for s3://${bucket}/${key}.`);
  } finally {
    if (objectWritten) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
      console.log("Temporary verification object deleted.");
    }
    client.destroy();
  }
}

main().catch((error: unknown) => {
  console.error("AWS S3 verification failed:", error);
  process.exitCode = 1;
});
