import crypto from 'node:crypto';
import { config } from './config.js';

export function verifyMetaSignature(rawBodyBuffer, signatureHeader, appSecret = config.fbAppSecret) {
  if (!appSecret) {
    // Allow webhook testing if FB_APP_SECRET is not configured yet
    return { valid: true, skipped: true };
  }
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return { valid: false, skipped: false, reason: 'Missing or malformed X-Hub-Signature-256 header' };
  }
  const receivedHex = signatureHeader.slice('sha256='.length);
  const expectedHex = crypto.createHmac('sha256', appSecret).update(rawBodyBuffer).digest('hex');

  const receivedBuf = Buffer.from(receivedHex, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (receivedBuf.length !== expectedBuf.length) {
    return { valid: false, skipped: false, reason: 'Signature length mismatch' };
  }
  const valid = crypto.timingSafeEqual(receivedBuf, expectedBuf);
  return { valid, skipped: false, reason: valid ? null : 'Invalid HMAC signature' };
}

async function graphRequest(endpoint, payload, method = 'POST', accessToken = config.fbPageAccessToken) {
  if (!accessToken) {
    console.log(`[FB SAFE LOG] ${method} ${endpoint}`, JSON.stringify(payload));
    return { ok: true, mode: 'safe_log', endpoint, payload };
  }

  const url = new URL(`https://graph.facebook.com/${config.fbGraphVersion}/${endpoint}`);
  url.searchParams.set('access_token', accessToken);

  const res = await fetch(url.toString(), {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`[FB Graph Error] ${endpoint}:`, data);
  }
  return { ok: res.ok, mode: 'live', status: res.status, data };
}

export async function sendMessengerText(recipientId, text, accessToken = config.fbPageAccessToken) {
  return graphRequest(
    'me/messages',
    {
      messaging_type: 'RESPONSE',
      recipient: { id: recipientId },
      message: { text }
    },
    'POST',
    accessToken
  );
}

export async function replyToComment(commentId, message, accessToken = config.fbPageAccessToken) {
  return graphRequest(`${commentId}/comments`, { message }, 'POST', accessToken);
}

export async function sendPrivateReplyToComment(
  commentId,
  message,
  pageId = config.fbPageId,
  accessToken = config.fbPageAccessToken
) {
  const target = pageId ? `${pageId}/messages` : 'me/messages';
  return graphRequest(
    target,
    {
      recipient: { comment_id: commentId },
      message: { text: message }
    },
    'POST',
    accessToken
  );
}

export async function hideComment(commentId, accessToken = config.fbPageAccessToken) {
  return graphRequest(`${commentId}`, { is_hidden: true }, 'POST', accessToken);
}
