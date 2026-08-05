// Dev smoke test: real round-trip against the docker MinIO.
//   node --env-file=.env scripts/smoke-minio.mjs
import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";

const c = new S3Client({
  region: process.env.S3_REGION,
  endpoint: process.env.S3_ENDPOINT,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY,
    secretAccessKey: process.env.S3_SECRET_KEY,
  },
  forcePathStyle: true,
});
const bucket = process.env.S3_BUCKET;
const key = "media/smoke-test.txt";

await c.send(
  new PutObjectCommand({ Bucket: bucket, Key: key, Body: "hello-minio", ContentType: "text/plain" }),
);
const res = await c.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
const txt = await res.Body.transformToString();
console.log("minio roundtrip:", txt === "hello-minio" ? "OK" : "MISMATCH", JSON.stringify(txt));
