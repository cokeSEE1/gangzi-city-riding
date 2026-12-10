const STYLE_ID = 'vehicle-shop-ui-styles';

const CATEGORIES = [
  { key: 'bike', icon: '🚲', label: '自行车' },
  { key: 'ebike', icon: '🛵', label: '电瓶车' },
  { key: 'car', icon: '🚗', label: '汽车' },
];

const CSS = `
.vsu-hud{position:fixed;top:14px;left:16px;z-index:1200;display:flex;flex-direction:column;align-items:flex-start;gap:8px;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;user-select:none;pointer-events:none;color:#f8fafc}
.vsu-row{display:flex;align-items:center;gap:10px;pointer-events:auto}
.vsu-glass{background:rgba(15,23,42,.72);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);border:1px solid rgba(255,255,255,.16);box-shadow:0 8px 26px rgba(0,0,0,.32)}
.vsu-wallet{position:relative;display:flex;align-items:center;gap:6px;padding:8px 14px;border-radius:999px;font-size:15px;font-weight:700;font-variant-numeric:tabular-nums;letter-spacing:.2px;transition:transform .18s ease,border-color .2s ease}
.vsu-wallet.bump{transform:scale(1.06);border-color:rgba(250,204,21,.55)}
.vsu-wallet-val{color:#fde047;text-shadow:0 0 12px rgba(250,204,21,.3)}
.vsu-delta-layer{position:absolute;left:50%;top:0;width:0;height:0;overflow:visible;pointer-events:none}
.vsu-delta{position:absolute;left:0;top:-6px;transform:translateX(-50%);white-space:nowrap;font-size:14px;font-weight:800;text-shadow:0 2px 8px rgba(0,0,0,.65);animation:vsu-float 1.25s cubic-bezier(.16,1,.3,1) forwards}
.vsu-delta.pos{color:#34d399}
.vsu-delta.neg{color:#fb7185}
@keyframes vsu-float{0%{opacity:0;transform:translate(-50%,6px) scale(.85)}18%{opacity:1;transform:translate(-50%,-8px) scale(1.06)}100%{opacity:0;transform:translate(-50%,-36px) scale(.96)}}
.vsu-shop-btn{position:relative;display:inline-flex;align-items:center;gap:6px;padding:8px 15px;border-radius:999px;border:1px solid rgba(251,191,36,.42);background:linear-gradient(135deg,rgba(245,158,11,.88),rgba(234,88,12,.88));color:#fff;font-size:14px;font-weight:700;cursor:pointer;box-shadow:0 6px 20px rgba(234,88,12,.35);transition:transform .15s ease,filter .15s ease}
.vsu-shop-btn:hover{transform:translateY(-1px);filter:brightness(1.08)}
.vsu-shop-btn:active{transform:translateY(0) scale(.97)}
.vsu-dot{position:absolute;top:-3px;right:-3px;width:11px;height:11px;border-radius:50%;background:#ef4444;border:2px solid #fff;box-shadow:0 0 0 0 rgba(239,68,68,.75);display:none;animation:vsu-pulse 1.5s infinite}
.vsu-dot.show{display:block}
@keyframes vsu-pulse{0%{box-shadow:0 0 0 0 rgba(239,68,68,.75)}70%{box-shadow:0 0 0 9px rgba(239,68,68,0)}100%{box-shadow:0 0 0 0 rgba(239,68,68,0)}}
.vsu-rental{display:none;align-items:center;gap:6px;padding:6px 13px;border-radius:999px;font-size:12.5px;font-weight:600;color:#fef3c7;border-color:rgba(251,191,36,.35);background:rgba(30,27,16,.76);pointer-events:auto;transition:all .25s ease}
.vsu-rental.show{display:inline-flex}
.vsu-rental.capped{color:#fef08a;background:linear-gradient(135deg,rgba(161,98,7,.85),rgba(202,138,4,.78));border-color:rgba(253,224,71,.75);box-shadow:0 0 18px rgba(250,204,21,.35)}
.vsu-mask{position:fixed;inset:0;z-index:1300;display:flex;align-items:center;justify-content:center;background:rgba(6,10,20,.64);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);opacity:0;pointer-events:none;transition:opacity .2s ease;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;color:#f8fafc}
.vsu-mask.open{opacity:1;pointer-events:auto}
.vsu-modal{width:min(940px,94vw);max-height:86vh;display:flex;flex-direction:column;border-radius:20px;overflow:hidden;background:linear-gradient(160deg,rgba(19,28,48,.9),rgba(11,17,32,.92));border:1px solid rgba(255,255,255,.16);box-shadow:0 24px 64px rgba(0,0,0,.55);transform:translateY(12px) scale(.97);transition:transform .22s cubic-bezier(.16,1,.3,1)}
.vsu-mask.open .vsu-modal{transform:translateY(0) scale(1)}
.vsu-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 22px;border-bottom:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.03)}
.vsu-title{font-size:20px;font-weight:800;letter-spacing:.4px;display:flex;align-items:center;gap:8px}
.vsu-head-r{display:flex;align-items:center;gap:12px}
.vsu-head-bal{padding:6px 13px;border-radius:999px;background:rgba(250,204,21,.14);border:1px solid rgba(250,204,21,.35);color:#fde047;font-size:14px;font-weight:800;font-variant-numeric:tabular-nums}
.vsu-close{width:34px;height:34px;border-radius:50%;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.08);color:#e2e8f0;font-size:16px;cursor:pointer;display:grid;place-items:center;transition:background .15s,transform .15s}
.vsu-close:hover{background:rgba(248,113,113,.28);color:#fff;transform:rotate(90deg)}
.vsu-tip{margin:12px 22px 0;padding:10px 14px;border-radius:12px;background:rgba(251,191,36,.12);border:1px solid rgba(251,191,36,.28);color:#fef3c7;font-size:13px;line-height:1.45}
.vsu-tabs{display:flex;gap:10px;padding:14px 22px 10px;flex-wrap:wrap}
.vsu-tab{padding:8px 16px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#cbd5e1;font-size:13.5px;font-weight:700;cursor:pointer;transition:all .16s ease}
.vsu-tab:hover{background:rgba(255,255,255,.12);color:#fff}
.vsu-tab.active{background:linear-gradient(135deg,#38bdf8,#6366f1);border-color:transparent;color:#fff;box-shadow:0 6px 18px rgba(99,102,241,.38)}
.vsu-body{padding:6px 22px 22px;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(256px,1fr));gap:14px;scrollbar-width:thin;scrollbar-color:rgba(148,163,184,.35) transparent}
.vsu-card{display:flex;flex-direction:column;gap:10px;padding:15px;border-radius:16px;background:rgba(255,255,255,.055);border:1px solid rgba(255,255,255,.11);transition:transform .16s ease,border-color .16s ease,background .16s ease}
.vsu-card:hover{transform:translateY(-2px);border-color:rgba(255,255,255,.24);background:rgba(255,255,255,.08)}
.vsu-card.equipped{border-color:rgba(52,211,153,.55);box-shadow:0 0 0 1px rgba(52,211,153,.22) inset}
.vsu-card-top{display:flex;align-items:center;gap:11px}
.vsu-swatch{width:42px;height:42px;border-radius:12px;flex-shrink:0;border:2px solid rgba(255,255,255,.28);box-shadow:0 4px 12px rgba(0,0,0,.3);display:grid;place-items:center;font-size:20px}
.vsu-meta{min-width:0;flex:1}
.vsu-name-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.vsu-name{font-size:15.5px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vsu-tag{padding:2px 7px;border-radius:6px;font-size:11px;font-weight:700;background:rgba(56,189,248,.18);border:1px solid rgba(56,189,248,.34);color:#7dd3fc}
.vsu-desc{font-size:12.5px;color:#94a3b8;line-height:1.4;min-height:34px}
.vsu-stats{display:flex;flex-direction:column;gap:6px;margin:2px 0}
.vsu-stat{display:grid;grid-template-columns:34px 1fr 28px;align-items:center;gap:8px;font-size:11.5px;color:#cbd5e1}
.vsu-bar{height:7px;border-radius:999px;background:rgba(255,255,255,.1);overflow:hidden}
.vsu-fill{height:100%;border-radius:999px;transition:width .25s ease}
.vsu-fill.spd{background:linear-gradient(90deg,#38bdf8,#6366f1)}
.vsu-fill.acc{background:linear-gradient(90deg,#fbbf24,#f97316)}
.vsu-fill.hdl{background:linear-gradient(90deg,#34d399,#14b8a6)}
.vsu-foot{margin-top:auto;padding-top:8px;border-top:1px solid rgba(255,255,255,.08);display:flex;align-items:center;justify-content:space-between;gap:10px}
.vsu-price{font-size:16px;font-weight:800;color:#fde047;font-variant-numeric:tabular-nums}
.vsu-btn{padding:8px 13px;border-radius:10px;border:none;font-size:12.5px;font-weight:800;cursor:pointer;white-space:nowrap;transition:transform .14s,filter .14s}
.vsu-btn:active:not(:disabled){transform:scale(.96)}
.vsu-btn.buy{background:linear-gradient(135deg,#f59e0b,#ec4899);color:#fff;box-shadow:0 5px 15px rgba(236,72,153,.32)}
.vsu-btn.buy:hover{filter:brightness(1.08)}
.vsu-btn.poor{background:rgba(148,163,184,.18);color:#94a3b8;border:1px solid rgba(148,163,184,.2);cursor:not-allowed}
.vsu-btn.equip{background:linear-gradient(135deg,#06b6d4,#10b981);color:#fff;box-shadow:0 5px 14px rgba(16,185,129,.28)}
.vsu-btn.equip:hover{filter:brightness(1.08)}
.vsu-btn.active{background:rgba(16,185,129,.18);color:#34d399;border:1px solid rgba(52,211,153,.45);cursor:default}
.vsu-empty{grid-column:1/-1;text-align:center;padding:36px 0;color:#94a3b8;font-size:14px}
`;

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const fmtMoney = (n) => {
  const v = Number.isFinite(n) ? n : 0;
  return Number.isInteger(Math.round(v * 10) / 10) ? String(Math.round(v)) : v.toFixed(1);
};

const normCat = (raw) => {
  const k = String(raw || '').toLowerCase();
  if (k === 'bike' || k === 'bicycle' || k.includes('自行')) return 'bike';
  if (k === 'ebike' || k === 'e-bike' || k === 'scooter' || k === 'electric' || k === 'moped' || k.includes('电')) return 'ebike';
  if (k === 'car' || k === 'auto' || k === 'automobile' || k.includes('汽')) return 'car';
  return 'bike';
};

const statPct = (v, keys) => {
  const src = v.stats || v;
  let val;
  for (const k of keys) {
    if (src[k] != null) { val = Number(src[k]); break; }
    if (v[k] != null) { val = Number(v[k]); break; }
  }
  if (!Number.isFinite(val)) return 50;
  if (val > 0 && val <= 1) val *= 100;
  else if (val > 1 && val <= 10) val *= 10;
  return Math.max(5, Math.min(100, Math.round(val)));
};

export class VehicleShopUI {
  constructor({ economy, catalog, onBuy, onEquip, onToggle } = {}) {
    this.economy = economy || null;
    this.onBuy = onBuy || null;
    this.onEquip = onEquip || null;
    this.onToggle = onToggle || null;
    this._catalog = this._normalizeCatalog(catalog);
    this._open = false;
    this._activeCat = 'bike';
    this._dirty = true;
    this._bumpTimer = null;

    this._state = {
      balance: Number(economy?.balance ?? 20),
      rental: null,
      ownedSet: new Set(),
      equippedId: null,
      affordableCount: 0,
    };
    this._cache = { balStr: '', dot: null, rentalKey: '', modalKey: '' };

    this._injectStyles();
    this._buildDOM();
    this._bindEvents();
    this.update({
      balance: this._state.balance,
      rental: economy?.rental ?? null,
      ownedIds: economy?.ownedIds ?? [],
      equippedId: economy?.equippedId ?? null,
      affordableCount: economy?.affordableCount ?? 0,
    });
  }

  _normalizeCatalog(catalog) {
    let list = [];
    if (typeof catalog === 'function') list = catalog() || [];
    else if (Array.isArray(catalog)) list = catalog;
    else if (catalog && Array.isArray(catalog.vehicles)) list = catalog.vehicles;
    else if (catalog && typeof catalog === 'object') {
      for (const [k, arr] of Object.entries(catalog)) {
        if (Array.isArray(arr)) arr.forEach((v) => list.push({ category: k, ...v }));
      }
    }
    return list.map((v, i) => ({
      ...v,
      id: v.id ?? `veh_${i}`,
      category: normCat(v.category ?? v.type),
      price: Number(v.price ?? 0),
    }));
  }

  _injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const el = document.createElement('style');
    el.id = STYLE_ID;
    el.textContent = CSS;
    document.head.appendChild(el);
  }

  _buildDOM() {
    const hud = document.createElement('div');
    hud.className = 'vsu-hud';
    hud.innerHTML = `
      <div class="vsu-row">
        <div class="vsu-wallet vsu-glass">
          <span>💰</span><span class="vsu-wallet-val">¥20.0</span>
          <div class="vsu-delta-layer"></div>
        </div>
        <button type="button" class="vsu-shop-btn">
          <span>🏪 车行 (B)</span>
          <span class="vsu-dot" title="有新车可买！"></span>
        </button>
      </div>
      <div class="vsu-rental vsu-glass"></div>
    `;

    const mask = document.createElement('div');
    mask.className = 'vsu-mask';
    mask.innerHTML = `
      <div class="vsu-modal" role="dialog" aria-modal="true" aria-label="刚子超级车行">
        <div class="vsu-head">
          <div class="vsu-title">🏪 刚子超级车行</div>
          <div class="vsu-head-r">
            <div class="vsu-head-bal">💰 ¥20.0</div>
            <button type="button" class="vsu-close" aria-label="关闭">✕</button>
          </div>
        </div>
        <div class="vsu-tip">💡 刚子初期可骑路边共享单车（¥1.5/小时，¥4.5封顶）；买下自有座驾后永久免费骑行、速度飙升！</div>
        <div class="vsu-tabs"></div>
        <div class="vsu-body"></div>
      </div>
    `;

    document.body.append(hud, mask);
    this._els = {
      hud,
      mask,
      wallet: hud.querySelector('.vsu-wallet'),
      walletVal: hud.querySelector('.vsu-wallet-val'),
      deltaLayer: hud.querySelector('.vsu-delta-layer'),
      shopBtn: hud.querySelector('.vsu-shop-btn'),
      dot: hud.querySelector('.vsu-dot'),
      rental: hud.querySelector('.vsu-rental'),
      headBal: mask.querySelector('.vsu-head-bal'),
      closeBtn: mask.querySelector('.vsu-close'),
      tabs: mask.querySelector('.vsu-tabs'),
      body: mask.querySelector('.vsu-body'),
    };
  }

  _bindEvents() {
    this._onShopClick = () => this.toggle();
    this._onCloseClick = () => this.close();
    this._onMaskClick = (e) => { if (e.target === this._els.mask) this.close(); };
    this._onTabClick = (e) => {
      const btn = e.target.closest('.vsu-tab');
      if (!btn || btn.dataset.cat === this._activeCat) return;
      this._activeCat = btn.dataset.cat;
      this._renderModal(true);
    };
    this._onBodyClick = (e) => {
      const btn = e.target.closest('.vsu-btn[data-act]');
      if (!btn || btn.disabled) return;
      const veh = this._catalog.find((v) => String(v.id) === btn.dataset.id);
      if (!veh) return;
      if (btn.dataset.act === 'buy') this.onBuy?.(veh.id, veh);
      else if (btn.dataset.act === 'equip') this.onEquip?.(veh.id, veh);
    };
    this._onKeyDown = (e) => {
      if (document.body.classList.contains('gta-loading')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
      if (e.key === 'Escape' && this._open) {
        e.preventDefault();
        this.close();
      } else if (e.code === 'KeyB' || e.key.toLowerCase() === 'b') {
        e.preventDefault();
        this.toggle();
      }
    };

    this._els.shopBtn.addEventListener('click', this._onShopClick);
    this._els.closeBtn.addEventListener('click', this._onCloseClick);
    this._els.mask.addEventListener('click', this._onMaskClick);
    this._els.tabs.addEventListener('click', this._onTabClick);
    this._els.body.addEventListener('click', this._onBodyClick);
    window.addEventListener('keydown', this._onKeyDown);
  }

  open(initialCategory = null) {
    if (initialCategory) this._activeCat = normCat(initialCategory);
    if (this._dirty || initialCategory) this._renderModal(true);
    if (this._open) return;
    this._open = true;
    this._els.mask.classList.add('open');
    this.onToggle?.(true);
  }

  close() {
    if (!this._open) return;
    this._open = false;
    this._els.mask.classList.remove('open');
    this.onToggle?.(false);
  }

  toggle() {
    this._open ? this.close() : this.open();
  }

  isOpen() {
    return this._open;
  }

  showMoneyDelta(delta, label = '') {
    const num = Number(delta);
    if (!Number.isFinite(num) || num === 0) return;
    const pos = num > 0;
    const el = document.createElement('span');
    el.className = `vsu-delta ${pos ? 'pos' : 'neg'}`;
    el.textContent = `${pos ? '+' : '-'}¥${fmtMoney(Math.abs(num))}${label ? ` ${label}` : ''}`;
    this._els.deltaLayer.appendChild(el);
    el.addEventListener('animationend', () => el.remove(), { once: true });

    this._els.wallet.classList.remove('bump');
    void this._els.wallet.offsetWidth;
    this._els.wallet.classList.add('bump');
    clearTimeout(this._bumpTimer);
    this._bumpTimer = setTimeout(() => this._els?.wallet.classList.remove('bump'), 220);
  }

  update({ balance, rental, ownedIds, equippedId, affordableCount } = {}) {
    if (balance !== undefined) this._state.balance = Number(balance) || 0;
    if (rental !== undefined) this._state.rental = rental;
    if (ownedIds !== undefined) {
      this._state.ownedSet = ownedIds instanceof Set ? new Set(ownedIds) : new Set(ownedIds || []);
    }
    if (equippedId !== undefined) this._state.equippedId = equippedId;
    if (affordableCount !== undefined) this._state.affordableCount = Number(affordableCount) || 0;

    const balStr = `¥${this._state.balance.toFixed(1)}`;
    if (balStr !== this._cache.balStr) {
      this._cache.balStr = balStr;
      this._els.walletVal.textContent = balStr;
      this._els.headBal.textContent = `💰 ${balStr}`;
    }

    const showDot = this._state.affordableCount > 0;
    if (showDot !== this._cache.dot) {
      this._cache.dot = showDot;
      this._els.dot.classList.toggle('show', showDot);
    }

    this._updateRental(this._state.rental);

    const ownedKey = [...this._state.ownedSet].sort().join(',');
    const modalKey = `${balStr}|${ownedKey}|${this._state.equippedId ?? ''}|${this._activeCat}`;
    if (modalKey !== this._cache.modalKey) {
      this._dirty = true;
      if (this._open) this._renderModal(false, modalKey);
    }
  }

  _updateRental(r) {
    const active = Boolean(r && (r.active ?? true));
    let key = 'off';
    let text = '';
    let capped = false;

    if (active) {
      const name = r.name || r.brand || '美团小黄车';
      const rate = Number(r.rate ?? r.hourlyRate ?? 1.5);
      const cap = Number(r.cap ?? r.maxCost ?? 4.5);
      const cost = Math.min(cap, Number(r.cost ?? r.fee ?? r.accrued ?? 0));
      capped = Boolean(r.capped || cost >= cap - 1e-6);
      text = capped
        ? `🚲 ${name} · 已达 ¥${fmtMoney(cap)} 封顶 · 放心狂飙`
        : `🚲 ${name}计费中 · ¥${fmtMoney(rate)}/时(¥${fmtMoney(cap)}封顶) · 已计 ¥${cost.toFixed(1)}`;
      key = `${capped ? 1 : 0}|${text}`;
    }

    if (key === this._cache.rentalKey) return;
    this._cache.rentalKey = key;
    const el = this._els.rental;
    el.classList.toggle('show', active);
    el.classList.toggle('capped', capped);
    if (active) el.textContent = text;
  }

  _renderModal(force = false, precomputedKey = null) {
    const owned = this._state.ownedSet;
    const bal = this._state.balance;
    const eqId = this._state.equippedId;
    const key = precomputedKey || `${this._cache.balStr}|${[...owned].sort().join(',')}|${eqId ?? ''}|${this._activeCat}`;
    if (!force && key === this._cache.modalKey && !this._dirty) return;
    this._cache.modalKey = key;
    this._dirty = false;

    this._els.tabs.innerHTML = CATEGORIES.map((c) => {
      const items = this._catalog.filter((v) => v.category === c.key);
      const count = items.filter((v) => owned.has(v.id)).length;
      const cls = c.key === this._activeCat ? 'vsu-tab active' : 'vsu-tab';
      return `<button type="button" class="${cls}" data-cat="${c.key}">${c.icon} ${c.label} (${count}/${items.length})</button>`;
    }).join('');

    const list = this._catalog.filter((v) => v.category === this._activeCat);
    if (!list.length) {
      this._els.body.innerHTML = '<div class="vsu-empty">该品类暂无在售座驾</div>';
      return;
    }

    const catIcon = CATEGORIES.find((c) => c.key === this._activeCat)?.icon || '🚲';
    this._els.body.innerHTML = list.map((v) => {
      const isOwned = owned.has(v.id);
      const isEq = isOwned && eqId === v.id;
      const canBuy = bal >= v.price;
      const spd = statPct(v, ['speed', 'maxSpeed', 'topSpeed']);
      const acc = statPct(v, ['accel', 'acceleration']);
      const hdl = statPct(v, ['handling', 'control', 'steer']);
      const color = v.color || v.badgeColor || '#38bdf8';

      let btnHtml;
      if (isEq) {
        btnHtml = '<button type="button" class="vsu-btn active" disabled>当前座驾 ✓</button>';
      } else if (isOwned) {
        btnHtml = `<button type="button" class="vsu-btn equip" data-act="equip" data-id="${esc(v.id)}">提车出库</button>`;
      } else if (canBuy) {
        btnHtml = `<button type="button" class="vsu-btn buy" data-act="buy" data-id="${esc(v.id)}">立即购买 ¥${fmtMoney(v.price)}</button>`;
      } else {
        const diff = Math.max(0.1, v.price - bal);
        btnHtml = `<button type="button" class="vsu-btn poor" disabled>还差 ¥${diff.toFixed(1)}</button>`;
      }

      return `
        <div class="vsu-card${isEq ? ' equipped' : ''}">
          <div class="vsu-card-top">
            <div class="vsu-swatch" style="background:${esc(color)}">${esc(v.icon || catIcon)}</div>
            <div class="vsu-meta">
              <div class="vsu-name-row">
                <span class="vsu-name">${esc(v.name)}</span>
                ${v.tag ? `<span class="vsu-tag">${esc(v.tag)}</span>` : ''}
              </div>
            </div>
          </div>
          <div class="vsu-desc">${esc(v.desc || '')}</div>
          <div class="vsu-stats">
            <div class="vsu-stat"><span>极速</span><div class="vsu-bar"><div class="vsu-fill spd" style="width:${spd}%"></div></div><span>${spd}</span></div>
            <div class="vsu-stat"><span>加速</span><div class="vsu-bar"><div class="vsu-fill acc" style="width:${acc}%"></div></div><span>${acc}</span></div>
            <div class="vsu-stat"><span>操控</span><div class="vsu-bar"><div class="vsu-fill hdl" style="width:${hdl}%"></div></div><span>${hdl}</span></div>
          </div>
          <div class="vsu-foot">
            <span class="vsu-price">¥${fmtMoney(v.price)}</span>
            ${btnHtml}
          </div>
        </div>
      `;
    }).join('');
  }

  dispose() {
    clearTimeout(this._bumpTimer);
    window.removeEventListener('keydown', this._onKeyDown);
    if (this._els) {
      this._els.shopBtn.removeEventListener('click', this._onShopClick);
      this._els.closeBtn.removeEventListener('click', this._onCloseClick);
      this._els.mask.removeEventListener('click', this._onMaskClick);
      this._els.tabs.removeEventListener('click', this._onTabClick);
      this._els.body.removeEventListener('click', this._onBodyClick);
      this._els.hud.remove();
      this._els.mask.remove();
      this._els = null;
    }
    this._open = false;
  }
}
