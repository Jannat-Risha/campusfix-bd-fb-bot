import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { JsonStore } from '../src/store.js';
import { createApp } from '../src/server.js';
import { config as baseConfig } from '../src/config.js';

function createTestContext(overrides = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-bot-test-'));
  const storePath = path.join(tmpDir, 'store.json');
  const testStore = new JsonStore(storePath);
  const testConfig = {
    ...baseConfig,
    adminPin: overrides.adminPin ?? '',
    fbVerifyToken: 'test_verify_token',
    fbAppSecret: overrides.fbAppSecret ?? 'test_app_secret',
    fbPageAccessToken: '',
    geminiApiKey: '',
    smsApiKey: '',
    telegramBotToken: ''
  };
  const app = createApp({ store: testStore, appConfig: testConfig });
  return { app, testStore, testConfig, tmpDir };
}

async function withServer(app, fn) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('1. Health check & Admin PIN protection', async () => {
  const { app } = createTestContext({ adminPin: '1234' });
  await withServer(app, async (baseUrl) => {
    const health = await fetch(`${baseUrl}/health`).then((r) => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.pageName, 'CampusFix BD');
    assert.equal(health.adminPinProtected, true);

    const unauthorized = await fetch(`${baseUrl}/api/products`);
    assert.equal(unauthorized.status, 401);

    const authorized = await fetch(`${baseUrl}/api/products`, {
      headers: { 'x-admin-pin': '1234' }
    });
    assert.equal(authorized.status, 200);
    const body = await authorized.json();
    assert.ok(body.products.length >= 4);
  });
});

test('2. Products CRUD + 1-click stock toggle + Smart Alternative suggestion', async () => {
  const { app } = createTestContext();
  await withServer(app, async (baseUrl) => {
    // Add a new product
    const addRes = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'কাস্টম মোবাইল অ্যাপ মডিউল',
        category: 'অ্যাড-অন ও সেটআপ',
        price: 12000,
        unit: 'এককালীন',
        alternativeId: 'cf-pilot-demo',
        aliases: 'mobile app, মোবাইল অ্যাপ',
        inStock: true
      })
    });
    assert.equal(addRes.status, 201);
    const { product } = await addRes.json();
    assert.equal(product.inStock, true);

    // 1-click stock OFF
    const toggleRes = await fetch(`${baseUrl}/api/products/${product.id}/toggle-stock`, {
      method: 'PATCH'
    });
    assert.equal(toggleRes.status, 200);
    const toggled = await toggleRes.json();
    assert.equal(toggled.product.inStock, false);

    // Ask bot for the out-of-stock item -> should suggest alternative (ফ্রি পাইলট ডেমো)
    const chatRes = await fetch(`${baseUrl}/api/tester/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ senderId: 'alt-tester', message: 'মোবাইল অ্যাপ লাগবে' })
    }).then((r) => r.json());

    assert.equal(chatRes.ok, true);
    assert.match(chatRes.reply, /স্টকে\/অ্যাভেইলেবল নেই|স্টকে নেই/);
    assert.match(chatRes.reply, /ফ্রি পাইলট ডেমো/);

    // Delete the added product
    const delRes = await fetch(`${baseUrl}/api/products/${product.id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
  });
});

test('3. Full Bangla/Banglish Order Flow via Live Bot Tester + Order Status Update', async () => {
  const { app } = createTestContext();
  await withServer(app, async (baseUrl) => {
    const send = async (message) =>
      fetch(`${baseUrl}/api/tester/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ senderId: 'order-user-1', message })
      }).then((r) => r.json());

    const step1 = await send('স্ট্যান্ডার্ড ইউনিভার্সিটি প্ল্যান নেব');
    assert.match(step1.reply, /নাম/);

    const step2 = await send('রিশাদ খান');
    assert.match(step2.reply, /১১ ডিজিটের মোবাইল নম্বর/);

    // Invalid phone check
    const badPhone = await send('017123');
    assert.match(badPhone.reply, /সঠিক ১১ ডিজিটের/);

    // Valid Bangla-digit phone
    const step3 = await send('০১৭১২৩৪৫৬৭৮');
    assert.match(step3.reply, /ঠিকানা/);

    const step4 = await send('ঢাকা বিশ্ববিদ্যালয়, নীলক্ষেত');
    assert.match(step4.reply, /সময়ে/);

    const step5 = await send('আগামীকাল বিকাল ৪টা');
    assert.match(step5.reply, /15000/);
    assert.match(step5.reply, /কনফার্ম/);

    const step6 = await send('কনফার্ম');
    assert.ok(step6.order, 'Order should be created and returned');
    assert.equal(step6.order.phone, '01712345678');
    assert.equal(step6.order.total, 15000);
    assert.equal(step6.notifications.sms.mode, 'safe_log');
    assert.equal(step6.notifications.telegram.mode, 'safe_log');

    // Verify order saved & update status
    const ordersRes = await fetch(`${baseUrl}/api/orders`).then((r) => r.json());
    assert.equal(ordersRes.orders.length, 1);

    const statusRes = await fetch(`${baseUrl}/api/orders/${step6.order.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'processing' })
    }).then((r) => r.json());
    assert.equal(statusRes.order.status, 'processing');
  });
});

test('4. Post Comment Auto-Reply + Private Reply & Negative/Spam Auto-Hide', async () => {
  const { app } = createTestContext();
  await withServer(app, async (baseUrl) => {
    const normalRes = await fetch(`${baseUrl}/api/tester/comment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ senderName: 'নাদিম', comment: 'দাম কত ভাই? ইনবক্স করুন' })
    }).then((r) => r.json());

    assert.equal(normalRes.action, 'reply_and_dm');
    assert.equal(normalRes.hidden, false);
    assert.ok(normalRes.publicReply.length > 5);
    assert.match(normalRes.privateReply, /CampusFix BD/);

    const spamRes = await fetch(`${baseUrl}/api/tester/comment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ senderName: 'Spammer', comment: 'একদম ভুয়া fake scam সার্ভিস' })
    }).then((r) => r.json());

    assert.equal(spamRes.action, 'hide');
    assert.equal(spamRes.hidden, true);
  });
});

test('5. Meta Webhook GET verify & POST X-Hub-Signature-256 verification', async () => {
  const { app, testConfig } = createTestContext({ fbAppSecret: 'my_secret_key' });
  await withServer(app, async (baseUrl) => {
    // GET verify
    const okVerify = await fetch(
      `${baseUrl}/webhook?hub.mode=subscribe&hub.verify_token=${testConfig.fbVerifyToken}&hub.challenge=CHALLENGE_OK`
    );
    assert.equal(okVerify.status, 200);
    assert.equal(await okVerify.text(), 'CHALLENGE_OK');

    const badVerify = await fetch(
      `${baseUrl}/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=123`
    );
    assert.equal(badVerify.status, 403);

    // POST without valid signature -> 401
    const payload = JSON.stringify({
      object: 'page',
      entry: [
        {
          messaging: [
            {
              sender: { id: 'fb-user-99' },
              message: { text: 'হ্যালো, মেনু দিন' }
            }
          ]
        }
      ]
    });

    const badSigRes = await fetch(`${baseUrl}/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': 'sha256=0000000000000000000000000000000000000000000000000000000000000000'
      },
      body: payload
    });
    assert.equal(badSigRes.status, 401);

    // POST with valid HMAC signature -> 200
    const sig = 'sha256=' + crypto.createHmac('sha256', testConfig.fbAppSecret).update(payload).digest('hex');
    const goodSigRes = await fetch(`${baseUrl}/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': sig
      },
      body: payload
    });
    assert.equal(goodSigRes.status, 200);
    const goodBody = await goodSigRes.json();
    assert.equal(goodBody.ok, true);
    assert.equal(goodBody.processed, 1);
  });
});

test('6. Settings update persists in local JSON store', async () => {
  const { app } = createTestContext();
  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deliveryCharge: 60, deliveryArea: 'ঢাকা ও সারা বাংলাদেশ' })
    }).then((r) => r.json());

    assert.equal(res.ok, true);
    assert.equal(res.settings.deliveryCharge, 60);
    assert.equal(res.settings.deliveryArea, 'ঢাকা ও সারা বাংলাদেশ');
  });
});
