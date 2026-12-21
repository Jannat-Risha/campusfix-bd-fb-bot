import { config } from './config.js';

export async function sendCustomerSms({ phone, message, store }) {
  const cleanPhone = String(phone || '').replace(/\D/g, '');
  if (!cleanPhone) {
    return { ok: false, mode: 'skipped', reason: 'No phone number provided' };
  }

  if (!config.smsApiKey || !config.smsSenderId) {
    const logEntry = {
      channel: 'sms',
      mode: 'safe_log',
      to: cleanPhone,
      message,
      status: 'logged_only'
    };
    console.log(`[SMS SAFE LOG] To: ${cleanPhone} | Message: ${message}`);
    store?.addNotificationLog(logEntry);
    return { ok: true, mode: 'safe_log', to: cleanPhone };
  }

  try {
    const url = new URL(config.smsApiUrl);
    url.searchParams.set('api_key', config.smsApiKey);
    url.searchParams.set('type', 'text');
    url.searchParams.set('number', cleanPhone.startsWith('88') ? cleanPhone : `88${cleanPhone}`);
    url.searchParams.set('senderid', config.smsSenderId);
    url.searchParams.set('message', message);

    const res = await fetch(url.toString(), { method: 'GET' });
    const body = await res.text();
    const ok = res.ok;
    store?.addNotificationLog({
      channel: 'sms',
      mode: 'live',
      to: cleanPhone,
      message,
      status: ok ? 'sent' : 'failed',
      response: body.slice(0, 200)
    });
    return { ok, mode: 'live', response: body };
  } catch (err) {
    console.error('[SMS Error]', err.message);
    store?.addNotificationLog({
      channel: 'sms',
      mode: 'live',
      to: cleanPhone,
      message,
      status: 'error',
      error: err.message
    });
    return { ok: false, mode: 'live', error: err.message };
  }
}

export async function sendTelegramAlert({ text, type = 'order', store }) {
  if (!config.telegramBotToken || !config.telegramChatId) {
    const logEntry = {
      channel: 'telegram',
      mode: 'safe_log',
      type,
      message: text,
      status: 'logged_only'
    };
    console.log(`[TELEGRAM SAFE LOG] (${type}) ${text}`);
    store?.addNotificationLog(logEntry);
    return { ok: true, mode: 'safe_log' };
  }

  try {
    const endpoint = `https://api.telegram.org/bot${config.telegramBotToken}/sendMessage`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: config.telegramChatId,
        text
      })
    });
    const body = await res.json().catch(() => ({}));
    const ok = res.ok && body.ok !== false;
    store?.addNotificationLog({
      channel: 'telegram',
      mode: 'live',
      type,
      message: text,
      status: ok ? 'sent' : 'failed',
      response: JSON.stringify(body).slice(0, 200)
    });
    return { ok, mode: 'live', response: body };
  } catch (err) {
    console.error('[Telegram Error]', err.message);
    store?.addNotificationLog({
      channel: 'telegram',
      mode: 'live',
      type,
      message: text,
      status: 'error',
      error: err.message
    });
    return { ok: false, mode: 'live', error: err.message };
  }
}

export async function notifyOrderConfirmed(order, settings, store) {
  const itemSummary = order.items.map((i) => `${i.name} x${i.qty}`).join(', ');
  const smsText = `${settings.pageName}: ধন্যবাদ ${order.customerName}! আপনার অর্ডার #${order.id} কনফার্ম হয়েছে (${itemSummary})। মোট বিল: ${order.total} ${settings.currency}। সময়: ${order.deliveryTime}।`;

  const telegramText = [
    `নতুন অর্ডার কনফার্ম হয়েছে! (${settings.pageName})`,
    `অর্ডার ID: ${order.id}`,
    `নাম: ${order.customerName}`,
    `মোবাইল: ${order.phone}`,
    `ঠিকানা/প্রতিষ্ঠান: ${order.address}`,
    `সময়: ${order.deliveryTime}`,
    `আইটেম: ${itemSummary}`,
    `মোট বিল: ${order.total} ${settings.currency}`
  ].join('\n');

  const [sms, telegram] = await Promise.all([
    sendCustomerSms({ phone: order.phone, message: smsText, store }),
    sendTelegramAlert({ text: telegramText, type: 'order', store })
  ]);

  return { sms, telegram };
}

export async function notifyHumanHandoff({ senderId, userMessage, reason, settings, store }) {
  const text = [
    `হিউম্যান হ্যান্ডঅফ অ্যালার্ট! (${settings.pageName})`,
    `কাস্টমার ID: ${senderId}`,
    `কারণ: ${reason || 'কাস্টমার সরাসরি অ্যাডমিনের সাথে কথা বলতে চাইছেন'}`,
    `শেষ মেসেজ: "${userMessage}"`
  ].join('\n');

  return sendTelegramAlert({ text, type: 'handoff', store });
}
