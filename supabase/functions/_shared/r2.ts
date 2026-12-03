import { AwsClient } from "npm:aws4fetch@1.0.20";

const R2_ACCOUNT_ID = Deno.env.get("R2_ACCOUNT_ID")!;
const R2_BUCKET_NAME = Deno.env.get("R2_BUCKET_NAME")!;
const R2_PUBLIC_BASE_URL = Deno.env.get("R2_PUBLIC_BASE_URL")!;

const endpoint = `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;

const client = new AwsClient({
  accessKeyId: Deno.env.get("R2_ACCESS_KEY_ID")!,
  secretAccessKey: Deno.env.get("R2_SECRET_ACCESS_KEY")!,
});

export function publicUrlFor(objectKey: string): string {
  return `${R2_PUBLIC_BASE_URL}/${objectKey}`;
}

// The readable tail of an object key (`<projectId>/<uuid>-<this>`). Shared by
// r2-sign-upload and duplicate-project so a copied file's key is built exactly
// the way an uploaded one's is.
export function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-100);
}

export async function signPutUrl(objectKey: string, contentType: string): Promise<string> {
  const signed = await client.sign(
    new Request(`${endpoint}/${R2_BUCKET_NAME}/${objectKey}?X-Amz-Expires=3600`, {
      method: "PUT",
      headers: { "Content-Type": contentType },
    }),
    { aws: { signQuery: true } },
  );
  return signed.url.toString();
}

export async function headObject(objectKey: string): Promise<{ size: number; contentType: string } | null> {
  const signed = await client.sign(
    new Request(`${endpoint}/${R2_BUCKET_NAME}/${objectKey}`, { method: "HEAD" }),
    { aws: { signQuery: true } },
  );
  const res = await fetch(signed);
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`Failed to HEAD R2 object: ${res.status} ${await res.text()}`);
  }
  return {
    size: Number(res.headers.get("content-length")),
    contentType: res.headers.get("content-type") ?? "",
  };
}

// A server-side copy (S3 CopyObject): the bytes never leave R2, so duplicating
// a project's files costs one request each rather than a download and
// re-upload. Signed in headers rather than the query string, since the copy
// source travels as a header that has to be part of the signature.
export async function copyObject(sourceKey: string, destKey: string): Promise<void> {
  const encodedSource = sourceKey.split("/").map(encodeURIComponent).join("/");
  const signed = await client.sign(
    new Request(`${endpoint}/${R2_BUCKET_NAME}/${destKey}`, {
      method: "PUT",
      headers: { "x-amz-copy-source": `${R2_BUCKET_NAME}/${encodedSource}` },
    }),
  );
  const res = await fetch(signed);
  const body = await res.text();
  // S3's CopyObject can report a failure inside a 200 response body, so the
  // status alone isn't proof the copy landed.
  if (!res.ok || body.includes("<Error>")) {
    throw new Error(`Failed to copy R2 object: ${res.status} ${body}`);
  }
}

export async function deleteObject(objectKey: string): Promise<void> {
  const signed = await client.sign(
    new Request(`${endpoint}/${R2_BUCKET_NAME}/${objectKey}`, { method: "DELETE" }),
    { aws: { signQuery: true } },
  );
  const res = await fetch(signed);
  if (!res.ok && res.status !== 404) {
    throw new Error(`Failed to delete R2 object: ${res.status} ${await res.text()}`);
  }
}
