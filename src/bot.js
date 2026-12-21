import { GoogleGenAI } from '@google/genai';
import { config } from './config.js';
import { notifyHumanHandoff, notifyOrderConfirmed } from './notifications.js';

const BANGLA_DIGITS = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9'
};

export function normalizeDigits(text = '') {
  return String(text).replace(/[০-৯]/g, (d) => BANGLA_DIGITS[d] || d);
}

export function extractBdPhone(text = '') {
  const normalized = normalizeDigits(text).replace(/[\s-]/g, '');
  const match = normalized.match(/(?:\+?88)?(01[3-9]\d{8})\b/);
  return match ? match[1] : null;
}

export function isNegativeOrSpamComment(text = '', spamKeywords = []) {
  const lower = String(text || '').toLowerCase();
  if (!lower.trim()) return false;
  for (const kw of spamKeywords) {
    const clean = String(kw || '').trim().toLowerCase();
    if (clean && lower.includes(clean)) {
      return true;
    }
  }
  // Common spam patterns (suspicious links, telegram/whatsapp promo spam)
  if (/(bit\.ly|tinyurl|t\.me\/|earn money|free bitcoin|inbox me for loan)/i.test(lower)) {
    return true;
  }
  return false;
}

export function formatMenuMessage(settings, products) {
  const available = products.filter((p) => p.inStock);
  const grouped = new Map();
  for (const item of available) {
    if (!grouped.has(item.category)) grouped.set(item.category, []);
    grouped.get(item.category).push(item);
  }

  const lines = [
    `আসসালামু আলাইকুম! ${settings.pageName}-এ স্বাগতম।`,
    settings.tagline ? `${settings.tagline}` : '',
    '',
    'আমাদের বর্তমান অ্যাভেইলেবল প্যাকেজ / পণ্যসমূহ:'
  ].filter((l) => l !== undefined);

  if (available.length === 0) {
    lines.push('বর্তমানে সব আইটেম স্টক আউট আছে। অনুগ্রহ করে কিছুক্ষণ পর আবার দেখুন।');
  } else {
    let idx = 1;
    for (const [category, items] of grouped.entries()) {
      lines.push(`\n[${category}]`);
      for (const item of items) {
        const priceLabel = item.price === 0 ? 'ফ্রি' : `${item.price} ${settings.currency}`;
        const unitLabel = item.unit ? ` (${item.unit})` : '';
        lines.push(`${idx}. ${item.name} — ${priceLabel}${unitLabel}`);
        idx += 1;
      }
    }
  }

  if (settings.deliveryCharge > 0) {
    lines.push(`\nসার্ভিস/ডেলিভারি চার্জ: ${settings.deliveryCharge} ${settings.currency} (${settings.deliveryArea})`);
  } else {
    lines.push(`\nসার্ভিস এলাকা: ${settings.deliveryArea}`);
  }
  if (settings.portalUrl) {
    lines.push(`পোর্টাল: ${settings.portalUrl}`);
  }
  lines.push('\nঅর্ডার বা ডেমো বুক করতে আইটেমের নাম লিখে মেসেজ করুন!');
  return lines.join('\n').trim();
}

export function findMatchingProducts(text, products) {
  const normalized = normalizeDigits(text).toLowerCase();
  const matches = [];

  for (const product of products) {
    const terms = [
      product.name.toLowerCase(),
      product.id.toLowerCase(),
      ...(product.aliases || []).map((a) => a.toLowerCase())
    ].filter((t) => t.length >= 2);

    const matched = terms.some((term) => normalized.includes(term));
    if (matched) {
      // Try to extract quantity near the match or anywhere in short message
      const qtyMatch = normalized.match(/(\d+)\s*(?:টা|টি|পিস|pcs|x|ta|ti)?/);
      let qty = 1;
      if (qtyMatch) {
        const parsed = Number(qtyMatch[1]);
        if (parsed >= 1 && parsed <= 50) {
          qty = parsed;
        }
      }
      matches.push({ product, qty });
    }
  }

  return matches;
}

export function getAlternativeProduct(product, products) {
  if (!product) return null;
  if (product.alternativeId) {
    const direct = products.find((p) => p.id === product.alternativeId && p.inStock);
    if (direct) return direct;
  }
  return products.find((p) => p.id !== product.id && p.category === product.category && p.inStock) ||
    products.find((p) => p.id !== product.id && p.inStock) ||
    null;
}

export function calculateBill(items, products, settings) {
  const resolvedItems = [];
  let subtotal = 0;

  for (const item of items) {
    const prod = products.find((p) => p.id === item.productId || p.name === item.name);
    if (!prod || !prod.inStock) continue;
    const qty = Math.max(1, Number(item.qty) || 1);
    const lineTotal = prod.price * qty;
    subtotal += lineTotal;
    resolvedItems.push({
      productId: prod.id,
      name: prod.name,
      price: prod.price,
      qty,
      lineTotal
    });
  }

  const deliveryCharge = subtotal > 0 || resolvedItems.length > 0 ? Number(settings.deliveryCharge || 0) : 0;
  const total = subtotal + deliveryCharge;
  return { items: resolvedItems, subtotal, deliveryCharge, total };
}

function detectHandoffIntent(text) {
  const lower = String(text || '').toLowerCase();
  return /(অ্যাডমিন|এডমিন|মানুষ|সরাসরি কথা|কল করুন|কমপ্লেইন|অভিযোগ|admin|human|agent|call me|complain|support person)/i.test(
    lower
  );
}

function detectGreetingOrMenuIntent(text) {
  const lower = String(text || '').toLowerCase();
  return /(হ্যালো|হাই|সালাম|আসসালামু|মেনু|দাম|কত|প্যাকেজ|কী কী আছে|কি কি আছে|hi|hello|salam|menu|price|list|package|ki ki ache)/i.test(
    lower
  );
}

function detectPlatformInfoIntent(text) {
  const lower = String(text || '').toLowerCase();
  return /(campusfix|পোর্টাল|portal|privacy|triage|tracking|architecture|কীভাবে কাজ করে|ki kore|কিভাবে কাজ)/i.test(lower);
}

function detectConfirmIntent(text) {
  const lower = String(text || '').toLowerCase().trim();
  return /^(হ্যাঁ|হ্যা|জি|জ্বী|কনফার্ম|ওকে|ঠিক আছে|yes|ok|okay|confirm|done|ha|ji|thik ache)$/i.test(lower) ||
    /(কনফার্ম করুন|অর্ডার কনফার্ম|confirm order|confirm korun)/i.test(lower);
}

function detectCancelIntent(text) {
  const lower = String(text || '').toLowerCase().trim();
  return /^(না|বাদ|বাতিল|cancel|reset|no)$/i.test(lower) || /(বাতিল করুন|cancel order)/i.test(lower);
}

function extractLabeledFields(text) {
  const result = {};
  const nameMatch = text.match(/(?:নাম|name)\s*[:：-]\s*([^\n,]+)/i);
  if (nameMatch) result.customerName = nameMatch[1].trim();

  const addrMatch = text.match(/(?:ঠিকানা|বিশ্ববিদ্যালয়|প্রতিষ্ঠান|address|university|campus)\s*[:：-]\s*([^\n]+)/i);
  if (addrMatch) result.address = addrMatch[1].trim();

  const timeMatch = text.match(/(?:সময়|ডেলিভারি সময়|time|slot|schedule)\s*[:：-]\s*([^\n,]+)/i);
  if (timeMatch) result.deliveryTime = timeMatch[1].trim();

  const phone = extractBdPhone(text);
  if (phone) result.phone = phone;

  return result;
}

function getNextMissingField(draft) {
  if (!draft.items || draft.items.length === 0) return 'items';
  if (!draft.customerName) return 'customerName';
  if (!draft.phone) return 'phone';
  if (!draft.address) return 'address';
  if (!draft.deliveryTime) return 'deliveryTime';
  return null;
}

function buildOrderSummaryText(draft, bill, settings) {
  const itemLines = bill.items
    .map((i) => `• ${i.name} x${i.qty} = ${i.lineTotal} ${settings.currency}`)
    .join('\n');

  return [
    'আপনার অর্ডার/বুকিং সারসংক্ষেপ:',
    itemLines,
    `সাবটোটাল: ${bill.subtotal} ${settings.currency}`,
    `চার্জ: ${bill.deliveryCharge} ${settings.currency}`,
    `মোট বিল: ${bill.total} ${settings.currency}`,
    `নাম: ${draft.customerName}`,
    `মোবাইল: ${draft.phone}`,
    `ঠিকানা/বিশ্ববিদ্যালয়: ${draft.address}`,
    `সময়: ${draft.deliveryTime}`,
    '',
    'সব ঠিক থাকলে "কনফার্ম" বা "হ্যাঁ" লিখে পাঠান, আর বাতিল করতে "বাতিল" লিখুন।'
  ].join('\n');
}

async function tryGeminiReply({ userMessage, conv, settings, products }) {
  if (!config.geminiApiKey) return null;

  try {
    const ai = new GoogleGenAI({ apiKey: config.geminiApiKey });
    const catalogSummary = products.map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      price: p.price,
      unit: p.unit,
      inStock: p.inStock,
      alternativeId: p.alternativeId || null
    }));

    const historyText = conv.messages
      .slice(-8)
      .map((m) => `${m.role === 'user' ? 'Customer' : 'Bot'}: ${m.text}`)
      .join('\n');

    const systemPrompt = `You are the friendly Bangla/Banglish AI assistant for "${settings.pageName}" (${settings.businessCategory}).
Tagline: ${settings.tagline}
Portal: ${settings.portalUrl}
Service Area: ${settings.deliveryArea}
Delivery/Setup Charge: ${settings.deliveryCharge} ${settings.currency}

Current Catalog (JSON):
${JSON.stringify(catalogSummary)}

Current Draft Order (JSON):
${JSON.stringify(conv.draftOrder)}

Rules:
1. Reply naturally in Bangla (matching customer's Bangla/Banglish tone), concise and helpful.
2. If the customer asks for an item with inStock=false, politely inform them it is currently unavailable and suggest its alternativeId item.
3. To confirm an order/booking, collect: items (in-stock), customerName, 11-digit BD phone (01XXXXXXXXX), address/university, and deliveryTime.
4. NEVER invent prices or calculate wrong totals; our backend calculates final totals.
5. Return ONLY valid JSON with this exact schema:
{
  "reply": "Bangla/Banglish reply to customer",
  "handoff": false,
  "confirmOrder": false,
  "extracted": {
    "productIds": [],
    "customerName": "",
    "phone": "",
    "address": "",
    "deliveryTime": ""
  }
}`;

    const response = await ai.models.generateContent({
      model: config.geminiModel,
      contents: `Recent conversation:\n${historyText}\n\nLatest customer message: ${userMessage}`,
      config: {
        systemInstruction: systemPrompt,
        responseMimeType: 'application/json',
        temperature: 0.3
      }
    });

    const rawText = response.text?.trim();
    if (!rawText) return null;
    const parsed = JSON.parse(rawText);
    return parsed;
  } catch (err) {
    console.error('[Gemini Fallback]', err.message);
    return null;
  }
}

export async function handleIncomingComment({ commentId, text, senderName, store }) {
  const settings = store.getSettings();
  const products = store.getProducts();

  if (isNegativeOrSpamComment(text, settings.spamKeywords)) {
    store.addNotificationLog({
      channel: 'comment_moderation',
      mode: config.fbPageAccessToken ? 'live' : 'safe_log',
      commentId,
      senderName: senderName || 'User',
      message: text,
      status: 'hidden_spam_or_negative'
    });
    return {
      action: 'hide',
      hidden: true,
      publicReply: null,
      privateReply: null,
      reason: 'নেগেটিভ বা স্প্যাম কমেন্ট শনাক্ত হওয়ায় অটো হাইড করা হয়েছে।'
    };
  }

  const publicReply = settings.commentAutoReply;
  const privateReply = formatMenuMessage(settings, products);

  return {
    action: 'reply_and_dm',
    hidden: false,
    publicReply,
    privateReply,
    reason: 'পাবলিক রিপ্লাই ও ইনবক্সে Private Reply মেনু পাঠানো হয়েছে।'
  };
}

export async function handleIncomingMessage({ senderId, text, source = 'messenger', store }) {
  const userMessage = String(text || '').trim();
  const settings = store.getSettings();
  const products = store.getProducts();
  const conv = store.getConversation(senderId);

  if (!userMessage) {
    return { reply: formatMenuMessage(settings, products), mode: 'fallback', order: null, handoff: false };
  }

  // Allow user to resume bot if they explicitly ask for menu
  if (conv.pausedForHuman) {
    if (/(মেনু|menu|বট চালু|bot start)/i.test(userMessage)) {
      conv.pausedForHuman = false;
    } else {
      conv.messages.push({ role: 'user', text: userMessage, at: new Date().toISOString() });
      store.saveConversation(senderId, conv);
      return {
        reply: 'আমাদের একজন প্রতিনিধি শীঘ্রই আপনাকে রিপ্লাই দেবেন। বটের মেনু দেখতে "মেনু" লিখুন।',
        mode: 'paused_for_human',
        order: null,
        handoff: true
      };
    }
  }

  conv.messages.push({ role: 'user', text: userMessage, at: new Date().toISOString() });

  // 1. Human Handoff Check
  if (detectHandoffIntent(userMessage)) {
    conv.pausedForHuman = true;
    const reply =
      'অবশ্যই! আমি আপনার মেসেজটি আমাদের অ্যাডমিন টিমের কাছে ফরওয়ার্ড করে দিয়েছি। একজন প্রতিনিধি শীঘ্রই আপনার সাথে যোগাযোগ করবেন।';
    conv.messages.push({ role: 'bot', text: reply, at: new Date().toISOString() });
    store.saveConversation(senderId, conv);
    await notifyHumanHandoff({
      senderId,
      userMessage,
      reason: 'কাস্টমার সরাসরি অ্যাডমিনের সাথে কথা বলতে চেয়েছেন',
      settings,
      store
    });
    return { reply, mode: 'handoff', order: null, handoff: true };
  }

  // 2. Cancel / Reset draft order
  if (detectCancelIntent(userMessage) && conv.draftOrder.items.length > 0) {
    conv.draftOrder = { items: [], customerName: '', phone: '', address: '', deliveryTime: '' };
    conv.awaitingField = null;
    const reply = 'আপনার বর্তমান অর্ডার ড্রাফট বাতিল করা হয়েছে। নতুন করে দেখতে "মেনু" লিখুন।';
    conv.messages.push({ role: 'bot', text: reply, at: new Date().toISOString() });
    store.saveConversation(senderId, conv);
    return { reply, mode: 'deterministic', order: null, handoff: false };
  }

  // 3. Deterministic extraction first (always reliable!)
  const labeled = extractLabeledFields(userMessage);
  if (labeled.customerName) conv.draftOrder.customerName = labeled.customerName;
  if (labeled.phone) conv.draftOrder.phone = labeled.phone;
  if (labeled.address) conv.draftOrder.address = labeled.address;
  if (labeled.deliveryTime) conv.draftOrder.deliveryTime = labeled.deliveryTime;

  const matchedProducts = findMatchingProducts(userMessage, products);
  const outOfStockMessages = [];

  for (const { product, qty } of matchedProducts) {
    if (!product.inStock) {
      const alt = getAlternativeProduct(product, products);
      if (alt) {
        const altPrice = alt.price === 0 ? 'ফ্রি' : `${alt.price} ${settings.currency}`;
        outOfStockMessages.push(
          `দুঃখিত, "${product.name}" বর্তমানে স্টকে/অ্যাভেইলেবল নেই। এর বিকল্প হিসেবে "${alt.name}" (${altPrice}) নিতে পারেন—নিতে চাইলে নামটি লিখে জানান!`
        );
      } else {
        outOfStockMessages.push(`দুঃখিত, "${product.name}" বর্তমানে স্টকে নেই।`);
      }
    } else {
      const existing = conv.draftOrder.items.find((i) => i.productId === product.id);
      if (existing) {
        existing.qty = qty;
      } else {
        conv.draftOrder.items.push({ productId: product.id, name: product.name, qty });
      }
    }
  }

  // Handle direct answer to previously asked slot (when user sends plain text like "রিশাদ" or "ঢাকা বিশ্ববিদ্যালয়")
  if (matchedProducts.length === 0 && !detectGreetingOrMenuIntent(userMessage) && !detectConfirmIntent(userMessage)) {
    const missingBefore = conv.awaitingField || getNextMissingField(conv.draftOrder);
    if (missingBefore === 'customerName' && !conv.draftOrder.customerName && !extractBdPhone(userMessage)) {
      if (userMessage.length >= 2 && userMessage.length <= 60) {
        conv.draftOrder.customerName = userMessage;
      }
    } else if (missingBefore === 'phone' && !conv.draftOrder.phone) {
      const phone = extractBdPhone(userMessage);
      if (phone) {
        conv.draftOrder.phone = phone;
      } else {
        const reply = 'অনুগ্রহ করে সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 01712345678)।';
        conv.messages.push({ role: 'bot', text: reply, at: new Date().toISOString() });
        store.saveConversation(senderId, conv);
        return { reply, mode: 'validation', order: null, handoff: false };
      }
    } else if (missingBefore === 'address' && !conv.draftOrder.address) {
      if (userMessage.length >= 3) {
        conv.draftOrder.address = userMessage;
      }
    } else if (missingBefore === 'deliveryTime' && !conv.draftOrder.deliveryTime) {
      if (userMessage.length >= 2) {
        conv.draftOrder.deliveryTime = userMessage;
      }
    }
  }

  // If out-of-stock item was requested and no valid items added
  if (outOfStockMessages.length > 0 && conv.draftOrder.items.length === 0) {
    const reply = outOfStockMessages.join('\n');
    conv.messages.push({ role: 'bot', text: reply, at: new Date().toISOString() });
    store.saveConversation(senderId, conv);
    return { reply, mode: 'stock_alternative', order: null, handoff: false };
  }

  // 4. Try Gemini AI if API key is present
  const aiResult = await tryGeminiReply({ userMessage, conv, settings, products });
  if (aiResult) {
    if (aiResult.handoff) {
      conv.pausedForHuman = true;
      await notifyHumanHandoff({
        senderId,
        userMessage,
        reason: 'AI হিউম্যান হ্যান্ডঅফ সাজেস্ট করেছে',
        settings,
        store
      });
    }
    const ext = aiResult.extracted || {};
    if (ext.customerName && !conv.draftOrder.customerName) conv.draftOrder.customerName = String(ext.customerName).trim();
    if (ext.phone && !conv.draftOrder.phone) {
      const validPhone = extractBdPhone(ext.phone);
      if (validPhone) conv.draftOrder.phone = validPhone;
    }
    if (ext.address && !conv.draftOrder.address) conv.draftOrder.address = String(ext.address).trim();
    if (ext.deliveryTime && !conv.draftOrder.deliveryTime) conv.draftOrder.deliveryTime = String(ext.deliveryTime).trim();
    if (Array.isArray(ext.productIds)) {
      for (const pid of ext.productIds) {
        const prod = products.find((p) => p.id === pid && p.inStock);
        if (prod && !conv.draftOrder.items.some((i) => i.productId === prod.id)) {
          conv.draftOrder.items.push({ productId: prod.id, name: prod.name, qty: 1 });
        }
      }
    }
  }

  // 5. Check if ready to confirm order
  const nextMissing = getNextMissingField(conv.draftOrder);
  const bill = calculateBill(conv.draftOrder.items, products, settings);

  if (!nextMissing && (detectConfirmIntent(userMessage) || aiResult?.confirmOrder)) {
    const savedOrder = store.addOrder({
      source,
      senderId,
      customerName: conv.draftOrder.customerName,
      phone: conv.draftOrder.phone,
      address: conv.draftOrder.address,
      deliveryTime: conv.draftOrder.deliveryTime,
      items: bill.items,
      subtotal: bill.subtotal,
      deliveryCharge: bill.deliveryCharge,
      total: bill.total,
      status: 'confirmed'
    });

    const notifications = await notifyOrderConfirmed(savedOrder, settings, store);

    conv.draftOrder = { items: [], customerName: '', phone: '', address: '', deliveryTime: '' };
    conv.awaitingField = null;

    const reply = [
      `অভিনন্দন ${savedOrder.customerName}! আপনার অর্ডার/বুকিং কনফার্ম হয়েছে।`,
      `অর্ডার ID: ${savedOrder.id}`,
      `আইটেম: ${savedOrder.items.map((i) => `${i.name} x${i.qty}`).join(', ')}`,
      `মোট বিল: ${savedOrder.total} ${settings.currency}`,
      `মোবাইল: ${savedOrder.phone}`,
      `ঠিকানা/প্রতিষ্ঠান: ${savedOrder.address}`,
      `সময়: ${savedOrder.deliveryTime}`,
      'আপনার মোবাইলে কনফার্মেশন SMS পাঠানো হয়েছে। ধন্যবাদ!'
    ].join('\n');

    conv.messages.push({ role: 'bot', text: reply, at: new Date().toISOString() });
    store.saveConversation(senderId, conv);
    return {
      reply,
      mode: aiResult ? 'gemini_confirmed' : 'order_confirmed',
      order: savedOrder,
      notifications,
      handoff: false
    };
  }

  // If all fields are collected, show deterministic summary and ask for confirmation
  if (!nextMissing) {
    conv.awaitingField = 'confirm';
    const reply = buildOrderSummaryText(conv.draftOrder, bill, settings);
    conv.messages.push({ role: 'bot', text: reply, at: new Date().toISOString() });
    store.saveConversation(senderId, conv);
    return { reply, mode: aiResult ? 'gemini_summary' : 'order_summary', order: null, handoff: false };
  }

  // If Gemini gave a good reply, use it (with any out-of-stock note prepended)
  if (aiResult?.reply) {
    conv.awaitingField = nextMissing;
    const reply = outOfStockMessages.length ? `${outOfStockMessages.join('\n')}\n\n${aiResult.reply}` : aiResult.reply;
    conv.messages.push({ role: 'bot', text: reply, at: new Date().toISOString() });
    store.saveConversation(senderId, conv);
    return { reply, mode: 'gemini', order: null, handoff: Boolean(aiResult.handoff) };
  }

  // 6. Smart Offline / Fallback Bangla-Banglish responses (works without Gemini API key!)
  let reply = '';

  if (conv.draftOrder.items.length > 0) {
    conv.awaitingField = nextMissing;
    const prefix = outOfStockMessages.length ? `${outOfStockMessages.join('\n')}\n\n` : '';
    const itemLabel = bill.items.map((i) => `${i.name} x${i.qty}`).join(', ');

    if (nextMissing === 'customerName') {
      reply = `${prefix}দারুণ! "${itemLabel}" সিলেক্ট করা হয়েছে (মোট: ${bill.total} ${settings.currency})।\nঅর্ডার/বুকিং কনফার্ম করতে অনুগ্রহ করে আপনার **নাম** লিখুন:`;
    } else if (nextMissing === 'phone') {
      reply = `${prefix}ধন্যবাদ ${conv.draftOrder.customerName}! এখন আপনার **১১ ডিজিটের মোবাইল নম্বর** দিন (যেমন: 017XXXXXXXX):`;
    } else if (nextMissing === 'address') {
      reply = `${prefix}ধন্যবাদ! এখন আপনার **ঠিকানা / বিশ্ববিদ্যালয়ের নাম** লিখুন:`;
    } else if (nextMissing === 'deliveryTime') {
      reply = `${prefix}প্রায় শেষ! আপনি কোন **সময়ে** ডেলিভারি বা ডেমো সেশন চান? (যেমন: আগামীকাল বিকাল ৪টা):`;
    }
  } else if (detectPlatformInfoIntent(userMessage)) {
    reply = [
      `${settings.pageName} হলো বাংলাদেশের বিশ্ববিদ্যালয়গুলোর জন্য একটি Privacy-focused Smart Campus Problem Management Platform।`,
      'মূল ফিচারসমূহ:',
      '• Anonymous ও Confidential রিপোর্টিং (Privacy)',
      '• AI Triage ও স্মার্ট ডিপার্টমেন্ট রাউটিং',
      '• Live Tracking ও Role-based Access (Student, Dept, Admin)',
      `• পোর্টাল: ${settings.portalUrl}`,
      '',
      'ফ্রি পাইলট ডেমো বা প্যাকেজ দেখতে "মেনু" লিখুন অথবা সরাসরি প্যাকেজের নাম বলুন!'
    ].join('\n');
  } else if (detectGreetingOrMenuIntent(userMessage)) {
    reply = formatMenuMessage(settings, products);
  } else {
    reply = [
      `আসসালামু আলাইকুম! ${settings.pageName}-এ মেসেজ করার জন্য ধন্যবাদ।`,
      'আমাদের প্যাকেজ ও দাম দেখতে "মেনু" লিখুন, CampusFix BD সম্পর্কে জানতে "পোর্টাল" লিখুন, অথবা সরাসরি যে প্যাকেজ/ডেমো নিতে চান তার নাম লিখুন!'
    ].join('\n');
  }

  conv.messages.push({ role: 'bot', text: reply, at: new Date().toISOString() });
  store.saveConversation(senderId, conv);
  return { reply, mode: 'smart_fallback', order: null, handoff: false };
}
