import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config, DEFAULT_STORE_DATA } from './config.js';

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export class JsonStore {
  constructor(filePath = config.dataFilePath) {
    this.filePath = filePath;
    this.data = this._load();
  }

  _load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw);
        return {
          settings: { ...clone(DEFAULT_STORE_DATA.settings), ...(parsed.settings || {}) },
          products: Array.isArray(parsed.products) ? parsed.products : clone(DEFAULT_STORE_DATA.products),
          orders: Array.isArray(parsed.orders) ? parsed.orders : [],
          conversations: parsed.conversations && typeof parsed.conversations === 'object' ? parsed.conversations : {},
          notificationLogs: Array.isArray(parsed.notificationLogs) ? parsed.notificationLogs : []
        };
      }
    } catch (err) {
      console.error('[Store] Failed to load JSON store, resetting to defaults:', err.message);
    }
    const fresh = clone(DEFAULT_STORE_DATA);
    this._save(fresh);
    return fresh;
  }

  _save(data = this.data) {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.filePath);
  }

  // Settings
  getSettings() {
    return clone(this.data.settings);
  }

  updateSettings(patch) {
    const allowed = [
      'pageName',
      'pageUrl',
      'pageId',
      'portalUrl',
      'architectureUrl',
      'businessCategory',
      'tagline',
      'contactEmail',
      'contactPhone',
      'deliveryArea',
      'deliveryCharge',
      'currency',
      'welcomeMessage',
      'commentAutoReply',
      'spamKeywords'
    ];
    for (const key of allowed) {
      if (patch[key] !== undefined) {
        if (key === 'deliveryCharge') {
          this.data.settings[key] = Math.max(0, Number(patch[key]) || 0);
        } else if (key === 'spamKeywords') {
          this.data.settings[key] = Array.isArray(patch[key])
            ? patch[key].map((k) => String(k).trim()).filter(Boolean)
            : String(patch[key])
                .split(',')
                .map((k) => k.trim())
                .filter(Boolean);
        } else {
          this.data.settings[key] = String(patch[key]);
        }
      }
    }
    this._save();
    return this.getSettings();
  }

  // Products / Packages
  getProducts() {
    return clone(this.data.products);
  }

  getProductById(id) {
    return this.data.products.find((p) => p.id === id) || null;
  }

  addProduct(input) {
    const id =
      (input.id && String(input.id).trim()) ||
      `item-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
    const product = {
      id,
      name: String(input.name || '').trim(),
      aliases: Array.isArray(input.aliases)
        ? input.aliases.map((a) => String(a).trim()).filter(Boolean)
        : String(input.aliases || '')
            .split(',')
            .map((a) => a.trim())
            .filter(Boolean),
      category: String(input.category || 'সাধারণ').trim(),
      price: Math.max(0, Number(input.price) || 0),
      unit: String(input.unit || 'প্যাকেজ').trim(),
      inStock: input.inStock !== undefined ? Boolean(input.inStock) : true,
      alternativeId: String(input.alternativeId || '').trim(),
      description: String(input.description || '').trim()
    };
    if (!product.name) {
      throw new Error('পণ্যের নাম দেওয়া আবশ্যক');
    }
    this.data.products.push(product);
    this._save();
    return clone(product);
  }

  updateProduct(id, patch) {
    const idx = this.data.products.findIndex((p) => p.id === id);
    if (idx === -1) return null;
    const current = this.data.products[idx];
    const updated = {
      ...current,
      name: patch.name !== undefined ? String(patch.name).trim() || current.name : current.name,
      category: patch.category !== undefined ? String(patch.category).trim() || current.category : current.category,
      price: patch.price !== undefined ? Math.max(0, Number(patch.price) || 0) : current.price,
      unit: patch.unit !== undefined ? String(patch.unit).trim() : current.unit,
      inStock: patch.inStock !== undefined ? Boolean(patch.inStock) : current.inStock,
      alternativeId: patch.alternativeId !== undefined ? String(patch.alternativeId).trim() : current.alternativeId,
      description: patch.description !== undefined ? String(patch.description).trim() : current.description,
      aliases:
        patch.aliases !== undefined
          ? Array.isArray(patch.aliases)
            ? patch.aliases.map((a) => String(a).trim()).filter(Boolean)
            : String(patch.aliases)
                .split(',')
                .map((a) => a.trim())
                .filter(Boolean)
          : current.aliases
    };
    this.data.products[idx] = updated;
    this._save();
    return clone(updated);
  }

  toggleProductStock(id) {
    const product = this.data.products.find((p) => p.id === id);
    if (!product) return null;
    product.inStock = !product.inStock;
    this._save();
    return clone(product);
  }

  deleteProduct(id) {
    const idx = this.data.products.findIndex((p) => p.id === id);
    if (idx === -1) return false;
    this.data.products.splice(idx, 1);
    for (const p of this.data.products) {
      if (p.alternativeId === id) {
        p.alternativeId = '';
      }
    }
    this._save();
    return true;
  }

  // Orders
  getOrders() {
    return clone(this.data.orders).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }

  addOrder(orderInput) {
    const orderNumber = `CF-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${String(
      this.data.orders.length + 1
    ).padStart(3, '0')}`;
    const order = {
      id: orderNumber,
      source: orderInput.source || 'messenger',
      senderId: orderInput.senderId || 'unknown',
      customerName: String(orderInput.customerName || '').trim(),
      phone: String(orderInput.phone || '').trim(),
      address: String(orderInput.address || '').trim(),
      deliveryTime: String(orderInput.deliveryTime || '').trim(),
      items: Array.isArray(orderInput.items) ? orderInput.items : [],
      subtotal: Number(orderInput.subtotal) || 0,
      deliveryCharge: Number(orderInput.deliveryCharge) || 0,
      total: Number(orderInput.total) || 0,
      status: orderInput.status || 'confirmed',
      notes: String(orderInput.notes || '').trim(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    this.data.orders.push(order);
    this._save();
    return clone(order);
  }

  updateOrderStatus(id, status) {
    const valid = ['pending', 'confirmed', 'processing', 'delivered', 'cancelled'];
    if (!valid.includes(status)) {
      throw new Error('সঠিক অর্ডার স্ট্যাটাস দিন');
    }
    const order = this.data.orders.find((o) => o.id === id);
    if (!order) return null;
    order.status = status;
    order.updatedAt = new Date().toISOString();
    this._save();
    return clone(order);
  }

  // Conversations
  getConversation(senderId) {
    if (!this.data.conversations[senderId]) {
      this.data.conversations[senderId] = {
        senderId,
        pausedForHuman: false,
        draftOrder: {
          items: [],
          customerName: '',
          phone: '',
          address: '',
          deliveryTime: ''
        },
        messages: [],
        updatedAt: new Date().toISOString()
      };
    }
    return this.data.conversations[senderId];
  }

  saveConversation(senderId, conv) {
    conv.updatedAt = new Date().toISOString();
    if (conv.messages.length > 30) {
      conv.messages = conv.messages.slice(-30);
    }
    this.data.conversations[senderId] = conv;
    this._save();
    return clone(conv);
  }

  resetConversation(senderId) {
    delete this.data.conversations[senderId];
    this._save();
  }

  setConversationPaused(senderId, paused) {
    const conv = this.getConversation(senderId);
    conv.pausedForHuman = Boolean(paused);
    return this.saveConversation(senderId, conv);
  }

  // Notification Logs (for safe log mode visibility)
  addNotificationLog(entry) {
    const record = {
      id: `log-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      timestamp: new Date().toISOString(),
      ...entry
    };
    this.data.notificationLogs.unshift(record);
    if (this.data.notificationLogs.length > 50) {
      this.data.notificationLogs = this.data.notificationLogs.slice(0, 50);
    }
    this._save();
    return record;
  }

  getNotificationLogs() {
    return clone(this.data.notificationLogs);
  }
}

export const store = new JsonStore();
