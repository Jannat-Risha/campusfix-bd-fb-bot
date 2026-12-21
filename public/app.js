const state = {
  pin: sessionStorage.getItem('cf_admin_pin') || '',
  settings: null,
  products: [],
  orders: [],
  logs: [],
  status: null,
  selectedCategory: 'সব',
  testerSenderId: 'web-tester-1'
};

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

async function api(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };
  if (state.pin) {
    headers['x-admin-pin'] = state.pin;
  }
  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    document.getElementById('pinOverlay').classList.remove('hidden');
    throw new Error(data.error || 'ADMIN_PIN প্রয়োজন');
  }
  if (!res.ok) {
    throw new Error(data.error || 'রিকোয়েস্ট ব্যর্থ হয়েছে');
  }
  return data;
}

function escapeHtml(str = '') {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function renderStatusPills() {
  const s = state.status || {};
  const pills = [
    { label: s.geminiEnabled ? 'Gemini AI: Live' : 'Gemini AI: টেস্ট মোড', ok: s.geminiEnabled },
    { label: s.facebookConnected ? 'Meta: Connected' : 'Meta: টেস্ট মোড', ok: s.facebookConnected },
    { label: s.smsEnabled ? 'SMS: Live' : 'SMS: Safe Log', ok: s.smsEnabled },
    { label: s.telegramEnabled ? 'Telegram: Live' : 'Telegram: Safe Log', ok: s.telegramEnabled }
  ];
  document.getElementById('statusPills').innerHTML = pills
    .map((p) => `<span class="pill ${p.ok ? 'pill-ok' : 'pill-muted'}">${escapeHtml(p.label)}</span>`)
    .join('');
}

function renderProducts() {
  const categories = ['সব', ...new Set(state.products.map((p) => p.category))];
  if (!categories.includes(state.selectedCategory)) state.selectedCategory = 'সব';

  document.getElementById('categoryFilters').innerHTML = categories
    .map(
      (cat) =>
        `<button class="chip-btn ${cat === state.selectedCategory ? 'active' : ''}" data-cat="${escapeHtml(cat)}">${escapeHtml(cat)}</button>`
    )
    .join('');

  document.querySelectorAll('#categoryFilters .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedCategory = btn.dataset.cat;
      renderProducts();
    });
  });

  const filtered =
    state.selectedCategory === 'সব'
      ? state.products
      : state.products.filter((p) => p.category === state.selectedCategory);

  const currency = state.settings?.currency || 'টাকা';

  document.getElementById('productsGrid').innerHTML = filtered
    .map((p) => {
      const alt = state.products.find((x) => x.id === p.alternativeId);
      const priceText = p.price === 0 ? 'ফ্রি' : `${p.price} ${currency}`;
      return `
        <div class="card product-card">
          <div>
            <div class="product-top">
              <div>
                <div class="product-cat">${escapeHtml(p.category)}</div>
                <div class="product-title">${escapeHtml(p.name)}</div>
              </div>
              <button class="stock-btn ${p.inStock ? 'stock-on' : 'stock-off'}" data-toggle="${escapeHtml(p.id)}">
                ${p.inStock ? 'স্টক ON' : 'স্টক OFF'}
              </button>
            </div>
            <div class="product-price">${escapeHtml(priceText)} ${p.unit ? `<span class="muted small">(${escapeHtml(p.unit)})</span>` : ''}</div>
            ${p.description ? `<p class="muted small">${escapeHtml(p.description)}</p>` : ''}
            <div class="alt-note">বিকল্প পণ্য: <strong>${alt ? escapeHtml(alt.name) : 'সেট করা নেই'}</strong></div>
          </div>
          <div class="card-actions">
            <button class="btn btn-outline btn-sm" data-edit="${escapeHtml(p.id)}">এডিট</button>
            <button class="btn btn-danger btn-sm" data-delete="${escapeHtml(p.id)}">ডিলিট</button>
          </div>
        </div>
      `;
    })
    .join('');

  document.querySelectorAll('[data-toggle]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const res = await api(`/api/products/${btn.dataset.toggle}/toggle-stock`, { method: 'PATCH' });
        const idx = state.products.findIndex((x) => x.id === res.product.id);
        if (idx !== -1) state.products[idx] = res.product;
        renderProducts();
        showToast(`${res.product.name} — ${res.product.inStock ? 'স্টক ON' : 'স্টক OFF'} করা হয়েছে`);
      } catch (e) {
        showToast(e.message);
      }
    });
  });

  document.querySelectorAll('[data-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const prod = state.products.find((x) => x.id === btn.dataset.edit);
      if (prod) openProductModal(prod);
    });
  });

  document.querySelectorAll('[data-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('এই পণ্যটি ডিলিট করতে চান?')) return;
      try {
        await api(`/api/products/${btn.dataset.delete}`, { method: 'DELETE' });
        state.products = state.products.filter((x) => x.id !== btn.dataset.delete);
        renderProducts();
        showToast('পণ্য ডিলিট করা হয়েছে');
      } catch (e) {
        showToast(e.message);
      }
    });
  });
}

function openProductModal(product = null) {
  document.getElementById('modalTitle').textContent = product ? 'পণ্য এডিট করুন' : 'নতুন পণ্য যোগ করুন';
  document.getElementById('prodId').value = product ? product.id : '';
  document.getElementById('prodName').value = product ? product.name : '';
  document.getElementById('prodCategory').value = product ? product.category : 'ক্যাম্পাস প্যাকেজ';
  document.getElementById('prodPrice').value = product ? product.price : 0;
  document.getElementById('prodUnit').value = product ? product.unit || '' : '';
  document.getElementById('prodAliases').value = product ? (product.aliases || []).join(', ') : '';
  document.getElementById('prodDesc').value = product ? product.description || '' : '';
  document.getElementById('prodInStock').checked = product ? Boolean(product.inStock) : true;

  const altSelect = document.getElementById('prodAlternative');
  altSelect.innerHTML =
    `<option value="">কোনো বিকল্প নেই</option>` +
    state.products
      .filter((p) => !product || p.id !== product.id)
      .map(
        (p) =>
          `<option value="${escapeHtml(p.id)}" ${product?.alternativeId === p.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`
      )
      .join('');

  document.getElementById('productModal').classList.remove('hidden');
}

function renderOrders() {
  document.getElementById('orderCountBadge').textContent = state.orders.length;
  const currency = state.settings?.currency || 'টাকা';

  if (state.orders.length === 0) {
    document.getElementById('ordersList').innerHTML =
      '<div class="card muted">এখনো কোনো কনফার্ম অর্ডার নেই। লাইভ বট টেস্টার থেকে একটি অর্ডার টেস্ট করে দেখুন!</div>';
  } else {
    document.getElementById('ordersList').innerHTML = state.orders
      .map(
        (o) => `
      <div class="card order-card">
        <div class="order-meta">
          <strong>#${escapeHtml(o.id)}</strong> — ${escapeHtml(o.customerName)} (${escapeHtml(o.phone)})<br/>
          <span class="muted">ঠিকানা/প্রতিষ্ঠান:</span> ${escapeHtml(o.address)} | <span class="muted">সময়:</span> ${escapeHtml(o.deliveryTime)}<br/>
          <span class="muted">আইটেম:</span> ${o.items.map((i) => `${escapeHtml(i.name)} x${i.qty}`).join(', ')}<br/>
          <strong>মোট বিল: ${o.total} ${escapeHtml(currency)}</strong> <span class="muted small">(${escapeHtml(o.source)})</span>
        </div>
        <div class="order-status-box">
          <select data-order-status="${escapeHtml(o.id)}">
            ${['pending', 'confirmed', 'processing', 'delivered', 'cancelled']
              .map((st) => `<option value="${st}" ${o.status === st ? 'selected' : ''}>${st}</option>`)
              .join('')}
          </select>
        </div>
      </div>
    `
      )
      .join('');

    document.querySelectorAll('[data-order-status]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        try {
          const res = await api(`/api/orders/${sel.dataset.orderStatus}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status: sel.value })
          });
          const idx = state.orders.findIndex((x) => x.id === res.order.id);
          if (idx !== -1) state.orders[idx] = res.order;
          showToast(`অর্ডার #${res.order.id} স্ট্যাটাস আপডেট হয়েছে`);
        } catch (e) {
          showToast(e.message);
        }
      });
    });
  }

  document.getElementById('logsList').innerHTML =
    state.logs.length === 0
      ? '<div class="muted small">এখনো কোনো নোটিফিকেশন লগ নেই।</div>'
      : state.logs
          .slice(0, 10)
          .map(
            (l) => `
        <div class="log-item">
          <strong>[${escapeHtml(l.channel)} / ${escapeHtml(l.mode)}]</strong> ${escapeHtml(l.message || '')}
        </div>`
          )
          .join('');
}

function renderSettings() {
  const s = state.settings;
  if (!s) return;
  document.getElementById('headerPageName').textContent = s.pageName;
  document.getElementById('headerTagline').textContent = s.tagline || 'বাংলা/Banglish AI অর্ডার বট ও অ্যাডমিন ড্যাশবোর্ড';

  document.getElementById('setPageName').value = s.pageName || '';
  document.getElementById('setPageUrl').value = s.pageUrl || '';
  document.getElementById('setPageId').value = s.pageId || '';
  document.getElementById('setPortalUrl').value = s.portalUrl || '';
  document.getElementById('setCategory').value = s.businessCategory || '';
  document.getElementById('setDeliveryArea').value = s.deliveryArea || '';
  document.getElementById('setDeliveryCharge').value = s.deliveryCharge || 0;
  document.getElementById('setCommentAutoReply').value = s.commentAutoReply || '';
  document.getElementById('setSpamKeywords').value = (s.spamKeywords || []).join(', ');

  document.getElementById('guideWebhookUrl').textContent = `${window.location.origin}/webhook`;
  document.getElementById('guideVerifyToken').textContent = state.status?.verifyToken || 'campusfix_bd_verify_2026';
  document.getElementById('guidePageId').textContent = s.pageId || '1546347901890482';
}

function appendChatBubble(role, text) {
  const box = document.getElementById('chatMessages');
  const div = document.createElement('div');
  div.className = `msg ${role === 'user' ? 'msg-user' : 'msg-bot'}`;
  div.textContent = text;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

async function sendTestChat(message) {
  appendChatBubble('user', message);
  try {
    const res = await api('/api/tester/chat', {
      method: 'POST',
      body: JSON.stringify({ senderId: state.testerSenderId, message })
    });
    appendChatBubble('bot', res.reply);
    if (res.order) {
      showToast(`নতুন অর্ডার #${res.order.id} কনফার্ম হয়েছে!`);
      await loadBootstrap();
    }
  } catch (e) {
    appendChatBubble('bot', `ত্রুটি: ${e.message}`);
  }
}

async function loadBootstrap() {
  const data = await api('/api/bootstrap');
  state.settings = data.settings;
  state.products = data.products;
  state.orders = data.orders;
  state.logs = data.logs;
  state.status = data.status;

  renderStatusPills();
  renderProducts();
  renderOrders();
  renderSettings();
}

async function init() {
  // Tab switching
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
    });
  });

  // PIN form
  document.getElementById('pinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    state.pin = document.getElementById('pinInput').value.trim();
    sessionStorage.setItem('cf_admin_pin', state.pin);
    try {
      await loadBootstrap();
      document.getElementById('pinOverlay').classList.add('hidden');
      document.getElementById('pinError').classList.add('hidden');
    } catch (err) {
      const errEl = document.getElementById('pinError');
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  // Product modal
  document.getElementById('openAddProductBtn').addEventListener('click', () => openProductModal(null));
  document.getElementById('closeModalBtn').addEventListener('click', () =>
    document.getElementById('productModal').classList.add('hidden')
  );
  document.getElementById('productForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('prodId').value;
    const payload = {
      name: document.getElementById('prodName').value,
      category: document.getElementById('prodCategory').value,
      price: Number(document.getElementById('prodPrice').value),
      unit: document.getElementById('prodUnit').value,
      alternativeId: document.getElementById('prodAlternative').value,
      aliases: document.getElementById('prodAliases').value,
      description: document.getElementById('prodDesc').value,
      inStock: document.getElementById('prodInStock').checked
    };
    try {
      if (id) {
        await api(`/api/products/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
        showToast('পণ্য আপডেট হয়েছে');
      } else {
        await api('/api/products', { method: 'POST', body: JSON.stringify(payload) });
        showToast('নতুন পণ্য যোগ হয়েছে');
      }
      document.getElementById('productModal').classList.add('hidden');
      await loadBootstrap();
    } catch (err) {
      showToast(err.message);
    }
  });

  // Chat tester
  document.getElementById('chatForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('chatInput');
    const msg = input.value.trim();
    if (!msg) return;
    input.value = '';
    await sendTestChat(msg);
  });

  document.querySelectorAll('.quick-chat').forEach((btn) => {
    btn.addEventListener('click', () => sendTestChat(btn.dataset.msg));
  });

  document.getElementById('resetChatBtn').addEventListener('click', async () => {
    await api('/api/tester/chat/reset', {
      method: 'POST',
      body: JSON.stringify({ senderId: state.testerSenderId })
    });
    document.getElementById('chatMessages').innerHTML =
      '<div class="msg msg-bot">চ্যাট রিসেট করা হয়েছে। নতুন করে মেসেজ পাঠান!</div>';
  });

  // Comment tester
  document.querySelectorAll('.quick-comment').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('commentInput').value = btn.dataset.comment;
    });
  });

  document.getElementById('commentForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const comment = document.getElementById('commentInput').value.trim();
    const senderName = document.getElementById('commentSender').value.trim();
    try {
      const res = await api('/api/tester/comment', {
        method: 'POST',
        body: JSON.stringify({ comment, senderName })
      });
      const box = document.getElementById('commentResult');
      box.classList.remove('hidden');
      if (res.hidden) {
        box.innerHTML = `<strong>অ্যাকশন: অটো হাইড (Hidden)</strong>\nকারণ: ${escapeHtml(res.reason)}`;
      } else {
        box.innerHTML =
          `<strong>অ্যাকশন: পাবলিক রিপ্লাই + Private Reply মেনু</strong>\n\n` +
          `<strong>পাবলিক রিপ্লাই:</strong>\n${escapeHtml(res.publicReply)}\n\n` +
          `<strong>ইনবক্স Private Reply:</strong>\n${escapeHtml(res.privateReply)}`;
      }
      await loadBootstrap();
    } catch (err) {
      showToast(err.message);
    }
  });

  // Orders refresh
  document.getElementById('refreshOrdersBtn').addEventListener('click', async () => {
    await loadBootstrap();
    showToast('তালিকা রিফ্রেশ হয়েছে');
  });

  // Settings save
  document.getElementById('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          pageName: document.getElementById('setPageName').value,
          pageUrl: document.getElementById('setPageUrl').value,
          pageId: document.getElementById('setPageId').value,
          portalUrl: document.getElementById('setPortalUrl').value,
          businessCategory: document.getElementById('setCategory').value,
          deliveryArea: document.getElementById('setDeliveryArea').value,
          deliveryCharge: Number(document.getElementById('setDeliveryCharge').value),
          commentAutoReply: document.getElementById('setCommentAutoReply').value,
          spamKeywords: document.getElementById('setSpamKeywords').value
        })
      });
      await loadBootstrap();
      showToast('সেটিংস সেভ হয়েছে');
    } catch (err) {
      showToast(err.message);
    }
  });

  // Check auth & bootstrap
  const auth = await fetch('/api/auth/status', {
    headers: state.pin ? { 'x-admin-pin': state.pin } : {}
  }).then((r) => r.json());

  if (auth.pinRequired && !auth.authorized) {
    document.getElementById('pinOverlay').classList.remove('hidden');
  } else {
    await loadBootstrap();
  }
}

init();
