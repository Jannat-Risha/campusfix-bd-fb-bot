import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import { config, ROOT_DIR } from './config.js';
import { store as defaultStore } from './store.js';
import {
  hideComment,
  replyToComment,
  sendMessengerText,
  sendPrivateReplyToComment,
  verifyMetaSignature
} from './facebook.js';
import { handleIncomingComment, handleIncomingMessage } from './bot.js';

export function createApp({ store = defaultStore, appConfig = config } = {}) {
  const app = express();

  // Preserve raw body for Meta X-Hub-Signature-256 verification
  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        req.rawBody = buf;
      }
    })
  );

  // Privacy Policy & Data Deletion pages (required by Meta App Live Mode)
  app.get('/privacy', (_req, res) => {
    const settings = store.getSettings();
    res.type('html').send(`<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Privacy Policy — ${settings.pageName}</title>
<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 16px;line-height:1.6;color:#0f172a}h1{color:#1d4ed8}</style></head>
<body>
<h1>Privacy Policy — ${settings.pageName}</h1>
<p>Effective Date: December 2026</p>
<p>${settings.pageName} ("we", "our") operates an automated Messenger &amp; Page assistant for our official Facebook Page (${settings.pageUrl}) and portal (${settings.portalUrl}).</p>
<h2>Information We Collect</h2>
<ul>
  <li>Messages and comments you voluntarily send to our Facebook Page.</li>
  <li>Order/demo booking details you provide (name, phone number, campus/address, preferred time).</li>
</ul>
<h2>How We Use Information</h2>
<p>We use this information solely to respond to your inquiries, process demo or package bookings, and provide customer support. We do not sell your personal data to third parties.</p>
<h2>Data Deletion</h2>
<p>To request deletion of your conversation or booking data, email us at <strong>${settings.contactEmail || 'jannat091911@gmail.com'}</strong> or visit <a href="/data-deletion">/data-deletion</a>.</p>
</body></html>`);
  });

  app.get('/data-deletion', (_req, res) => {
    const settings = store.getSettings();
    res.type('html').send(`<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Data Deletion — ${settings.pageName}</title>
<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 16px;line-height:1.6;color:#0f172a}h1{color:#1d4ed8}</style></head>
<body>
<h1>User Data Deletion Instructions — ${settings.pageName}</h1>
<p>If you want your Messenger conversation history or booking records deleted from ${settings.pageName}, please email <strong>${settings.contactEmail || 'jannat091911@gmail.com'}</strong> with your Facebook name or phone number. We will remove your data within 48 hours.</p>
</body></html>`);
  });

  // Health & Status Check
  app.get('/health', (_req, res) => {
    const settings = store.getSettings();
    res.json({
      ok: true,
      service: 'campusfix-bd-fb-bot',
      pageName: settings.pageName,
      geminiEnabled: Boolean(appConfig.geminiApiKey),
      facebookConnected: Boolean(appConfig.fbPageAccessToken),
      smsEnabled: Boolean(appConfig.smsApiKey && appConfig.smsSenderId),
      telegramEnabled: Boolean(appConfig.telegramBotToken && appConfig.telegramChatId),
      adminPinProtected: Boolean(appConfig.adminPin),
      timestamp: new Date().toISOString()
    });
  });

  // Public auth status check for Admin Dashboard
  app.get('/api/auth/status', (req, res) => {
    const pinRequired = Boolean(appConfig.adminPin);
    const providedPin = String(req.headers['x-admin-pin'] || '').trim();
    const authorized = !pinRequired || providedPin === appConfig.adminPin;
    res.json({ pinRequired, authorized });
  });

  // Optional Admin PIN verification middleware for all /api/* routes (except /api/auth/status)
  app.use('/api', (req, res, next) => {
    if (req.path === '/auth/status') return next();
    if (!appConfig.adminPin) return next();
    const provided = String(req.headers['x-admin-pin'] || '').trim();
    if (provided !== appConfig.adminPin) {
      return res.status(401).json({ ok: false, error: 'অবৈধ বা অনুপস্থিত ADMIN_PIN' });
    }
    return next();
  });

  // --- Facebook / Meta Webhook ---
  app.get('/webhook', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    if (mode === 'subscribe' && token === appConfig.fbVerifyToken) {
      return res.status(200).send(String(challenge || ''));
    }
    return res.status(403).send('Forbidden: Verify token mismatch');
  });

  app.post('/webhook', async (req, res) => {
    const sigHeader = req.headers['x-hub-signature-256'];
    const check = verifyMetaSignature(req.rawBody || Buffer.from(''), sigHeader, appConfig.fbAppSecret);
    if (!check.valid) {
      return res.status(401).json({ ok: false, error: check.reason || 'Invalid signature' });
    }

    const body = req.body || {};
    console.log('[Webhook POST]', JSON.stringify({ object: body.object, entries: body.entry?.length || 0 }));
    if (body.object !== 'page') {
      return res.status(404).json({ ok: false, error: 'Unsupported webhook object' });
    }

    // Respond 200 OK quickly so Meta doesn't time out; process events safely
    const entries = Array.isArray(body.entry) ? body.entry : [];
    const results = [];

    for (const entry of entries) {
      // 1. Messenger Inbox events
      if (Array.isArray(entry.messaging)) {
        for (const event of entry.messaging) {
          if (event.message?.is_echo) continue;
          const senderId = event.sender?.id;
          const text = event.message?.text || event.postback?.title || event.postback?.payload;
          if (!senderId || !text) continue;

          console.log('[Webhook Message]', { senderId, text });
          const botRes = await handleIncomingMessage({
            senderId,
            text,
            source: 'messenger',
            store
          });
          const fbRes = await sendMessengerText(senderId, botRes.reply, appConfig.fbPageAccessToken);
          console.log('[Webhook Send Result]', { senderId, ok: fbRes.ok, status: fbRes.status, error: fbRes.data?.error });
          results.push({ type: 'message', senderId, mode: botRes.mode, orderId: botRes.order?.id || null });
        }
      }

      // 2. Page Post Comment events (feed)
      if (Array.isArray(entry.changes)) {
        for (const change of entry.changes) {
          if (change.field !== 'feed') continue;
          const val = change.value || {};
          if (val.item !== 'comment' || val.verb !== 'add') continue;
          if (val.from?.id && val.from.id === appConfig.fbPageId) continue; // Ignore own page comments

          const commentId = val.comment_id;
          const message = val.message || '';
          const senderName = val.from?.name || 'Customer';
          if (!commentId || !message) continue;

          console.log('[Webhook Comment]', { commentId, senderName, message });
          const modRes = await handleIncomingComment({
            commentId,
            text: message,
            senderName,
            store
          });

          if (modRes.action === 'hide') {
            await hideComment(commentId, appConfig.fbPageAccessToken);
          } else {
            if (modRes.publicReply) await replyToComment(commentId, modRes.publicReply, appConfig.fbPageAccessToken);
            if (modRes.privateReply) {
              await sendPrivateReplyToComment(
                commentId,
                modRes.privateReply,
                appConfig.fbPageId,
                appConfig.fbPageAccessToken
              );
            }
          }
          results.push({ type: 'comment', commentId, action: modRes.action });
        }
      }
    }

    return res.status(200).json({ ok: true, processed: results.length, results });
  });

  // --- Admin REST APIs ---

  // Dashboard summary & bootstrap
  app.get('/api/bootstrap', (_req, res) => {
    res.json({
      ok: true,
      settings: store.getSettings(),
      products: store.getProducts(),
      orders: store.getOrders(),
      logs: store.getNotificationLogs(),
      status: {
        geminiEnabled: Boolean(appConfig.geminiApiKey),
        facebookConnected: Boolean(appConfig.fbPageAccessToken),
        smsEnabled: Boolean(appConfig.smsApiKey && appConfig.smsSenderId),
        telegramEnabled: Boolean(appConfig.telegramBotToken && appConfig.telegramChatId),
        verifyToken: appConfig.fbVerifyToken
      }
    });
  });

  // Products CRUD + 1-click Stock Toggle
  app.get('/api/products', (_req, res) => {
    res.json({ ok: true, products: store.getProducts() });
  });

  app.post('/api/products', (req, res) => {
    try {
      const product = store.addProduct(req.body || {});
      res.status(201).json({ ok: true, product });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.put('/api/products/:id', (req, res) => {
    const product = store.updateProduct(req.params.id, req.body || {});
    if (!product) return res.status(404).json({ ok: false, error: 'পণ্য পাওয়া যায়নি' });
    res.json({ ok: true, product });
  });

  app.patch('/api/products/:id/toggle-stock', (req, res) => {
    const product = store.toggleProductStock(req.params.id);
    if (!product) return res.status(404).json({ ok: false, error: 'পণ্য পাওয়া যায়নি' });
    res.json({ ok: true, product });
  });

  app.delete('/api/products/:id', (req, res) => {
    const deleted = store.deleteProduct(req.params.id);
    if (!deleted) return res.status(404).json({ ok: false, error: 'পণ্য পাওয়া যায়নি' });
    res.json({ ok: true });
  });

  // Orders List & Status Update
  app.get('/api/orders', (_req, res) => {
    res.json({ ok: true, orders: store.getOrders() });
  });

  app.patch('/api/orders/:id/status', (req, res) => {
    try {
      const order = store.updateOrderStatus(req.params.id, req.body?.status);
      if (!order) return res.status(404).json({ ok: false, error: 'অর্ডার পাওয়া যায়নি' });
      res.json({ ok: true, order });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  // Settings
  app.get('/api/settings', (_req, res) => {
    res.json({ ok: true, settings: store.getSettings() });
  });

  app.put('/api/settings', (req, res) => {
    const settings = store.updateSettings(req.body || {});
    res.json({ ok: true, settings });
  });

  // Notification / Safe Logs
  app.get('/api/logs', (_req, res) => {
    res.json({ ok: true, logs: store.getNotificationLogs() });
  });

  // Live Bot Tester: Messenger Chat Simulation
  app.post('/api/tester/chat', async (req, res) => {
    const senderId = String(req.body?.senderId || 'tester-user-1').trim();
    const text = String(req.body?.message || '').trim();
    if (!text) return res.status(400).json({ ok: false, error: 'মেসেজ লিখুন' });

    const result = await handleIncomingMessage({
      senderId,
      text,
      source: 'live_tester',
      store
    });
    res.json({
      ok: true,
      senderId,
      ...result,
      conversation: store.getConversation(senderId)
    });
  });

  app.post('/api/tester/chat/reset', (req, res) => {
    const senderId = String(req.body?.senderId || 'tester-user-1').trim();
    store.resetConversation(senderId);
    res.json({ ok: true, senderId });
  });

  app.post('/api/tester/chat/pause', (req, res) => {
    const senderId = String(req.body?.senderId || 'tester-user-1').trim();
    const paused = Boolean(req.body?.paused);
    const conv = store.setConversationPaused(senderId, paused);
    res.json({ ok: true, conversation: conv });
  });

  // Live Bot Tester: Post Comment Auto-Reply & Spam Auto-Hide Simulation
  app.post('/api/tester/comment', async (req, res) => {
    const text = String(req.body?.comment || '').trim();
    const senderName = String(req.body?.senderName || 'টেস্ট ইউজার').trim();
    if (!text) return res.status(400).json({ ok: false, error: 'কমেন্ট লিখুন' });

    const result = await handleIncomingComment({
      commentId: `test-comment-${Date.now()}`,
      text,
      senderName,
      store
    });
    res.json({ ok: true, ...result });
  });

  // Serve Static Bangla Admin Dashboard
  app.use(express.static(path.join(ROOT_DIR, 'public')));

  app.get('*', (_req, res) => {
    res.sendFile(path.join(ROOT_DIR, 'public', 'index.html'));
  });

  return app;
}

const isDirectRun =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectRun) {
  const app = createApp();
  app.listen(config.port, () => {
    console.log(`CampusFix BD FB Bot & Admin Dashboard running on http://localhost:${config.port}`);
  });
}
