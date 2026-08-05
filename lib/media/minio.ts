// MinIO (S3-compatible) storage driver. Private bucket: nothing is exposed
// publicly; the app proxies all access through /api/media/* routes.

import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import type { MediaStorage, StoredObject } from "./storage-adapter";

function required(k: string): string {
  const v = process.env[k];
  if (!v) throw new Error(`missing required env var: ${k}`);
  return v;
}

let _client: S3Client | null = null;
function client(): S3Client {
  if (!_client) {
    _client = new S3Client({
      region: required("S3_REGION"),
      endpoint: required("S3_ENDPOINT"),
      credentials: {
        accessKeyId: required("S3_ACCESS_KEY"),
        secretAccessKey: required("S3_SECRET_KEY"),
      },
      forcePathStyle: true, // required for MinIO
    });
  }
  return _client;
}

export const minioStorage: MediaStorage = {
  async put(key, body, contentType) {
    await client().send(
      new PutObjectCommand({
        Bucket: required("S3_BUCKET"),
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  },

  async get(key): Promise<StoredObject> {
    const res = await client().send(
      new GetObjectCommand({ Bucket: required("S3_BUCKET"), Key: key }),
    );
    if (!res.Body) throw new Error("empty object body");
    const src = Buffer.from(await res.Body.transformToByteArray());
    const body = new Uint8Array(new ArrayBuffer(src.byteLength));
    body.set(src);
    return { body, contentType: res.ContentType };
  },

  async delete(key) {
    await client().send(
      new DeleteObjectCommand({ Bucket: required("S3_BUCKET"), Key: key }),
    );
  },
};
