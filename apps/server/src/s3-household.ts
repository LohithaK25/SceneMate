import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { PersistentHouseholdStore, type HouseholdState } from "./household.js";

export interface S3JsonObjectClient {
  get(bucket: string, key: string): Promise<string | null>;
  put(bucket: string, key: string, value: string): Promise<void>;
}

class AwsS3JsonObjectClient implements S3JsonObjectClient {
  constructor(private readonly client: S3Client) {}

  async get(bucket: string, key: string): Promise<string | null> {
    try {
      const response = await this.client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
      );
      if (!response.Body) throw new Error("S3 returned an empty object body.");
      return response.Body.transformToString();
    } catch (error) {
      if (
        error instanceof Error &&
        (error.name === "NoSuchKey" ||
          (("$metadata" in error &&
            typeof error.$metadata === "object" &&
            error.$metadata !== null &&
            "httpStatusCode" in error.$metadata &&
            error.$metadata.httpStatusCode === 404)))
      ) {
        return null;
      }
      throw error;
    }
  }

  async put(bucket: string, key: string, value: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ContentType: "application/json",
        ServerSideEncryption: "AES256",
        Body: value,
      }),
    );
  }
}

export class S3HouseholdStore extends PersistentHouseholdStore {
  private readonly objectClient: S3JsonObjectClient;
  private readonly client: S3Client;

  constructor(
    private readonly bucket: string,
    private readonly key: string,
    client: S3Client = new S3Client({}),
    objectClient?: S3JsonObjectClient,
  ) {
    super();
    if (!bucket.trim() || !key.trim()) {
      throw new Error("S3 household storage requires a non-empty bucket and object key.");
    }
    this.client = client;
    this.objectClient = objectClient ?? new AwsS3JsonObjectClient(client);
  }

  override close(): void {
    this.client.destroy();
  }

  protected async readRawState(): Promise<unknown | null> {
    try {
      const serialized = await this.objectClient.get(this.bucket, this.key);
      if (serialized === null) return null;
      try {
        return JSON.parse(serialized) as unknown;
      } catch (error) {
        throw new Error("S3 household state object contains invalid JSON.", { cause: error });
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("S3 household state")) throw error;
      throw new Error(
        `S3 household state read failed for s3://${this.bucket}/${this.key}.`,
        { cause: error },
      );
    }
  }

  protected async persistState(state: HouseholdState): Promise<void> {
    try {
      await this.objectClient.put(
        this.bucket,
        this.key,
        `${JSON.stringify(state, null, 2)}\n`,
      );
    } catch (error) {
      throw new Error(
        `S3 household state write failed for s3://${this.bucket}/${this.key}.`,
        { cause: error },
      );
    }
  }
}
