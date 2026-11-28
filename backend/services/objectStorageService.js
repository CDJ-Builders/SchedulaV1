'use strict';

const { randomUUID } = require('crypto');
const { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

const BUCKET = process.env.NEON_OBJECT_STORAGE_BUCKET || 'uploads';
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const AVATAR_REFERENCE_PREFIX = `neon-object://${BUCKET}/`;
const AVATAR_URL_TTL_SECONDS = 900;
let client;

function serviceError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function imageFormat(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return null;
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return { contentType: 'image/png', extension: 'png' };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { contentType: 'image/jpeg', extension: 'jpg' };
  }
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return { contentType: 'image/webp', extension: 'webp' };
  }
  return null;
}

function getClient() {
  const required = ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_ENDPOINT_URL_S3', 'AWS_REGION'];
  if (required.some(name => !process.env[name])) {
    throw serviceError(503, 'Neon Object Storage is not configured.');
  }
  if (!client) client = new S3Client({ forcePathStyle: true });
  return client;
}

function ownedAvatarKey(userId, reference) {
  const prefix = `${AVATAR_REFERENCE_PREFIX}users/${userId}/avatars/`;
  if (typeof reference !== 'string' || !reference.startsWith(prefix)) return null;
  const key = reference.slice(`neon-object://${BUCKET}/`.length);
  if (!key || key.includes('..') || key.includes('\\')) return null;
  return key;
}

async function putObject(key, body, contentType) {
  const s3 = getClient();
  await s3.send(new PutObjectCommand({
    Bucket: BUCKET,
    Key: key,
    Body: body,
    ContentType: contentType,
    CacheControl: 'private, no-store',
    ContentDisposition: 'inline'
  }));
}

async function readObject(key) {
  const result = await getClient().send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
  if (!result.Body) throw serviceError(502, 'Neon Object Storage returned an empty object.');
  return Buffer.from(await result.Body.transformToByteArray());
}

async function deleteObject(key) {
  await getClient().send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
}

async function uploadAvatar(userId, buffer, declaredContentType) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw serviceError(400, 'Choose an image to upload.');
  if (buffer.length > MAX_AVATAR_BYTES) throw serviceError(413, 'Profile images must be 2 MB or smaller.');
  const format = imageFormat(buffer);
  if (!format || format.contentType !== declaredContentType) {
    throw serviceError(415, 'Use a PNG, JPEG, or WebP image.');
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
    throw serviceError(400, 'Invalid account identifier.');
  }
  const key = `users/${userId}/avatars/${randomUUID()}.${format.extension}`;
  await putObject(key, buffer, format.contentType);
  return { key, reference: `${AVATAR_REFERENCE_PREFIX}${key}` };
}

async function createAvatarUrl(userId, reference) {
  const key = ownedAvatarKey(userId, reference);
  if (!key) throw serviceError(404, 'No profile image was found.');
  return getSignedUrl(getClient(), new GetObjectCommand({ Bucket: BUCKET, Key: key }), {
    expiresIn: AVATAR_URL_TTL_SECONDS
  });
}

async function deleteAvatarReference(userId, reference) {
  const key = ownedAvatarKey(userId, reference);
  if (key) await deleteObject(key);
}

module.exports = {
  AVATAR_URL_TTL_SECONDS,
  MAX_AVATAR_BYTES,
  createAvatarUrl,
  deleteObject,
  deleteAvatarReference,
  imageFormat,
  putObject,
  readObject,
  uploadAvatar
};
