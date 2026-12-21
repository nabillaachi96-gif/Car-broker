/* cloud.js — Google sign-in + shared cloud data (Firebase) + roles (owner / supervisor) */
let CB_OWNER_EMAIL = 'nabillaachi96@gmail.com';
const CB_FB_VER = '10.12.5';
const PRIV_CAR_KEYS = ['customsCostActual','carExchangeRate','shippingExchangeRate','carCostActual','shippingCostActual','exchangeRate'];
const PRIV_CTR_KEYS = ['price','rate','paid','wasPaid'];
const CLOUD = {on:false, role:null, email:'', ready:false};
const _C = {customers:new Map(), containers:new Map(), photos:new Map(), settings:new Map(), priv:new Map(), privc:new Map(), staff:new Map()};
let _db = null, _auth = null, _rbTimer = null;

function _loadScript(src){
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('load '+src));
    document.head.appendChild(s);
  });
}
function _stable(o){
  return JSON.stringify(o === undefined ? null : o, (k, v) => (v && typeof v === 'object' && !Array.isArray(v))
    ? Object.keys(v).sort().reduce((a, x) => { a[x] = v[x]; return a; }, {}) : v);
}
function _clone(o){ return JSON.parse(JSON.stringify(o)); }
function _toast(m, ms){ try{ showToast(m, ms); }catch(e){ console.log(m); } }

CLOUD.detect = async function(){
  try{ await _loadScript('firebase-config.js?v=' + Date.now()); }catch(e){}
  const cfg = window.CB_FIREBASE;
  if(cfg && cfg.ownerEmail) CB_OWNER_EMAIL = String(cfg.ownerEmail).trim().toLowerCase();
  CLOUD.on = !!(cfg && cfg.apiKey && cfg.projectId);
  return CLOUD.on;
};

/* ---------- login / status screens ---------- */
function _screen(html){
  let d = document.getElementById('cloudScreen');
  if(!d){
    d = document.createElement('div'); d.id = 'cloudScreen';
    d.style.cssText = 'position:fixed;inset:0;z-index:9000;background:#16283D;display:flex;align-items:center;justify-content:center;padding:20px;direction:rtl;font-family:inherit;';
    document.body.appendChild(d);
  }
  d.innerHTML = '<div style="background:#fff;border-radius:18px;padding:26px 22px;max-width:380px;width:100%;text-align:center;box-shadow:0 10px 40px rgba(0,0,0,.35);">' + html + '</div>';
  return d;
}
function _hideScreen(){ const d = document.getElementById('cloudScreen'); if(d) d.remove(); }
function _showLogin(msg){
  _screen(`
    <div style="font-size:38px;">🚗</div>
    <h2 style="margin:8px 0 4px;color:#16283D;">دفتر السيارات</h2>
    <p style="color:#6b7686;font-size:14px;margin:0 0 18px;">سجّل الدخول بحساب جوجل للمتابعة</p>
    <button id="cloudLoginBtn" style="width:100%;padding:13px;border-radius:12px;border:0;background:#16283D;color:#fff;font-size:15px;font-weight:700;cursor:pointer;">تسجيل الدخول بحساب Google</button>
    <div id="cloudMsg" style="color:#C1553A;font-size:13px;margin-top:12px;line-height:1.7;">${msg||''}</div>`);
  document.getElementById('cloudLoginBtn').onclick = _doLogin;
}
function _showDenied(email){
  _screen(`
    <div style="font-size:38px;">🔒</div>
    <h2 style="margin:8px 0 6px;color:#16283D;">حسابك غير مدعو</h2>
    <p style="color:#6b7686;font-size:14px;line-height:1.8;margin:0 0 16px;">الحساب <b dir="ltr">${email}</b> ليس له صلاحية دخول.<br>اطلب من المدير أن يضيف بريدك في قائمة المشرفين.</p>
    <button id="cloudOutBtn" style="width:100%;padding:12px;border-radius:12px;border:1px solid #d7dce3;background:#fff;color:#16283D;font-size:14px;font-weight:700;cursor:pointer;">تسجيل الخروج</button>`);
  document.getElementById('cloudOutBtn').onclick = _doLogout;
}
async function _doLogin(){
  const btn = document.getElementById('cloudLoginBtn'); if(btn) btn.disabled = true;
  const provider = new firebase.auth.GoogleAuthProvider();
  provider.setCustomParameters({prompt:'select_account'});
  try{
    await _auth.signInWithPopup(provider);
  }catch(err){
    const code = err && err.code || '';
    let m = 'تعذّر تسجيل الدخول: ' + (err && err.message || code);
    if(code === 'auth/unauthorized-domain') m = 'النطاق غير مصرّح به في Firebase. أضف <b dir="ltr">' + location.hostname + '</b> في Authentication ← Settings ← Authorized domains.';
    else if(code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') m = 'أُغلقت نافذة الدخول قبل الإكمال. حاول مرة أخرى.';
    else if(code === 'auth/popup-blocked'){ try{ await _auth.signInWithRedirect(provider); return; }catch(e2){} m = 'المتصفح منع نافذة الدخول. اسمح بالنوافذ المنبثقة وحاول مرة أخرى.'; }
    _showLogin(m);
  }
}
async function _doLogout(){
  try{ await _auth.signOut(); }catch(e){}
  location.reload();
}

/* ---------- start ---------- */
CLOUD.start = function(){
  return new Promise(async (resolve) => {
    window.__cloudWait = true;
    try{
      if(!(window.firebase && firebase.firestore && firebase.auth)){
        const base = 'https://www.gstatic.com/firebasejs/' + CB_FB_VER + '/';
        await _loadScript(base + 'firebase-app-compat.js');
        await _loadScript(base + 'firebase-auth-compat.js');
        await _loadScript(base + 'firebase-firestore-compat.js');
      }
    }catch(e){
      _screen('<div style="font-size:34px;">📡</div><h3 style="color:#16283D;">تعذّر تحميل خدمة الدخول</h3><p style="color:#6b7686;font-size:14px;">تأكد من اتصال الإنترنت ثم أعد المحاولة.</p><button id="cloudRetry" style="padding:11px 20px;border-radius:12px;border:0;background:#16283D;color:#fff;font-weight:700;cursor:pointer;">إعادة المحاولة</button>');
      document.getElementById('cloudRetry').onclick = () => location.reload();
      return;
    }
    firebase.initializeApp(window.CB_FIREBASE);
    _auth = firebase.auth();
    _db = firebase.firestore();
    try{ _db.settings({cacheSizeBytes: firebase.firestore.CACHE_SIZE_UNLIMITED, ignoreUndefinedProperties: true}); }catch(e){}
    try{ await _db.enablePersistence({synchronizeTabs:true}); }catch(e){}
    let started = false;
    _auth.onAuthStateChanged(async (user) => {
      if(!user){ _showLogin(); return; }
      if(started) return;
      const email = String(user.email || '').toLowerCase();
      let role = null;
      if(email === CB_OWNER_EMAIL) role = 'owner';
      else{
        try{
          const d = await _db.collection('staff').doc(email).get();
          role = d.exists ? 'supervisor' : 'none';
          try{ localStorage.setItem('cb_role_' + email, role); }catch(e){}
        }catch(e){
          let cached = null; try{ cached = localStorage.getItem('cb_role_' + email); }catch(e2){}
          if(cached === 'supervisor') role = 'supervisor';
          else{ _showLogin('تعذّر التحقق من صلاحيتك. تأكد من الإنترنت وحاول مرة أخرى.'); return; }
        }
      }
      if(role === 'none'){ _showDenied(email); return; }
      started = true;
      CLOUD.role = role; CLOUD.email = email;
      document.body.classList.toggle('sup', role === 'supervisor');
      _listen(resolve);
    });
  });
};

function _listen(resolve){
  const need = ['customers','containers','photos','settings'];
  if(CLOUD.role === 'owner') need.push('priv','privc','staff');
  const first = {};
  let resolved = false;
  const check = () => {
    if(resolved || !need.every(n => first[n])) return;
    resolved = true; _firstReady(resolve);
  };
  need.forEach(name => {
    _db.collection(name).onSnapshot(snap => {
      const m = new Map(); snap.forEach(d => m.set(d.id, d.data()));
      _C[name] = m; first[name] = true;
      if(name === 'staff' && typeof _staffRefresh === 'function') _staffRefresh();
      if(resolved) _scheduleRebuild(); else check();
    }, err => {
      console.error('listen', name, err);
      first[name] = true;
      if(err && err.code === 'permission-denied') _toast('⚠ لا توجد صلاحية لقراءة: ' + name, 5000);
      check();
    });
  });
  setTimeout(() => { if(!resolved){ resolved = true; _firstReady(resolve); } }, 12000);
}

function _firstReady(resolve){
  _hideScreen();
  _rebuild(true);
  CLOUD.ready = true;
  _applyRoleUi();
  resolve();
  if(CLOUD.role === 'owner') setTimeout(_offerMigration, 600);
}

function _applyRoleUi(){
  const who = document.getElementById('whoami');
  if(who){ who.style.display = ''; who.textContent = (CLOUD.role === 'owner' ? '👑 ' : '🧑‍💼 ') + CLOUD.email; }
  const lo = document.getElementById('logoutBtn'); if(lo){ lo.style.display = ''; lo.onclick = () => { if(confirm('تسجيل الخروج؟')) _doLogout(); }; }
  const sb = document.getElementById('staffBtn');
  if(sb){ sb.style.display = CLOUD.role === 'owner' ? '' : 'none'; sb.onclick = _openStaff; }
  const lb = document.getElementById('logBtn');
  if(lb){ lb.style.display = CLOUD.role === 'owner' ? '' : 'none'; lb.onclick = _openLog; }
}

/* ---------- cloud docs -> in-memory model ---------- */
function _scheduleRebuild(){
  clearTimeout(_rbTimer);
  _rbTimer = setTimeout(() => { _rebuild(false); }, 60);
}
function _rebuild(initial){
  const cs = [];
  _C.customers.forEach((d, id) => {
    const c = _clone(d); c.id = id;
    const pr = _C.priv.get(id) || {};
    c.cars = (c.cars || []).map(car => {
      const p = (pr.cars && pr.cars[car.id]) || {};
      const out = {...car};
      PRIV_CAR_KEYS.forEach(k => { if(p[k] !== undefined) out[k] = p[k]; });
      const pay = car.payments || {}, pp = p.payments || {};
      out.payments = {customer: _clone(pay.customer || []), seller: _clone(pp.seller || []), shipper: _clone(pp.shipper || []), customs: _clone(pp.customs || [])};
      return out;
    });
    const idp = _C.photos.get(id + '__id');
    if(idp && idp.img) c.idPhoto = idp.img; else delete c.idPhoto;
    c.docs = (c.docs || []).map(x => { const ph = _C.photos.get(id + '__' + x.id); return {...x, img: ph && ph.img || ''}; });
    cs.push(c);
  });
  cs.sort((a, b) => (a.num || 0) - (b.num || 0));
  const ks = [];
  _C.containers.forEach((d, id) => {
    const k = _clone(d); k.id = id;
    const p = _C.privc.get(id);
    if(p) PRIV_CTR_KEYS.forEach(f => { if(p[f] !== undefined) k[f] = p[f]; });
    ks.push(k);
  });
  ks.sort((a, b) => (a.num || 0) - (b.num || 0));
  customers = cs; containers = ks;
  const st = _C.settings.get('office');
  settings = {...defaultSettings(), ...(st || {})};
  customers.forEach(c => { migrateCustomer(c); (c.cars || []).forEach(migrateCar); });
  containers.forEach(migrateContainer);
  if(!initial && CLOUD.ready){
    try{ render(); updateArchiveToggleLabel(); }catch(e){ console.error(e); }
  }
}

/* ---------- in-memory model -> cloud docs ---------- */
function _splitCustomer(c){
  const pub = {...c}; delete pub.idPhoto;
  pub.docs = (c.docs || []).map(d => ({id: d.id, label: d.label, added: d.added}));
  const priv = {cars: {}};
  pub.cars = (c.cars || []).map(car => {
    const q = {...car}, p = {};
    PRIV_CAR_KEYS.forEach(k => { if(q[k] !== undefined){ p[k] = q[k]; } delete q[k]; });
    const pay = car.payments || {};
    q.payments = {customer: pay.customer || []};
    p.payments = {seller: pay.seller || [], shipper: pay.shipper || [], customs: pay.customs || []};
    priv.cars[car.id] = p;
    return q;
  });
  const photos = {};
  if(c.idPhoto) photos[c.id + '__id'] = c.idPhoto;
  (c.docs || []).forEach(d => { if(d.img) photos[c.id + '__' + d.id] = d.img; });
  return {pub, priv, photos};
}
/* ---------- supervisors activity log ---------- */
function _lg(text){ if(CLOUD.role === 'owner') return; _fire(_db.collection('log').add({t: Date.now(), who: CLOUD.email, text})); }
function _carLbl(x){ return '«' + ([x.makeType, x.category].filter(Boolean).join(' ') || 'سيارة') + '»'; }
function _logCustomer(old, nw){
  const stock = nw.id === 'stock';
  const nm = stock ? 'المخزون' : '«' + nw.name + '»';
  const where = stock ? 'المخزون' : 'الزبون ' + nm;
  if(!old && !stock) _lg('أضاف زبونًا ' + nm);
  const ocm = new Map(((old && old.cars) || []).map(x => [x.id, x]));
  (nw.cars || []).forEach(car => {
    const o = ocm.get(car.id), lbl = _carLbl(car);
    if(!o){ _lg('أضاف سيارة ' + lbl + ' إلى ' + where); return; }
    const op = (o.payments && o.payments.customer) || [], np = (car.payments && car.payments.customer) || [];
    if(np.length > op.length) np.slice(op.length).forEach(p => _lg('سجّل دفعة ' + Number(p.amount).toLocaleString('en-US') + ' دج من الزبون ' + nm + ' (سيارة ' + lbl + ')'));
    else if(np.length < op.length) _lg('حذف دفعة من الزبون ' + nm + ' (سيارة ' + lbl + ')');
    if(['makeType','category','customerPriceDZD','includesCustoms','notes'].some(k => (o[k] == null ? '' : o[k]) !== (car[k] == null ? '' : car[k]))) _lg('عدّل بيانات سيارة ' + lbl + ' (' + where + ')');
  });
  ocm.forEach((o, id) => { if(!(nw.cars || []).some(x => x.id === id)) _lg('أزال سيارة ' + _carLbl(o) + ' من ' + where); });
  if(old && !stock){
    if(['name','location','phone','nin','postalCode','passportCode','email'].some(k => (old[k] || '') !== (nw[k] || ''))) _lg('عدّل بيانات الزبون ' + nm);
    const od = (old.docs || []).length, nd = (nw.docs || []).length;
    if(nd > od) _lg('أضاف وثيقة للزبون ' + nm); else if(nd < od) _lg('حذف وثيقة من الزبون ' + nm);
  }
}
function _logContainer(old, nw){
  const nm = '«' + (nw.number || 'بدون رقم') + '»';
  if(!old){ _lg('أنشأ حاوية ' + nm); return; }
  if(['number','vessel','destination','expectedDate','notes','archived'].some(k => (old[k] || '') !== (nw[k] || ''))) _lg('عدّل حاوية ' + nm);
  const key = r => r.customerId + '|' + r.carId;
  const ok = new Set((old.carRefs || []).map(key)), nk = new Set((nw.carRefs || []).map(key));
  let add = 0, del = 0;
  nk.forEach(x => { if(!ok.has(x)) add++; }); ok.forEach(x => { if(!nk.has(x)) del++; });
  if(add) _lg('أضاف ' + add + ' سيارة إلى الحاوية ' + nm);
  if(del) _lg('أزال ' + del + ' سيارة من الحاوية ' + nm);
}
function _logHtml(rows){
  if(!rows.length) return '<p style="color:var(--muted);font-size:14px;">لا توجد نشاطات مسجّلة للمشرفين بعد</p>';
  return rows.map(r => {
    const d = new Date(r.t);
    const when = d.toLocaleDateString('en-GB') + ' ' + d.toLocaleTimeString('en-GB', {hour:'2-digit', minute:'2-digit'});
    return `<div style="padding:9px 0;border-bottom:1px solid var(--border);"><div style="font-size:14.5px;">${escapeHtml(r.text || '')}</div><div style="font-size:12px;color:var(--muted);margin-top:3px;"><span dir="ltr">${escapeHtml(r.who || '')}</span> · <span dir="ltr">${when}</span></div></div>`;
  }).join('');
}
async function _openLog(){
  openModal('<h2>📜 سجل المشرفين</h2><div id="logBody" style="max-height:60vh;overflow-y:auto;"><p style="color:var(--muted);">جارٍ التحميل...</p></div><div class="modal-actions"><button class="btn btn-danger-ghost btn-block" id="logClear">مسح السجل</button></div>');
  const body = document.getElementById('logBody');
  const load = async () => {
    try{
      const snap = await _db.collection('log').orderBy('t', 'desc').limit(300).get();
      const rows = []; snap.forEach(d => rows.push({id: d.id, ...d.data()}));
      body.innerHTML = _logHtml(rows);
      document.getElementById('logClear').onclick = async () => {
        if(!confirm('مسح كل السجل نهائيًا؟')) return;
        try{ for(const r of rows) await _db.collection('log').doc(r.id).delete(); body.innerHTML = _logHtml([]); }catch(e){ _err(e); }
      };
    }catch(e){ body.innerHTML = '<p style="color:var(--coral);">تعذّر تحميل السجل. تأكد أنك نشرت قواعد Firestore الجديدة.</p>'; console.error(e); }
  };
  load();
}
function _err(e){
  console.error(e);
  if(e && e.code === 'permission-denied') _toast('⚠ ليس لديك صلاحية لهذا الإجراء', 5000);
  else _toast('⚠ تعذّر الحفظ في السحابة: ' + (e && e.message || ''), 6000);
}
function _fire(p){ if(p && p.catch) p.catch(_err); }

CLOUD.saveCustomers = async function(){
  if(!CLOUD.ready) return false;
  const owner = CLOUD.role === 'owner';
  const seen = new Set();
  let tooBig = false;
  customers.forEach(c => {
    seen.add(c.id);
    const sp = _splitCustomer(c);
    if(_stable(sp.pub) !== _stable(_C.customers.get(c.id))){
      if(!owner) _logCustomer(_C.customers.get(c.id), sp.pub);
      _fire(_db.collection('customers').doc(c.id).set(sp.pub));
    }
    if(owner && _stable(sp.priv) !== _stable(_C.priv.get(c.id))){
      _fire(_db.collection('priv').doc(c.id).set(sp.priv));
    }
    Object.keys(sp.photos).forEach(key => {
      const cur = _C.photos.get(key);
      if(cur && cur.img === sp.photos[key]) return;
      if(sp.photos[key].length > 950000){ tooBig = true; return; }
      if(!owner && c.id !== 'stock') _lg('أضاف أو غيّر صورة/وثيقة للزبون «' + c.name + '»');
      _fire(_db.collection('photos').doc(key).set({customerId: c.id, img: sp.photos[key]}));
    });
    _C.photos.forEach((v, key) => {
      if(key.indexOf(c.id + '__') === 0 && !(key in sp.photos)) _fire(_db.collection('photos').doc(key).delete());
    });
  });
  if(owner){
    _C.customers.forEach((v, id) => {
      if(seen.has(id)) return;
      _fire(_db.collection('customers').doc(id).delete());
      _fire(_db.collection('priv').doc(id).delete());
      _C.photos.forEach((pv, key) => { if(key.indexOf(id + '__') === 0) _fire(_db.collection('photos').doc(key).delete()); });
    });
  }
  if(tooBig) _toast('⚠ إحدى الصور كبيرة جدًا ولم تُحفظ. صغّرها وأعد المحاولة', 6000);
  return true;
};

CLOUD.saveContainers = async function(){
  if(!CLOUD.ready) return false;
  const owner = CLOUD.role === 'owner';
  const seen = new Set();
  containers.forEach(k => {
    seen.add(k.id);
    const pub = {...k}, priv = {};
    PRIV_CTR_KEYS.forEach(f => { if(pub[f] !== undefined) priv[f] = pub[f]; delete pub[f]; });
    if(_stable(pub) !== _stable(_C.containers.get(k.id))){
      if(!owner) _logContainer(_C.containers.get(k.id), pub);
      _fire(_db.collection('containers').doc(k.id).set(pub));
    }
    if(owner && _stable(priv) !== _stable(_C.privc.get(k.id))) _fire(_db.collection('privc').doc(k.id).set(priv));
  });
  if(owner){
    _C.containers.forEach((v, id) => {
      if(seen.has(id)) return;
      _fire(_db.collection('containers').doc(id).delete());
      _fire(_db.collection('privc').doc(id).delete());
    });
  }
  return true;
};

CLOUD.saveSettings = async function(){
  if(!CLOUD.ready) return false;
  const ref = _db.collection('settings').doc('office');
  if(CLOUD.role === 'owner'){
    if(_stable(settings) !== _stable(_C.settings.get('office'))) _fire(ref.set(settings));
  }else{
    const cur = _C.settings.get('office');
    if(cur && cur.nextInvoiceNumber !== settings.nextInvoiceNumber) _fire(ref.update({nextInvoiceNumber: settings.nextInvoiceNumber}));
  }
  return true;
};

/* ---------- first-time upload of this phone's data (owner) ---------- */
async function _offerMigration(){
  try{
    if(CLOUD.role !== 'owner') return;
    if(_C.customers.size || _C.containers.size) return;
    const lc = await storeGet(STORAGE_KEY), lk = await storeGet(CONTAINERS_KEY), ls = await storeGet(SETTINGS_KEY);
    const nc = Array.isArray(lc) ? lc.length : 0, nk = Array.isArray(lk) ? lk.length : 0;
    if(!nc && !nk) return;
    if(!confirm('وجدتُ بيانات محفوظة على هذا الهاتف (' + nc + ' زبون، ' + nk + ' حاوية).\nهل ترفعها الآن إلى حسابك السحابي ليراها المشرفون ويمكنك فتحها من أي جهاز؟')) return;
    customers = _clone(lc || []); containers = _clone(lk || []);
    if(ls) settings = {...defaultSettings(), ...ls};
    customers.forEach(c => { migrateCustomer(c); (c.cars || []).forEach(migrateCar); });
    containers.forEach(migrateContainer);
    assignNumbers(customers); assignNumbers(containers);
    await CLOUD.saveCustomers(); await CLOUD.saveContainers();
    if(ls) await CLOUD.saveSettings();
    render(); updateArchiveToggleLabel();
    _toast('تم رفع بيانات الهاتف إلى السحابة ✓', 4000);
  }catch(e){ console.error(e); _toast('⚠ تعذّر رفع البيانات: ' + (e && e.message || ''), 6000); }
}

/* ---------- supervisors management (owner) ---------- */
function _staffHtml(){
  const rows = [];
  _C.staff.forEach((d, em) => rows.push(em));
  rows.sort();
  return `
    <h2>👥 المشرفون</h2>
    <p style="font-size:12.5px;color:var(--muted);margin-top:-8px;line-height:1.8;">المشرف يدخل بحسابه في جوجل من نفس رابط التطبيق. يستطيع إضافة الزبائن والسيارات وتسجيل دفعات الزبائن وطباعة الفواتير وإنشاء الحاويات، ولا يرى التكاليف ولا الأرباح ولا مدفوعات الموردين.</p>
    <div id="staffList">${rows.length ? rows.map(em => `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:9px 0;border-bottom:1px solid var(--border);">
        <span dir="ltr" style="font-size:13.5px;word-break:break-all;">${escapeHtml(em)}</span>
        <button class="btn btn-danger-ghost btn-sm" data-staff-del="${escapeHtml(em)}">إزالة</button>
      </div>`).join('') : '<p style="color:var(--muted);font-size:13px;">لا يوجد مشرفون بعد</p>'}</div>
    <div class="field" style="margin-top:14px;"><label>بريد المشرف (Gmail)</label><input type="email" id="staffEmail" dir="ltr" placeholder="name@gmail.com"></div>
    <div class="modal-actions"><button class="btn btn-primary btn-block" id="staffAdd">+ إضافة مشرف</button></div>`;
}
function _openStaff(){ openModal(_staffHtml()); }
function _staffRefresh(){
  if(document.getElementById('staffList') && document.getElementById('overlay').classList.contains('show')){
    const em = (document.getElementById('staffEmail') || {}).value || '';
    document.getElementById('modalBody').innerHTML = '<button class="close-x" id="closeModal">✕</button>' + _staffHtml();
    if(em) document.getElementById('staffEmail').value = em;
  }
}
document.addEventListener('click', (e) => {
  if(!CLOUD.on || CLOUD.role !== 'owner') return;
  if(e.target.id === 'staffAdd'){
    const em = (document.getElementById('staffEmail').value || '').trim().toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)){ _toast('اكتب بريدًا صحيحًا'); return; }
    if(em === CB_OWNER_EMAIL){ _toast('هذا بريدك أنت (المدير)'); return; }
    _fire(_db.collection('staff').doc(em).set({email: em, addedAt: Date.now(), addedBy: CLOUD.email}));
    _C.staff.set(em, {email: em}); _staffRefresh();
    _toast('تمت إضافة المشرف ✓');
    return;
  }
  const del = e.target.closest && e.target.closest('[data-staff-del]');
  if(del){
    const em = del.dataset.staffDel;
    if(!confirm('إزالة المشرف ' + em + '؟ لن يستطيع الدخول بعدها.')) return;
    _fire(_db.collection('staff').doc(em).delete());
    _C.staff.delete(em); _staffRefresh();
  }
});

window.__p1 = true;
