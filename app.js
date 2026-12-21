const STORAGE_KEY = 'carbroker_customers_v1';
const SETTINGS_KEY = 'carbroker_settings_v1';
const CONTAINERS_KEY = 'carbroker_containers_v1';
let customers = [];
let containers = [];
let settings = {};
let openCustomerId = null;
let openContainerId = null;
let viewMode = 'customers'; // 'customers' | 'containers'
let customerArchiveView = false;
let containerArchiveView = false;
function nextNum(list){
return list.reduce((m,x)=>Math.max(m, Number(x.num)||0), 0) + 1;
}
function assignNumbers(list){
let changed = false;
list.forEach(x => {
if(!x.num && !x.isStock){ x.num = nextNum(list); changed = true; }
});
return changed;
}
const STOCK_ID = 'stock';
function getStock(create){
let s = customers.find(c => c.id === STOCK_ID);
if(!s && create){ s = {id:STOCK_ID, isStock:true, name:'المخزون', location:'', phone:'', cars:[], archived:false, docs:[], nin:'', postalCode:'', passportCode:'', email:''}; customers.push(s); }
return s;
}
function uid(){ return 'id' + Math.random().toString(36).slice(2,10) + Date.now().toString(36); }
function fmt(n, suffix){
n = Number(n) || 0;
const rounded = Math.round(n);
return rounded.toLocaleString('en-US') + ' ' + suffix;
}
function defaultSettings(){
return {businessName:'', tagline:'', brokerName:'', brokerDoc:'', address:'', phone:'', regNumber:'', logo:'', nextInvoiceNumber:80};
}
/* ---------- Storage: IndexedDB (large quota) with localStorage fallback ---------- */
let _dbPromise = null;
function openDb(){
if(_dbPromise) return _dbPromise;
_dbPromise = new Promise((resolve, reject) => {
try{
const req = indexedDB.open('carbroker_db', 1);
req.onupgradeneeded = () => req.result.createObjectStore('kv');
req.onsuccess = () => resolve(req.result);
req.onerror = () => reject(req.error);
}catch(e){ reject(e); }
});
return _dbPromise;
}
async function idbGet(key){
const db = await openDb();
return new Promise((resolve, reject) => {
const r = db.transaction('kv','readonly').objectStore('kv').get(key);
r.onsuccess = () => resolve(r.result);
r.onerror = () => reject(r.error);
});
}
async function idbSet(key, value){
const db = await openDb();
return new Promise((resolve, reject) => {
const tx = db.transaction('kv','readwrite');
tx.objectStore('kv').put(value, key);
tx.oncomplete = () => resolve(true);
tx.onerror = () => reject(tx.error);
tx.onabort = () => reject(tx.error);
});
}
async function storeGet(key){
try{
const v = await idbGet(key);
if(v !== undefined) return v;
}catch(e){}
try{
const raw = localStorage.getItem(key);
if(raw) return JSON.parse(raw);
}catch(e){}
return undefined;
}
async function storeSet(key, value){
try{
await idbSet(key, value);
return true;
}catch(e){}
try{
localStorage.setItem(key, JSON.stringify(value));
return true;
}catch(e){}
return false;
}
function saveFailed(){
showToast('⚠ فشل حفظ البيانات! المساحة ممتلئة - صدّر نسخة احتياطية الآن', 6000);
}
try{ if(navigator.storage && navigator.storage.persist) navigator.storage.persist(); }catch(e){}
async function loadSettings(){
const v = await storeGet(SETTINGS_KEY);
settings = v ? {...defaultSettings(), ...v} : defaultSettings();
}
async function saveSettings(){
if(CLOUD.on) return CLOUD.saveSettings();
const ok = await storeSet(SETTINGS_KEY, settings);
if(!ok) saveFailed();
return ok;
}
function compressImage(file, maxDim, quality){
maxDim = maxDim || 900;
quality = quality || 0.72;
return new Promise((resolve, reject) => {
const reader = new FileReader();
reader.onload = (e) => {
const img = new Image();
img.onload = () => {
let w = img.width, h = img.height;
if(w > maxDim || h > maxDim){
if(w > h){ h = Math.round(h * maxDim / w); w = maxDim; }
else { w = Math.round(w * maxDim / h); h = maxDim; }
}
const canvas = document.createElement('canvas');
canvas.width = w; canvas.height = h;
canvas.getContext('2d').drawImage(img, 0, 0, w, h);
resolve(canvas.toDataURL('image/jpeg', quality));
};
img.onerror = reject;
img.src = e.target.result;
};
reader.onerror = reject;
reader.readAsDataURL(file);
});
}
async function loadData(){
const v = await storeGet(STORAGE_KEY);
customers = Array.isArray(v) ? v : [];
customers.forEach(c => { migrateCustomer(c); (c.cars||[]).forEach(migrateCar); });
if(assignNumbers(customers)) await saveData();
render();
}
async function saveData(){
if(CLOUD.on) return CLOUD.saveCustomers();
const ok = await storeSet(STORAGE_KEY, customers);
if(!ok) saveFailed();
return ok;
}
async function loadContainers(){
const v = await storeGet(CONTAINERS_KEY);
containers = Array.isArray(v) ? v : [];
containers.forEach(migrateContainer);
if(assignNumbers(containers)) await saveContainers();
}
async function saveContainers(){
if(CLOUD.on) return CLOUD.saveContainers();
const ok = await storeSet(CONTAINERS_KEY, containers);
if(!ok) saveFailed();
return ok;
}
function migrateCustomer(c){
if(!Array.isArray(c.docs)) c.docs = [];
if(c.archived === undefined) c.archived = false;
if(c.nin === undefined) c.nin = '';
if(c.postalCode === undefined) c.postalCode = '';
if(c.passportCode === undefined) c.passportCode = '';
if(c.email === undefined) c.email = '';
}
function migrateContainer(k){
if(k.archived === undefined) k.archived = false;
if(k.paid === undefined) k.paid = false;
if(k.rate === undefined) k.rate = 0;
if(!Array.isArray(k.carRefs)){
const oldIds = Array.isArray(k.customerIds) ? k.customerIds : [];
k.carRefs = [];
oldIds.forEach(cid => {
const c = customers.find(x=>x.id===cid);
if(c && Array.isArray(c.cars) && c.cars.length === 1){
k.carRefs.push({customerId:cid, carId:c.cars[0].id});
}
});
delete k.customerIds;
}
}
function exportBackup(){
const payload = {customers, containers};
const blob = new Blob([JSON.stringify(payload, null, 2)], {type:'application/json'});
const url = URL.createObjectURL(blob);
const a = document.createElement('a');
const d = new Date();
const stamp = d.toISOString().slice(0,10);
a.href = url;
a.download = `نسخة-احتياطية-دفتر-السيارات-${stamp}.json`;
document.body.appendChild(a);
a.click();
document.body.removeChild(a);
URL.revokeObjectURL(url);
showToast('تم تنزيل النسخة الاحتياطية');
}
function importBackup(file){
const reader = new FileReader();
reader.onload = async (e) => {
try{
const data = JSON.parse(e.target.result);
let newCustomers, newContainers;
if(Array.isArray(data)){
newCustomers = data;
newContainers = [];
} else if(data && Array.isArray(data.customers)){
newCustomers = data.customers;
newContainers = Array.isArray(data.containers) ? data.containers : [];
} else {
throw new Error('bad format');
}
if(!confirm('سيتم استبدال كل البيانات الحالية بالنسخة الاحتياطية. متابعة؟')) return;
customers = newCustomers;
containers = newContainers;
customers.forEach(c => { migrateCustomer(c); (c.cars||[]).forEach(migrateCar); });
containers.forEach(migrateContainer);
assignNumbers(customers);
assignNumbers(containers);
await saveData();
await saveContainers();
render();
updateArchiveToggleLabel();
showToast('تم استيراد النسخة الاحتياطية');
}catch(err){
showToast('الملف غير صالح كنسخة احتياطية');
}
};
reader.readAsText(file);
}
let _toastTimer = null;
function showToast(msg, ms){
const t = document.getElementById('toast');
t.textContent = msg;
t.classList.add('show');
clearTimeout(_toastTimer);
_toastTimer = setTimeout(()=>t.classList.remove('show'), ms || 1800);
}
function sumPayments(arr){
return (arr||[]).reduce((s,p)=>s+(Number(p.amount)||0),0);
}
function isSup(){ return CLOUD.on && CLOUD.role === 'supervisor'; }
function round2(n){ return Math.round((Number(n)||0)*100)/100; }
function liveRefs(k){
return (k.carRefs||[]).filter(r => {
const c = customers.find(x=>x.id===r.customerId);
return c && (c.cars||[]).some(x=>x.id===r.carId);
});
}
function containerForCar(carId){
return containers.find(k => liveRefs(k).some(r=>r.carId===carId));
}
function containerShare(k){
const n = liveRefs(k).length;
return n ? round2((Number(k.price)||0)/n) : 0;
}
function syncContainerPayments(k){
if(isSup()) return;
customers.forEach(c => (c.cars||[]).forEach(car => {
if(car.payments && Array.isArray(car.payments.shipper)){
car.payments.shipper = car.payments.shipper.filter(p => p.containerId !== k.id);
}
}));
if(!k.paid) return;
const share = containerShare(k);
const ts = nowStr();
liveRefs(k).forEach(r => {
const c = customers.find(x=>x.id===r.customerId);
const car = c.cars.find(x=>x.id===r.carId);
if(!car.payments) car.payments = {customer:[],seller:[],shipper:[],customs:[]};
if(!Array.isArray(car.payments.shipper)) car.payments.shipper = [];
const rem = round2(share - sumPayments(car.payments.shipper));
if(rem > 0) car.payments.shipper.push({amount: rem, datetime: ts, containerId: k.id});
});
}
/* ---------- Archiving a container ---------- */
function containerArchivePlan(k){
const seen = new Set(), archive = [], stay = [];
liveRefs(k).forEach(r => {
if(seen.has(r.customerId)) return;
seen.add(r.customerId);
const c = customers.find(x=>x.id===r.customerId);
if(!c || c.archived || c.isStock) return;
const debt = (c.cars||[]).some(car => round2(calcCar(car).remainingCustomerDZD) > 0);
const otherPending = (c.cars||[]).some(car => {
const ctr = containerForCar(car.id);
return !(ctr && (ctr.id === k.id || ctr.archived));
});
if(debt) stay.push({c, reason:'عليه دين'});
else if(otherPending) stay.push({c, reason:'لديه سيارة في حاوية أخرى أو لم تُشحن'});
else archive.push(c);
});
return {archive, stay};
}
function archiveContainerNow(k){
const plan = containerArchivePlan(k);
const ts = nowStr();
k.wasPaid = !!k.paid;
k.paid = true;
syncContainerPayments(k);
liveRefs(k).forEach(r => {
const c = customers.find(x=>x.id===r.customerId);
const car = c.cars.find(x=>x.id===r.carId);
const res = calcCar(car);
if(!car.payments) car.payments = {customer:[],seller:[],shipper:[],customs:[]};
const sellerRem = round2(res.remainingSellerUSD);
if(sellerRem > 0){
if(!Array.isArray(car.payments.seller)) car.payments.seller = [];
car.payments.seller.push({amount: sellerRem, datetime: ts, archiveContainerId: k.id});
}
const customsRem = round2(res.remainingCustomsDZD);
if(res.includesCustoms && customsRem > 0){
if(!Array.isArray(car.payments.customs)) car.payments.customs = [];
car.payments.customs.push({amount: customsRem, datetime: ts, archiveContainerId: k.id});
}
});
plan.archive.forEach(c => { c.archived = true; c.archivedBy = k.id; });
k.archived = true;
return plan;
}
function restoreContainerNow(k){
customers.forEach(c => {
(c.cars||[]).forEach(car => {
if(!car.payments) return;
['seller','customs'].forEach(t => {
if(Array.isArray(car.payments[t])) car.payments[t] = car.payments[t].filter(p => p.archiveContainerId !== k.id);
});
});
if(c.archivedBy === k.id){ c.archived = false; delete c.archivedBy; }
});
k.paid = !!k.wasPaid;
delete k.wasPaid;
syncContainerPayments(k);
k.archived = false;
}
function calcCar(car){
const payments = car.payments || {customer:[],seller:[],shipper:[],customs:[]};
const paidByCustomer = sumPayments(payments.customer);
const paidToSeller = sumPayments(payments.seller);
const paidToShipper = sumPayments(payments.shipper);
const paidCustomsAmt = sumPayments(payments.customs);
const carRate = Number(car.carExchangeRate)||0;
let shippingRate = Number(car.shippingExchangeRate)||0;
const customerPriceDZD = Number(car.customerPriceDZD)||0;
const remainingCustomerDZD = customerPriceDZD - paidByCustomer;
const carCostActual = Number(car.carCostActual)||0;
let shippingCostActual = Number(car.shippingCostActual)||0;
const ctr = containerForCar(car.id);
if(ctr){
shippingCostActual = containerShare(ctr);
if(Number(ctr.rate) > 0) shippingRate = Number(ctr.rate);
}
const remainingSellerUSD = carCostActual - paidToSeller;
const remainingShipperUSD = round2(shippingCostActual - paidToShipper);
const includesCustoms = !!car.includesCustoms;
const customsCostActual = includesCustoms ? (Number(car.customsCostActual)||0) : 0;
const paidCustoms = includesCustoms ? paidCustomsAmt : 0;
const remainingCustomsDZD = customsCostActual - paidCustoms;
const totalCostDZD = (carCostActual * carRate) + (shippingCostActual * shippingRate) + customsCostActual;
const profitDZD = customerPriceDZD - totalCostDZD;
return {customerPriceDZD, paidByCustomer, remainingCustomerDZD, carCostActual, shippingCostActual, paidToSeller, paidToShipper, remainingSellerUSD, remainingShipperUSD, includesCustoms, customsCostActual, paidCustoms, remainingCustomsDZD, totalCostDZD, profitDZD, carRate, shippingRate, containerNum: ctr ? (ctr.num||'') : null, containerNumber: ctr ? ctr.number : null};
}
function migrateCar(car){
if(!car.payments){
const ts = car.dateAdded || '';
car.payments = {
customer: car.paidByCustomer ? [{amount:Number(car.paidByCustomer), datetime: ts}] : [],
seller: car.paidToSeller ? [{amount:Number(car.paidToSeller), datetime: ts}] : [],
shipper: car.paidToShipper ? [{amount:Number(car.paidToShipper), datetime: ts}] : [],
customs: car.paidCustoms ? [{amount:Number(car.paidCustoms), datetime: ts}] : []
};
}
if(car.makeType === undefined) car.makeType = '';
if(car.category === undefined) car.category = '';
if(car.carExchangeRate === undefined || car.shippingExchangeRate === undefined){
const oldRate = Number(car.exchangeRate)||0;
if(car.carExchangeRate === undefined) car.carExchangeRate = oldRate;
if(car.shippingExchangeRate === undefined) car.shippingExchangeRate = oldRate;
}
}
let statsHidden = false;
try{ statsHidden = localStorage.getItem('carbroker_hide_stats') === '1'; }catch(e){}
function updateHideStatsBtn(){
const b = document.getElementById('hideStatsBtn');
if(b) b.textContent = statsHidden ? '👁 إظهار الأرقام' : '🙈 إخفاء الأرقام';
}
function renderStats(){
let totalProfit = 0, totalDueIn = 0, totalDueOutUSD = 0, totalDueCustomsDZD = 0;
customers.forEach(c => c.cars.forEach(car => {
const r = calcCar(car);
if(!c.isStock) totalProfit += r.profitDZD;
if(!c.archived){
if(!c.isStock) totalDueIn += r.remainingCustomerDZD;
totalDueOutUSD += r.remainingSellerUSD + r.remainingShipperUSD;
if(r.includesCustoms) totalDueCustomsDZD += r.remainingCustomsDZD;
}
}));
const show = (n, unit) => statsHidden ? '••••••' : fmt(n, unit);
document.getElementById('stats').innerHTML = `
<div class="stat profit"><div class="num">${show(totalProfit,'دج')}</div><div class="lbl">الفائدة الإجمالية</div></div>
<div class="stat due-in"><div class="num">${show(totalDueIn,'دج')}</div><div class="lbl">متبقي من الزبائن</div></div>
<div class="stat due-out" data-stat="out" style="cursor:pointer;"><div class="num">${show(totalDueOutUSD,'$')}</div><div class="lbl">متبقي للموردين</div></div>
<div class="stat due-out"><div class="num">${show(totalDueCustomsDZD,'دج')}</div><div class="lbl">متبقي للجمركة</div></div>
`;
updateHideStatsBtn();
}
function openDueOutDetail(){
const ctrRows = new Map(), noCtr = [], seller = [];
customers.forEach(c => { if(c.archived) return; (c.cars||[]).forEach(car => {
const r = calcCar(car), who = c.isStock ? 'المخزون' : c.name, lbl = stockLabel(car), k = containerForCar(car.id);
if(round2(r.remainingShipperUSD) !== 0){
if(k){ const o = ctrRows.get(k.id) || {k, v:0, n:0}; o.v += r.remainingShipperUSD; o.n++; ctrRows.set(k.id, o); }
else noCtr.push({who, lbl, v:r.remainingShipperUSD});
}
if(round2(r.remainingSellerUSD) !== 0) seller.push({who, lbl, v:r.remainingSellerUSD});
}); });
const sum = a => a.reduce((t,x)=>t+x.v,0);
const rowH = (t, sub, v) => `<div style="display:flex;justify-content:space-between;gap:10px;padding:7px 0;border-bottom:1px solid var(--border);font-size:14px;"><div>${escapeHtml(t)}<div style="font-size:12px;color:var(--muted);">${escapeHtml(sub||'')}</div></div><b style="white-space:nowrap;color:${v<0?'var(--green)':'var(--coral)'};">${fmt(v,'$')}</b></div>`;
const secH = (title, arr, rows) => `<div class="section-title">${title} — ${fmt(sum(arr),'$')}</div>` + (rows || '<div style="font-size:13px;color:var(--muted);">لا شيء</div>');
const ctrArr = [...ctrRows.values()];
let h = '<h2>تفصيل «متبقي للموردين»</h2><div style="max-height:62vh;overflow-y:auto;">';
h += secH('🚢 شحن الحاويات', ctrArr, ctrArr.map(o => rowH('حاوية ' + (o.k.number||'بدون رقم'), o.n + ' سيارة' + (o.k.paid ? '' : ' · غير مسدَّدة'), o.v)).join(''));
h += secH('🚗 شحن سيارات بلا حاوية', noCtr, noCtr.map(o => rowH(o.who, o.lbl, o.v)).join(''));
h += secH('💵 ثمن السيارات للمورد', seller, seller.map(o => rowH(o.who, o.lbl, o.v)).join(''));
h += `</div><div style="margin-top:10px;font-weight:700;">المجموع: ${fmt(sum(ctrArr)+sum(noCtr)+sum(seller),'$')}</div>`;
openModal(h);
}
document.getElementById('stats').addEventListener('click', (e) => { if(e.target.closest('[data-stat="out"]')) openDueOutDetail(); });
function customerTotals(c){
let dueIn = 0, dueOut = 0, dueCustoms = 0;
c.cars.forEach(car=>{
const r = calcCar(car);
dueIn += r.remainingCustomerDZD;
dueOut += r.remainingSellerUSD + r.remainingShipperUSD;
if(r.includesCustoms) dueCustoms += r.remainingCustomsDZD;
});
return {dueIn, dueOut, dueCustoms};
}
function renderList(){
const q = document.getElementById('searchBox').value.trim().toLowerCase();
const list = document.getElementById('customerList');
const pool = customers.filter(c => !c.isStock && !!c.archived === customerArchiveView);
const filtered = pool.filter(c =>
!q || c.name.toLowerCase().includes(q) || (c.phone||'').includes(q) || String(c.num||'') === q.replace('#','')
);
if(pool.length === 0){
list.innerHTML = customerArchiveView
? `<div class="empty"><div class="big">📦</div>لا يوجد زبائن في الأرشيف</div>`
: `<div class="empty"><div class="big">🚗</div>لا يوجد زبائن بعد<br>اضغط "زبون جديد" للبدء</div>`;
return;
}
if(filtered.length === 0){
list.innerHTML = `<div class="empty">لا توجد نتائج مطابقة</div>`;
return;
}
list.innerHTML = filtered.map(c => {
const {dueIn, dueOut, dueCustoms} = customerTotals(c);
const isOpen = openCustomerId === c.id;
const fullyPaid = dueIn <= 0 && dueOut <= 0 && dueCustoms <= 0;
return `
<div class="customer ${isOpen?'open':''}" data-id="${c.id}">
<div class="customer-head" data-toggle="${c.id}">
<div class="info">
<h3><span class="num-tag">${c.num||''}</span>${escapeHtml(c.name)}${(!c.archived && (c.cars||[]).some(car=>{const ctr=containerForCar(car.id);return ctr&&ctr.archived;}) && customerTotals(c).dueIn>0) ? ' <span class="ctr-tag">حاويته مؤرشفة - بانتظار سداد الدين</span>' : ''}</h3>
<div class="meta">${escapeHtml(c.location||'')}${c.location&&c.phone?' · ':''}${escapeHtml(c.phone||'')} · ${c.cars.length} ${c.cars.length===1?'سيارة':'سيارات'}</div>
</div>
<div class="right">
${c.archived ? '<span class="badge archived">مؤرشف</span>' : `<span class="badge ${fullyPaid?'ok':'due'}">${fullyPaid?'مسدد بالكامل':'يوجد مستحقات'}</span>`}
<span class="chev">▾</span>
</div>
</div>
<div class="cars">
<div class="id-photo-row">
${c.idPhoto ? `<img src="${c.idPhoto}" class="id-thumb" data-view-id="${c.id}">` : `<div class="id-placeholder">لا توجد صورة</div>`}
${!c.archived ? `<button class="btn btn-ghost btn-sm" data-upload-id="${c.id}">📷 ${c.idPhoto ? 'تغيير صورة الهوية' : 'رفع صورة الهوية'}</button>` : ''}
${c.idPhoto ? `<button class="btn btn-ghost btn-sm" data-view-id="${c.id}">🔍 فتح الصورة</button><button class="btn btn-ghost btn-sm" data-download-id="${c.id}">⬇ تحميل</button>` : ''}
${c.idPhoto && !c.archived ? `<button class="btn btn-danger-ghost btn-sm" data-remove-id="${c.id}">حذف الصورة</button>` : ''}
</div>
${(c.nin||c.postalCode||c.passportCode||c.email) ? `
<div class="customer-info-grid">
${c.nin ? `<div><span class="k">NIN</span><span class="v">${escapeHtml(c.nin)}</span></div>` : ''}
${c.postalCode ? `<div><span class="k">Code Postal</span><span class="v">${escapeHtml(c.postalCode)}</span></div>` : ''}
${c.passportCode ? `<div><span class="k">Passport</span><span class="v">${escapeHtml(c.passportCode)}</span></div>` : ''}
${c.email ? `<div><span class="k">Email</span><span class="v">${escapeHtml(c.email)}</span></div>` : ''}
</div>
` : ''}
${customerDocsHtml(c)}
${c.cars.map(car => renderCar(c.id, car, c.archived)).join('')}
${!c.archived ? `<button class="btn btn-ghost btn-block add-car-btn" data-add-car="${c.id}">+ إضافة سيارة لهذا الزبون</button>` : ''}
<div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;">
${c.archived ? `
<button class="btn btn-ghost btn-sm ownerOnly" style="flex:1" data-restore-customer="${c.id}">↩ استعادة من الأرشيف</button>
<button class="btn btn-danger-ghost btn-sm ownerOnly" style="flex:1" data-delete-customer="${c.id}">حذف نهائي</button>
` : `
<button class="btn btn-ghost btn-sm" style="flex:1" data-edit-customer="${c.id}">تعديل بيانات الزبون</button>
<button class="btn btn-gold btn-sm ownerOnly" style="flex:1" data-archive-customer="${c.id}">📦 أرشفة الزبون</button>
<button class="btn btn-danger-ghost btn-sm ownerOnly" style="flex:1" data-delete-customer="${c.id}">حذف الزبون</button>
`}
</div>
</div>
</div>`;
}).join('');
}
function renderCar(customerId, car, archived){
const stock = customerId === STOCK_ID;
const r = calcCar(car);
const titleBits = [car.makeType, car.category].filter(Boolean).join(' - ');
return `
<div class="car" data-car="${car.id}">
<div class="car-top">
<span class="profit-tag">${titleBits ? escapeHtml(titleBits) : ''}${isSup() ? '' : (titleBits ? ' · ' : '')+'الفائدة: '+fmt(r.profitDZD,'دج')}</span>
<span class="date">${stock && r.containerNumber!==null ? `<span class="ctr-tag">📦 ${escapeHtml(String(r.containerNumber||'حاوية'))}</span> ` : ''}${car.dateAdded||''}</span>
</div>
<div class="rows">
<div class="row-item"><div class="k">${stock?'السعر المتوقع للبيع (يشمل الشحن)':'السعر الإجمالي للزبون (يشمل الشحن)'}</div><div class="v">${fmt(r.customerPriceDZD,'دج')}</div></div>
${stock ? `<div class="row-item"><div class="k">السعر يشمل الجمركة؟</div><div class="v">${car.includesCustoms?'نعم':'لا'}</div></div>` : `<div class="row-item"><div class="k">دفع الزبون</div><div class="v green">${fmt(r.paidByCustomer,'دج')}</div></div>
<div class="row-item"><div class="k">المتبقي على الزبون</div><div class="v ${r.remainingCustomerDZD>0?'coral':'green'}">${fmt(r.remainingCustomerDZD,'دج')}</div></div>`}
<div class="row-item ownerOnly"><div class="k">تكلفة السيارة الفعلية</div><div class="v">${fmt(r.carCostActual,'$')}</div></div>
<div class="row-item ownerOnly"><div class="k">سعر صرف السيارة</div><div class="v">${fmt(r.carRate,'دج/$')}</div></div>
<div class="row-item ownerOnly"><div class="k">المتبقي للبائع الصيني</div><div class="v ${r.remainingSellerUSD>0?'coral':'green'}">${fmt(r.remainingSellerUSD,'$')}</div></div>
<div class="row-item ownerOnly"><div class="k">تكلفة الشحن الفعلية${r.containerNumber!==null ? ` <span class="ctr-tag">حاوية ${r.containerNum?'#'+r.containerNum:''}</span>` : ''}</div><div class="v">${fmt(r.shippingCostActual,'$')}</div></div>
<div class="row-item ownerOnly"><div class="k">سعر صرف الشحن</div><div class="v">${fmt(r.shippingRate,'دج/$')}</div></div>
<div class="row-item ownerOnly"><div class="k">المتبقي لشركة الشحن</div><div class="v ${r.remainingShipperUSD>0?'coral':'green'}">${fmt(r.remainingShipperUSD,'$')}</div></div>
${r.includesCustoms ? `
<div class="row-item ownerOnly"><div class="k">سعر الجمركة المتوقع</div><div class="v">${fmt(r.customsCostActual,'دج')}</div></div>
<div class="row-item ownerOnly"><div class="k">المدفوع من الجمركة</div><div class="v green">${fmt(r.paidCustoms,'دج')}</div></div>
<div class="row-item ownerOnly"><div class="k">المتبقي للجمركة</div><div class="v ${r.remainingCustomsDZD>0?'coral':'green'}">${fmt(r.remainingCustomsDZD,'دج')}</div></div>
` : ''}
</div>
${car.notes && !(stock && isSup()) ? `<div class="notes">${escapeHtml(car.notes)}</div>` : ''}
${archived ? '' : `
<div class="car-actions">
${stock ? `<button class="btn btn-gold btn-sm" data-stock-assign="${car.id}">👤 تعيين زبون</button>
<button class="btn btn-ghost btn-sm" data-stock-container="${car.id}">📦 ${r.containerNumber!==null?'تغيير الحاوية':'إضافة إلى حاوية'}</button>` : `<button class="btn btn-ghost btn-sm" data-add-payment="${customerId}|${car.id}|customer">+ دفعة من الزبون</button>`}
<button class="btn btn-ghost btn-sm ownerOnly" data-add-payment="${customerId}|${car.id}|seller">+ دفعة للبائع</button>
<button class="btn btn-ghost btn-sm ownerOnly" data-add-payment="${customerId}|${car.id}|shipper">+ دفعة للشحن</button>
${r.includesCustoms ? `<button class="btn btn-ghost btn-sm ownerOnly" data-add-payment="${customerId}|${car.id}|customs">+ دفعة للجمركة</button>` : ''}
<button class="btn btn-ghost btn-sm ${stock?'ownerOnly':''}" data-history="${customerId}|${car.id}">سجل الدفعات</button>
${stock ? '' : `<button class="btn btn-gold btn-sm" data-print="${customerId}|${car.id}">🖨 طباعة الفاتورة</button>`}
<button class="btn btn-ghost btn-sm ${stock?'ownerOnly':''}" data-edit-car="${customerId}|${car.id}">تعديل</button>
<button class="btn btn-danger-ghost btn-sm ownerOnly" data-delete-car="${customerId}|${car.id}">حذف</button>
</div>
`}
</div>`;
}
function escapeHtml(s){
const d = document.createElement('div');
d.textContent = s || '';
return d.innerHTML;
}
let openStockId = null;
function stockLabel(car){ return [car.makeType, car.category].filter(Boolean).join(' - ') || 'سيارة بدون تفاصيل'; }
function renderStock(){
const q = document.getElementById('searchBox').value.trim().toLowerCase();
const list = document.getElementById('stockList');
const s = getStock(false);
const all = s ? s.cars : [];
const cars = all.filter(car => !q || stockLabel(car).toLowerCase().includes(q));
if(!all.length){
list.innerHTML = `<div class="empty"><div class="big">🚙</div>لا توجد سيارات في المخزون<br><span class="ownerOnly">اضغط "سيارة للمخزون" للبدء</span></div>`;
return;
}
let capital = 0, rem = 0;
all.forEach(car => { const r = calcCar(car); capital += r.carCostActual; rem += r.remainingSellerUSD + r.remainingShipperUSD; });
list.innerHTML = `<div class="ownerOnly" style="font-size:13px;color:var(--navy);background:#fff;border-radius:12px;padding:10px 14px;margin-bottom:10px;box-shadow:0 2px 10px rgba(22,40,61,.07);">🚙 ${all.length} ${all.length===1?'سيارة':'سيارات'} · رأس المال: <b>${fmt(capital,'$')}</b> · متبقي للموردين: <b>${fmt(rem,'$')}</b></div>`
+ (cars.length ? cars.map(car => { const ctr = containerForCar(car.id); return `<div class="customer ${openStockId===car.id?'open':''}"><div class="customer-head" data-toggle-stock="${car.id}"><div class="info"><h3>${escapeHtml(stockLabel(car))}</h3><div class="meta">${ctr ? '📦 '+escapeHtml(ctr.number||'حاوية') : 'غير مشحونة'}</div></div><div class="right"><span class="chev">▾</span></div></div><div class="cars">${renderCar(STOCK_ID, car, false)}</div></div>`; }).join('') : `<div class="empty">لا توجد نتائج مطابقة</div>`);
}
function render(){
renderStats();
if(viewMode === 'stock') renderStock();
else if(viewMode === 'containers') renderContainerList();
else renderList();
}
function updateArchiveToggleLabel(){
const btn = document.getElementById('archiveToggleBtn');
if(!btn) return;
btn.style.display = viewMode==='stock' ? 'none' : '';
if(viewMode === 'customers'){
const n = customers.filter(c=>c.archived && !c.isStock).length;
btn.textContent = customerArchiveView ? '↩ عرض النشطين' : `📦 الأرشيف (${n})`;
} else {
const n = containers.filter(k=>k.archived).length;
btn.textContent = containerArchiveView ? '↩ عرض النشطة' : `📦 الأرشيف (${n})`;
}
}
function openModal(html){
document.getElementById('modalBody').innerHTML = `<button class="close-x" id="closeModal">✕</button>` + html;
document.getElementById('overlay').classList.add('show');
if(typeof updateContainerPreview === 'function') updateContainerPreview();
}
function closeModal(){
document.getElementById('overlay').classList.remove('show');
}
function toMillionNote(dzd){
const m = Math.round((Number(dzd)||0) / 10000);
return `${fmt(dzd,'دج')} ( ${m} مليون )`;
}
async function printInvoice(custId, carId){
const c = customers.find(x=>x.id===custId);
const car = c.cars.find(x=>x.id===carId);
const r = calcCar(car);
if(!car.invoiceNumber){
car.invoiceNumber = settings.nextInvoiceNumber || 80;
settings.nextInvoiceNumber = car.invoiceNumber + 1;
saveSettings();
await saveData();
}
const invNum = String(car.invoiceNumber).padStart(3,'0');
const today = new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD
const itemDesc = [car.makeType, car.category].filter(Boolean).join(' ') || '-';
const customsPhrase = r.includesCustoms ? 'يشمل مصاريف الجمركة' : 'لا يشمل مصاريف الجمركة';
const custDetails = [
c.location ? `<b>Address:</b> ${escapeHtml(c.location)}` : '',
c.phone ? `<b>Phone:</b> ${escapeHtml(c.phone)}` : '',
c.email ? `<b>Email:</b> ${escapeHtml(c.email)}` : '',
c.nin ? `<b>NIN:</b> ${escapeHtml(c.nin)}` : '',
c.postalCode ? `<b>Code Postal:</b> ${escapeHtml(c.postalCode)}` : '',
c.passportCode ? `<b>Passport:</b> ${escapeHtml(c.passportCode)}` : ''
].filter(Boolean).join('<br>');
const idPhotoHtml = c.idPhoto
? `<div class="inv-id-photo"><img src="${c.idPhoto}"><div>بطاقة تعريف/جواز سفر الزبون</div></div>`
: `<div class="inv-id-photo"><div class="inv-id-placeholder"></div><div>بطاقة تعريف/جواز سفر الزبون</div></div>`;
const html = `
<div class="doc-frame">
<div class="doc-topbar"></div>
<div class="inv-header">
<div>
${true ? `<img src="${settings.logo||'logo.png'}"><br>` : ''}
<div class="inv-office">${escapeHtml(settings.businessName||'')}</div>
<div class="inv-tagline">${escapeHtml(settings.tagline||'')}</div>
</div>
<div class="inv-meta">
${settings.regNumber ? `<b>Reg N°:</b> ${escapeHtml(settings.regNumber)}<br>` : ''}
${settings.address ? `<b>Address:</b> ${escapeHtml(settings.address)}<br>` : ''}
${settings.phone ? `<b>Phone:</b> ${escapeHtml(settings.phone)}` : ''}
</div>
</div>
<div class="inv-title">
<span class="main">فاتورة و تصريح شرفي</span>
<span class="sub"></span>
</div>
<table class="inv-table inv-info-table">
<tr><td><b>فاتورة رقم :</b> ${invNum}</td><td><b>التاريخ :</b> ${today}</td></tr>
<tr>
<td><b>الوسيط :</b> ${escapeHtml(settings.brokerName||'')}<br><b>مكتب :</b> ${escapeHtml(settings.businessName||'')}<br><b>العنوان :</b> ${escapeHtml(settings.address||'')}</td>
<td>
<div class="inv-buyer-cell">
<div class="inv-buyer-text"><b>المشتري :</b> ${escapeHtml(c.name)}${custDetails ? '<br>'+custDetails : ''}</div>
${idPhotoHtml}
</div>
</td>
</tr>
</table>
<div class="inv-section-label">تفاصيل السيارة</div>
<table class="inv-table">
<tr><th>وصف السلعة</th><th>الحالة</th><th>الكمية</th><th>سعر الوحدة</th><th>السعر الاجمالي</th></tr>
<tr><td>${escapeHtml(itemDesc)}</td><td>جديدة</td><td>01</td><td>${fmt(r.customerPriceDZD,'دج')}</td><td>${fmt(r.customerPriceDZD,'دج')}</td></tr>
<tr><td colspan="3"></td><td colspan="2" style="text-align:center;">السعر الاجمالي: ${fmt(r.customerPriceDZD,'دج')}</td></tr>
<tr><td colspan="3"></td><td colspan="2" style="text-align:center;">المبلغ المدفوع: ${toMillionNote(r.paidByCustomer)}</td></tr>
<tr><td colspan="3"></td><td colspan="2" style="text-align:center;">المبلغ المتبقي: ${toMillionNote(r.remainingCustomerDZD)}</td></tr>
</table>
<div class="inv-declaration">
<span class="label">تصريح شرفي</span>
أنا الممضي أسفله السيد/السيدة ${escapeHtml(settings.brokerName||'')}${settings.brokerDoc ? `، الحامل لجواز سفر/بطاقة تعريف رقم ${escapeHtml(settings.brokerDoc)}` : ''}، صاحب مكتب ${escapeHtml(settings.businessName||'')}${settings.address ? `، الكائن بـ${escapeHtml(settings.address)}` : ''}،
أصرّح تصريحًا شرفيًا أني استلمت المبلغ المبين أعلاه من الزبون ${escapeHtml(c.name)}${custDetails ? ` (${[c.location?`Address: ${escapeHtml(c.location)}`:'', c.phone?`Phone: ${escapeHtml(c.phone)}`:'', c.nin?`NIN: ${escapeHtml(c.nin)}`:'', c.passportCode?`Passport: ${escapeHtml(c.passportCode)}`:''].filter(Boolean).join(' - ')})` : ''}،
وذلك للوساطة لشراء وشحن السيارة المبينة في الفاتورة من الصين، في الآجال المتفق عليها، علمًا أن المبلغ ${customsPhrase}.
حرر هذا التصريح للإدلاء به عند الاقتضاء.
</div>
<div class="inv-sign-row">
<div class="inv-sign-box">إمضاء الزبون<div class="line"></div></div>
<div class="inv-sign-box">ختم و إمضاء الوسيط<div class="line"></div></div>
</div>
<div class="inv-footer">${escapeHtml(settings.businessName||'')}${settings.phone ? ' · '+escapeHtml(settings.phone) : ''}</div>
</div>
`;
document.getElementById('printArea').innerHTML = html;
setTimeout(() => window.print(), 50);
}
function printContainerManifest(containerId){
const k = containers.find(x=>x.id===containerId);
if(!k) return;
const today = new Date().toLocaleDateString('en-CA');
const rows = (k.carRefs||[]).map(r => {
const c = customers.find(x=>x.id===r.customerId);
if(!c) return null;
const car = (c.cars||[]).find(x=>x.id===r.carId);
const carLabel = car ? [car.makeType, car.category].filter(Boolean).join(' ') : '-';
return {
nin: c.nin||'-',
name: c.name||'-',
address: c.location||'-',
postalCode: c.postalCode||'-',
passportCode: c.passportCode||'-',
phone: c.phone||'-',
email: c.email||'-',
carLabel: carLabel||'-'
};
}).filter(Boolean);
const rowsHtml = rows.length ? rows.map(row => `
<tr>
<td style="direction:ltr;">${escapeHtml(row.nin)}</td>
<td>${escapeHtml(row.name)}</td>
<td>${escapeHtml(row.address)}</td>
<td style="direction:ltr;">${escapeHtml(row.postalCode)}</td>
<td style="direction:ltr;">${escapeHtml(row.passportCode)}</td>
<td style="direction:ltr;">${escapeHtml(row.phone)}</td>
<td style="direction:ltr;">${escapeHtml(row.email)}</td>
<td>${escapeHtml(row.carLabel)}</td>
</tr>
`).join('') : `<tr><td colspan="8">لا توجد سيارات مرتبطة بهذه الحاوية</td></tr>`;
const html = `
<div class="doc-frame manifest-wide">
<div class="doc-topbar"></div>
<div class="manifest-header">
<div>
${true ? `<img src="${settings.logo||'logo.png'}" style="max-width:80px;max-height:64px;"><br>` : ''}
<div class="manifest-title">Customer Information - معلومات الزبائن</div>
<div class="inv-tagline">${escapeHtml(settings.businessName||'')}</div>
</div>
<div class="manifest-meta">
<b>Container N°:</b> ${escapeHtml(k.number||'-')}<br>
${k.vessel ? `<b>Vessel:</b> ${escapeHtml(k.vessel)}<br>` : ''}
${k.destination ? `<b>Destination:</b> ${escapeHtml(k.destination)}<br>` : ''}
${k.expectedDate ? `<b>ETA:</b> ${escapeHtml(k.expectedDate)}<br>` : ''}
<b>Date:</b> ${today}
</div>
</div>
<table class="manifest-table">
<tr>
<th>NIN</th><th>FULL NAME</th><th>ADRESS</th><th>CODE POSTAL</th>
<th>PASSPORT CODE</th><th>PHONE N°</th><th>EMAIL</th><th>CAR NAME AND COLOR</th>
</tr>
${rowsHtml}
</table>
<div class="inv-footer">${escapeHtml(settings.businessName||'')}${settings.phone ? ' · '+escapeHtml(settings.phone) : ''}</div>
</div>
`;
document.getElementById('printArea').innerHTML = html;
setTimeout(() => window.print(), 50);
}
/* ===== Customer documents (residence card, etc.) + container documents PDF ===== */
function customerDocsHtml(c){
const docs = c.docs || [];
return `
<div class="docs-section">
<div class="docs-title">وثائق أخرى (بطاقة الإقامة...)</div>
${docs.length ? docs.map(d => `
<div class="doc-row">
<img src="${d.img}" class="doc-thumb" data-view-doc="${c.id}|${d.id}">
<div class="doc-label">${escapeHtml(d.label||'وثيقة')}</div>
<div class="doc-actions">
<button class="btn btn-ghost btn-sm" data-view-doc="${c.id}|${d.id}">🔍</button>
<button class="btn btn-ghost btn-sm" data-download-doc="${c.id}|${d.id}">⬇</button>
${!c.archived ? `<button class="btn btn-danger-ghost btn-sm" data-delete-doc="${c.id}|${d.id}">حذف</button>` : ''}
</div>
</div>`).join('') : '<div class="docs-empty">لا توجد وثائق مضافة</div>'}
${!c.archived ? `<button class="btn btn-ghost btn-sm" data-add-doc="${c.id}" style="margin-top:6px;">＋ إضافة وثيقة</button>` : ''}
</div>`;
}
function addDocFormHtml(customerId){
const labels = ['بطاقة الإقامة','رخصة السياقة','وثيقة أخرى'];
return `
<h2>إضافة وثيقة</h2>
<div class="field"><label>اسم الوثيقة</label>
<input id="f_docLabel" list="dl_docLabel" value="بطاقة الإقامة">
<datalist id="dl_docLabel">${labels.map(x=>`<option value="${x}">`).join('')}</datalist>
</div>
<div class="field"><label>صورة الوثيقة</label><input type="file" id="f_docFile" accept="image/*"></div>
<div class="modal-actions">
<button class="btn btn-primary btn-block" id="saveDoc" data-customer="${customerId}">حفظ الوثيقة</button>
</div>`;
}
function findDoc(key){
const [cid, did] = key.split('|');
const c = customers.find(x=>x.id===cid);
const d = c && (c.docs||[]).find(x=>x.id===did);
return {c, d};
}
function downloadDataUrl(dataUrl, filename){
const a = document.createElement('a');
a.href = dataUrl; a.download = filename;
document.body.appendChild(a); a.click(); a.remove();
}
function safeName(s){ return String(s||'file').replace(/[^\w؀-ۿ-]+/g,'_'); }
function downloadDoc(key){
const {c, d} = findDoc(key);
if(!d) return;
downloadDataUrl(d.img, safeName(d.label)+'-'+safeName(c.name)+'.jpg');
showToast('تم تحميل الصورة');
}
/* ---------- PDF building (no external libraries) ---------- */
const PDF_W = 1240, PDF_H = 1754; // A4 at ~150dpi
function loadImg(src){
return new Promise((res, rej) => {
const im = new Image();
im.onload = () => res(im);
im.onerror = rej;
im.src = src;
});
}
function isArabicText(t){ return /[؀-ۿ]/.test(t||''); }
function drawFitted(ctx, text, x1, x2, y, size, weight, color){
text = (text===undefined||text===null||text==='') ? '-' : String(text);
const maxW = x2 - x1;
let fs = size;
ctx.font = `${weight} ${fs}px sans-serif`;
while(ctx.measureText(text).width > maxW && fs > 18){ fs -= 2; ctx.font = `${weight} ${fs}px sans-serif`; }
let t = text;
while(ctx.measureText(t).width > maxW && t.length > 3){ t = t.slice(0,-2); }
if(t !== text) t += '…';
ctx.fillStyle = color;
ctx.textBaseline = 'middle';
if(isArabicText(t)){ ctx.direction = 'rtl'; ctx.textAlign = 'right'; ctx.fillText(t, x2, y); }
else { ctx.direction = 'ltr'; ctx.textAlign = 'left'; ctx.fillText(t, x1, y); }
ctx.direction = 'ltr'; ctx.textAlign = 'left';
}
function newPageCanvas(){
const cv = document.createElement('canvas');
cv.width = PDF_W; cv.height = PDF_H;
const ctx = cv.getContext('2d');
ctx.fillStyle = '#fff'; ctx.fillRect(0,0,PDF_W,PDF_H);
return {cv, ctx};
}
function drawHeader(ctx, leftText, rightText){
ctx.fillStyle = '#16283D'; ctx.fillRect(0,0,PDF_W,110);
ctx.fillStyle = '#B8874B'; ctx.fillRect(0,110,PDF_W,6);
drawFitted(ctx, leftText, 60, 560, 55, 38, 'bold', '#ffffff');
drawFitted(ctx, rightText, 600, PDF_W-60, 55, 38, 'bold', '#ffffff');
}
function drawContained(ctx, img, bx, by, bw, bh){
const sc = Math.min(bw/img.width, bh/img.height);
const w = img.width*sc, h = img.height*sc;
const x = bx + (bw-w)/2, y = by + (bh-h)/2;
ctx.drawImage(img, x, y, w, h);
ctx.strokeStyle = '#D8DCE2'; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, h);
}
async function buildInfoPage(c, carLabels, k){
const {cv, ctx} = newPageCanvas();
drawHeader(ctx, 'Customer N° ' + (c.num||''), 'Container: ' + (k.number||'-'));
const bx = 70, bw = PDF_W-140, by = 150, bh = 740;
if(c.idPhoto){
try{ drawContained(ctx, await loadImg(c.idPhoto), bx, by, bw, bh); }catch(e){}
} else {
ctx.setLineDash([12,10]); ctx.strokeStyle = '#C7CBD1'; ctx.lineWidth = 3;
ctx.strokeRect(bx, by, bw, bh); ctx.setLineDash([]);
drawFitted(ctx, 'No ID / passport photo', bx+20, bx+bw-20, by+bh/2, 36, 'normal', '#9AA1A9');
}
const rows = [
['NIN', c.nin],
['FULL NAME', c.name],
['ADRESS', c.location],
['CODE POSTAL', c.postalCode],
['PASSPORT CODE', c.passportCode],
['PHONE N°', c.phone],
['EMAIL', c.email],
['CAR NAME AND COLOR', carLabels.join('  |  ')]
];
const rh = 88, ty = 930, labW = 400, tx1 = 70, tx2 = PDF_W-70;
rows.forEach((r, i) => {
const y = ty + i*rh;
ctx.fillStyle = '#F3F5F7'; ctx.fillRect(tx1, y, labW, rh);
ctx.strokeStyle = '#333'; ctx.lineWidth = 2;
ctx.strokeRect(tx1, y, tx2-tx1, rh);
ctx.beginPath(); ctx.moveTo(tx1+labW, y); ctx.lineTo(tx1+labW, y+rh); ctx.stroke();
drawFitted(ctx, r[0], tx1+18, tx1+labW-12, y+rh/2, 30, 'bold', '#16283D');
drawFitted(ctx, r[1], tx1+labW+22, tx2-22, y+rh/2, 32, 'normal', '#111');
});
return cv;
}
async function buildDocPage(c, d, k){
const {cv, ctx} = newPageCanvas();
drawHeader(ctx, d.label || 'Document', c.name || '');
try{ drawContained(ctx, await loadImg(d.img), 70, 160, PDF_W-140, PDF_H-160-70); }catch(e){}
return cv;
}
function canvasToJpegBytes(cv){
const b64 = cv.toDataURL('image/jpeg', 0.88).split(',')[1];
const bin = atob(b64);
const u = new Uint8Array(bin.length);
for(let i=0;i<bin.length;i++) u[i] = bin.charCodeAt(i);
return {bytes:u, w:cv.width, h:cv.height};
}
function buildPdf(pages){
const enc = new TextEncoder();
const parts = []; let pos = 0; const offsets = {};
const push = x => { const u = typeof x === 'string' ? enc.encode(x) : x; parts.push(u); pos += u.length; };
const PW = 595.28, PH = 841.89;
push('%PDF-1.4\n');
offsets[1] = pos; push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
const kids = pages.map((_, i) => `${3+i*3} 0 R`).join(' ');
offsets[2] = pos; push(`2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>\nendobj\n`);
pages.forEach((p, i) => {
const pn = 3+i*3, cn = 4+i*3, im = 5+i*3;
offsets[pn] = pos;
push(`${pn} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im0 ${im} 0 R >> >> /Contents ${cn} 0 R >>\nendobj\n`);
const content = `q ${PW} 0 0 ${PH} 0 0 cm /Im0 Do Q`;
offsets[cn] = pos;
push(`${cn} 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`);
offsets[im] = pos;
push(`${im} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`);
push(p.bytes);
push('\nendstream\nendobj\n');
});
const total = 3 + pages.length*3;
const xrefPos = pos;
let xref = `xref\n0 ${total}\n0000000000 65535 f \n`;
for(let n=1; n<total; n++) xref += String(offsets[n]).padStart(10,'0') + ' 00000 n \n';
push(xref);
push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);
return new Blob(parts, {type:'application/pdf'});
}
async function exportContainerDocs(containerId){
const k = containers.find(x=>x.id===containerId);
if(!k) return;
const groups = [];
(k.carRefs||[]).forEach(r => {
const c = customers.find(x=>x.id===r.customerId);
if(!c || c.isStock) return;
const car = (c.cars||[]).find(x=>x.id===r.carId);
const label = car ? [car.makeType, car.category].filter(Boolean).join(' ') : '';
let g = groups.find(x=>x.c.id===c.id);
if(!g){ g = {c, cars:[]}; groups.push(g); }
if(label) g.cars.push(label);
});
if(!groups.length){ showToast('لا يوجد زبائن في هذه الحاوية'); return; }
const missing = groups.filter(g => !g.c.idPhoto && !(g.c.docs||[]).length).map(g => g.c.name);
if(missing.length && !confirm('هؤلاء الزبائن بلا أي وثيقة:\n' + missing.join('\n') + '\n\nمتابعة وإنشاء الملف؟')) return;
showToast('جارٍ إنشاء الملف...');
try{
const pages = [];
for(const g of groups){
pages.push(canvasToJpegBytes(await buildInfoPage(g.c, g.cars, k)));
for(const d of (g.c.docs||[])){
pages.push(canvasToJpegBytes(await buildDocPage(g.c, d, k)));
}
}
const blob = buildPdf(pages);
const url = URL.createObjectURL(blob);
downloadDataUrl(url, 'container-' + safeName(k.number) + '-documents.pdf');
setTimeout(()=>URL.revokeObjectURL(url), 15000);
showToast('تم إنشاء الملف (' + pages.length + ' صفحة)');
}catch(err){
showToast('تعذّر إنشاء الملف');
}
}
function downloadIdPhoto(customerId){
const c = customers.find(x=>x.id===customerId);
if(!c || !c.idPhoto) return;
const a = document.createElement('a');
a.href = c.idPhoto;
a.download = 'ID-' + (c.name||'customer').replace(/[^\w\u0600-\u06FF-]+/g,'_') + '.jpg';
document.body.appendChild(a);
a.click();
a.remove();
showToast('تم تحميل الصورة');
}
function openHistoryModal(custId, carId){
const c = customers.find(x=>x.id===custId);
const car = c.cars.find(x=>x.id===carId);
const typeLabels = {customer:'من الزبون', seller:'للبائع الصيني', shipper:'لشركة الشحن', customs:'للجمركة'};
const typeCurrency = {customer:'دج', seller:'$', shipper:'$', customs:'دج'};
let rows = [];
(isSup() ? ['customer'] : ['customer','seller','shipper','customs']).forEach(type => {
(car.payments[type]||[]).forEach((p, idx) => {
rows.push({type, idx, amount:p.amount, datetime:p.datetime, auto:!!(p.containerId || p.archiveContainerId)});
});
});
rows.sort((a,b) => (b.datetime||'').localeCompare(a.datetime||''));
const rowsHtml = rows.length ? rows.map(row => `
<div style="display:flex;justify-content:space-between;align-items:center;padding:10px 0;border-bottom:1px solid var(--border);">
<div>
<div style="font-size:13.5px;font-weight:600;">${typeLabels[row.type]} — ${fmt(row.amount, typeCurrency[row.type])}${row.auto ? ' <span class="ctr-tag">تلقائي من الحاوية</span>' : ''}</div>
<div style="font-size:11.5px;color:var(--muted);">${row.datetime||'بدون تاريخ'}</div>
</div>
<button class="btn btn-danger-ghost btn-sm" data-delete-payment="${custId}|${carId}|${row.type}|${row.idx}">حذف</button>
</div>
`).join('') : `<p style="color:var(--muted);">لا توجد دفعات مسجلة بعد</p>`;
openModal(`
<h2>سجل الدفعات</h2>
${rowsHtml}
`);
}
function settingsModalHtml(){
const s = settings;
return `
<h2>إعدادات المكتب</h2>
<p style="font-size:12px;color:var(--muted);margin-top:-8px;">تظهر هذه المعلومات في كل فاتورة تطبعها</p>
<div class="field"><label>اسم المكتب</label><input id="s_businessName" value="${escapeHtml(s.businessName)}" placeholder="مثال: AutoMoto Nabil"></div>
<div class="field"><label>الوصف (اختياري)</label><input id="s_tagline" value="${escapeHtml(s.tagline)}" placeholder="مثال: وساطة شراء سيارات باحترافية"></div>
<div class="field"><label>اسم الوسيط (اسمك)</label><input id="s_brokerName" value="${escapeHtml(s.brokerName)}"></div>
<div class="field"><label>رقم جواز السفر / بطاقة التعريف الخاص بك</label><input id="s_brokerDoc" value="${escapeHtml(s.brokerDoc)}"></div>
<div class="field"><label>العنوان</label><input id="s_address" value="${escapeHtml(s.address)}"></div>
<div class="field"><label>رقم(أرقام) الهاتف</label><input id="s_phone" value="${escapeHtml(s.phone)}"></div>
<div class="field"><label>رقم التسجيل</label><input id="s_regNumber" value="${escapeHtml(s.regNumber)}"></div>
<div class="field">
<label>شعار المكتب (صورة)</label>
<input type="file" id="s_logoFile" accept="image/*">
${s.logo ? `<img src="${s.logo}" class="logo-preview">` : ''}
</div>
<div class="field"><label>رقم الفاتورة القادمة</label><input type="number" id="s_nextInvoice" value="${s.nextInvoiceNumber}"></div>
<div class="modal-actions">
<button class="btn btn-primary btn-block" id="saveSettings">حفظ الإعدادات</button>
</div>
`;
}
function customerFormHtml(existing){
const c = existing || {name:'',location:'',phone:'',nin:'',postalCode:'',passportCode:'',email:''};
return `
<h2>${existing?'تعديل بيانات الزبون':'زبون جديد'}</h2>
<div class="field"><label>Full Name</label><input id="f_name" value="${escapeHtml(c.name)}" placeholder="مثال: أحمد بن علي"></div>
<div class="field"><label>Address</label><input id="f_location" value="${escapeHtml(c.location)}" placeholder="مثال: وهران"></div>
<div class="field-row">
<div class="field"><label>NIN</label><input id="f_nin" value="${escapeHtml(c.nin||'')}" placeholder="رقم التعريف الوطني"></div>
<div class="field"><label>Code Postal</label><input id="f_postalCode" value="${escapeHtml(c.postalCode||'')}" placeholder="مثال: 16000"></div>
</div>
<div class="field"><label>Passport Code</label><input id="f_passportCode" value="${escapeHtml(c.passportCode||'')}" placeholder="رقم جواز السفر"></div>
<div class="field-row">
<div class="field"><label>Phone N°</label><input id="f_phone" value="${escapeHtml(c.phone)}" placeholder="0555 xx xx xx"></div>
<div class="field"><label>Email</label><input type="email" id="f_email" value="${escapeHtml(c.email||'')}" placeholder="example@mail.com"></div>
</div>
${!existing ? `
<div class="section-title">السيارة الأولى (اختياري، يمكن إضافتها لاحقًا)</div>
${carFormFields()}
` : ''}
<div class="modal-actions">
<button class="btn btn-primary btn-block" id="saveCustomer">${existing?'حفظ التعديلات':'إضافة الزبون'}</button>
</div>
`;
}
function carFormFields(existing){
const car = existing || {};
const v = k => existing ? (car[k]===undefined||car[k]===null?'':car[k]) : '';
const includesCustoms = !!car.includesCustoms;
const isNew = !existing;
return `
<div class="field-row">
<div class="field">
<label>Car Type</label>
<input list="dl_makeType" id="f_makeType" value="${escapeHtml(v('makeType'))}" placeholder="مثال: تويوتا">
<datalist id="dl_makeType">${getSuggestions('makeType').map(x=>`<option value="${escapeHtml(x)}">`).join('')}</datalist>
</div>
<div class="field">
<label>Category</label>
<input list="dl_category" id="f_category" value="${escapeHtml(v('category'))}" placeholder="مثال: كورولا 2023">
<datalist id="dl_category">${getSuggestions('category').map(x=>`<option value="${escapeHtml(x)}">`).join('')}</datalist>
</div>
</div>
<div class="field"><label>السعر الإجمالي المتفق عليه مع الزبون - دج (يشمل السيارة والشحن)</label><input type="number" id="f_customerPriceDZD" value="${v('customerPriceDZD')}"></div>
<div class="field">
<label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
<input type="checkbox" id="f_includesCustoms" style="width:auto;" ${includesCustoms?'checked':''}>
السعر يشمل رسوم الجمركة
</label>
</div>
<div id="customsFields" class="ownerOnly" style="display:${includesCustoms?'block':'none'}">
<div class="field-row">
<div class="field"><label>سعر الجمركة المتوقع (دج)</label><input type="number" id="f_customsCostActual" value="${v('customsCostActual')}"></div>
${isNew ? `<div class="field"><label>دفعة جمركة أولى الآن (دج)</label><input type="number" id="f_initialCustoms" placeholder="0"></div>` : ''}
</div>
</div>
<div class="ownerOnly">
<div class="section-title">التكلفة الفعلية (ما تدفعه أنت)</div>
<div class="field-row">
<div class="field"><label>تكلفة السيارة الفعلية ($)</label><input type="number" id="f_carCostActual" value="${v('carCostActual')}"></div>
<div class="field"><label>سعر صرف السيارة (دج مقابل 1$)</label><input type="number" id="f_carExchangeRate" value="${v('carExchangeRate')}"></div>
</div>
<div class="field-row">
${(()=>{
const ctr = existing ? containerForCar(existing.id) : null;
if(ctr){
return `<div class="field" style="grid-column:1/-1;background:#f7f8fa;border-radius:10px;padding:10px 12px;font-size:13px;">
<b>الشحن محسوب من الحاوية ${escapeHtml(ctr.number||'')}</b><br>
نصيب السيارة: ${fmt(containerShare(ctr),'$')} ${Number(ctr.rate)>0?' · سعر الصرف: '+fmt(ctr.rate,'دج/$'):''}<br>
<span style="color:var(--muted);">يتغير من تعديل الحاوية نفسها.</span>
</div>`;
}
return `<div class="field"><label>تكلفة الشحن الفعلية ($) - تقريبية</label><input type="number" id="f_shippingCostActual" value="${v('shippingCostActual')}"></div>
<div class="field"><label>سعر صرف الشحن (دج مقابل 1$)</label><input type="number" id="f_shippingExchangeRate" value="${v('shippingExchangeRate')}"></div>`;
})()}
</div>
</div>
${isNew ? `
<div class="section-title">دفعة أولى (اختياري، يمكن إضافتها لاحقًا)</div>
<div class="field"><label>دفعة من الزبون الآن (دج)</label><input type="number" id="f_initialCustomer" placeholder="0"></div>
<div class="field-row ownerOnly">
<div class="field"><label>دفعة للبائع الصيني الآن ($)</label><input type="number" id="f_initialSeller" placeholder="0"></div>
<div class="field"><label>دفعة لشركة الشحن الآن ($)</label><input type="number" id="f_initialShipper" placeholder="0"></div>
</div>
` : ''}
<div class="field"><label>ملاحظات</label><textarea id="f_notes" rows="2">${escapeHtml(v('notes'))}</textarea></div>
`;
}
function readCarForm(){
const includesCustoms = document.getElementById('f_includesCustoms').checked;
const data = {
makeType: document.getElementById('f_makeType').value.trim(),
category: document.getElementById('f_category').value.trim(),
customerPriceDZD: parseFloat(document.getElementById('f_customerPriceDZD').value)||0,
includesCustoms,
customsCostActual: includesCustoms ? (parseFloat(document.getElementById('f_customsCostActual').value)||0) : 0,
carExchangeRate: parseFloat(document.getElementById('f_carExchangeRate').value)||0,
carCostActual: parseFloat(document.getElementById('f_carCostActual').value)||0,
notes: document.getElementById('f_notes').value.trim()
};
const shipCostEl = document.getElementById('f_shippingCostActual');
if(shipCostEl){
data.shippingCostActual = parseFloat(shipCostEl.value)||0;
data.shippingExchangeRate = parseFloat(document.getElementById('f_shippingExchangeRate').value)||0;
}
const initCustomerEl = document.getElementById('f_initialCustomer');
if(initCustomerEl){
const ts = nowStr();
const payments = {customer:[], seller:[], shipper:[], customs:[]};
const iCustomer = parseFloat(initCustomerEl.value)||0;
const iSeller = parseFloat(document.getElementById('f_initialSeller').value)||0;
const iShipper = parseFloat(document.getElementById('f_initialShipper').value)||0;
if(iCustomer > 0) payments.customer.push({amount:iCustomer, datetime:ts});
if(iSeller > 0) payments.seller.push({amount:iSeller, datetime:ts});
if(iShipper > 0) payments.shipper.push({amount:iShipper, datetime:ts});
if(includesCustoms){
const customsEl = document.getElementById('f_initialCustoms');
const iCustoms = customsEl ? (parseFloat(customsEl.value)||0) : 0;
if(iCustoms > 0) payments.customs.push({amount:iCustoms, datetime:ts});
}
data.payments = payments;
}
if(isSup()){
['customsCostActual','carExchangeRate','carCostActual','shippingCostActual','shippingExchangeRate'].forEach(k => delete data[k]);
if(data.payments){ data.payments.seller = []; data.payments.shipper = []; data.payments.customs = []; }
}
return data;
}
function containerFormHtml(existing){
const k = existing || {number:'', price:'', expectedDate:'', notes:'', carRefs:[]};
const currentRefs = k.carRefs || [];
const currentKeySet = new Set(currentRefs.map(r => r.customerId+'|'+r.carId));
const assignedElsewhere = new Set();
containers.forEach(cont => {
if(existing && cont.id === existing.id) return;
(cont.carRefs||[]).forEach(r => assignedElsewhere.add(r.customerId+'|'+r.carId));
});
const options = [];
customers.filter(c=>!c.archived).forEach(c => {
(c.cars||[]).forEach(car => {
const key = c.id+'|'+car.id;
if(assignedElsewhere.has(key) && !currentKeySet.has(key)) return;
const label = [car.makeType, car.category].filter(Boolean).join(' - ') || 'سيارة بدون تفاصيل';
options.push({key, customerName:c.name, carLabel:label});
});
});
return `
<h2>${existing?'تعديل بيانات الحاوية':'حاوية جديدة'}</h2>
<div class="field"><label>رقم الحاوية</label><input id="f_containerNumber" value="${escapeHtml(k.number)}" placeholder="مثال: MSKU1234567"></div>
<div class="field-row ownerOnly">
<div class="field"><label>ثمن الحاوية ($)</label><input type="number" id="f_containerPrice" value="${k.price||''}"></div>
<div class="field"><label>سعر الدولار المرجعي (دج)</label><input type="number" id="f_containerRate" value="${k.rate||''}"></div>
</div>
<div id="containerSharePreview" class="ownerOnly" style="font-size:13px;color:var(--navy);background:#f7f8fa;border-radius:10px;padding:8px 12px;margin-bottom:12px;"></div>
<div class="field-row"><div class="field" style="flex:1"><label>اسم السفينة</label><input id="f_containerVessel" list="vesselList" value="${escapeHtml(k.vessel||'')}" placeholder="مثال: MSC AURORA"><datalist id="vesselList">${Array.from(new Set(containers.map(c=>(c.vessel||'').trim()).filter(Boolean))).map(v=>`<option value="${escapeHtml(v)}">`).join('')}</datalist></div><div class="field" style="flex:1"><label>وجهة الحاوية</label><input id="f_containerDest" list="destList" value="${escapeHtml(k.destination||'')}" placeholder="مثال: وهران / الجزائر"><datalist id="destList">${Array.from(new Set(containers.map(c=>(c.destination||'').trim()).filter(Boolean))).map(v=>`<option value="${escapeHtml(v)}">`).join('')}</datalist></div></div>
<div class="field"><label>التاريخ المتوقع للوصول</label><input type="date" id="f_containerDate" value="${k.expectedDate||''}"></div>
<div class="field">
<label>السيارات في هذه الحاوية</label>
${options.length === 0 ? '<p style="font-size:12.5px;color:var(--muted);">لا يوجد سيارات متاحة لإضافتها (كل السيارات موزّعة على حاويات أخرى بالفعل)</p>' : `
<div style="max-height:260px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:8px 10px;">
${options.map(o => `
<label style="display:flex;align-items:center;gap:8px;padding:6px 0;cursor:pointer;font-size:14px;">
<input type="checkbox" class="f_containerCar" value="${o.key}" style="width:auto;" ${currentKeySet.has(o.key)?'checked':''}>
<span>${escapeHtml(o.customerName)} <span style="color:var(--muted);">— ${escapeHtml(o.carLabel)}</span></span>
</label>
`).join('')}
</div>
`}
</div>
<div class="field ownerOnly">
<label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
<input type="checkbox" id="f_containerPaid" style="width:auto;" ${k.paid?'checked':''}>
تم دفع ثمن الحاوية
</label>
</div>
<div class="field"><label>ملاحظات</label><textarea id="f_containerNotes" rows="2">${escapeHtml(k.notes||'')}</textarea></div>
<div class="modal-actions">
<button class="btn btn-primary btn-block" id="saveContainer" ${existing?`data-editing="${existing.id}"`:''}>${existing?'حفظ التعديلات':'إضافة الحاوية'}</button>
</div>
`;
}
function readContainerForm(){
const checked = Array.from(document.querySelectorAll('.f_containerCar:checked')).map(el=>el.value);
const carRefs = checked.map(key => {
const [customerId, carId] = key.split('|');
return {customerId, carId};
});
const _out = {
number: document.getElementById('f_containerNumber').value.trim(),
price: parseFloat(document.getElementById('f_containerPrice').value)||0,
rate: parseFloat(document.getElementById('f_containerRate').value)||0,
expectedDate: document.getElementById('f_containerDate').value,
vessel: document.getElementById('f_containerVessel').value.trim(),
destination: document.getElementById('f_containerDest').value.trim(),
notes: document.getElementById('f_containerNotes').value.trim(),
paid: document.getElementById('f_containerPaid').checked,
carRefs: carRefs
};
if(isSup()){ delete _out.price; delete _out.rate; delete _out.paid; }
return _out;
}
const VESSEL_COLORS = ['#2563EB','#9333EA','#0D9488','#D97706','#DB2777','#4F46E5','#65A30D','#0891B2','#B45309','#7C3AED'];
function vesselKey(n){ return String(n||'').trim().toLowerCase().replace(/\s+/g,' '); }
function vesselColor(n){
const key = vesselKey(n); if(!key) return null;
const names = [];
containers.forEach(k => { const v = vesselKey(k.vessel); if(v && !names.includes(v)) names.push(v); });
names.sort();
return VESSEL_COLORS[names.indexOf(key) % VESSEL_COLORS.length];
}
function daysLeftText(dateStr){
const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr||'');
if(!m) return '';
const now = new Date();
const d = Math.round((Date.UTC(+m[1],+m[2]-1,+m[3]) - Date.UTC(now.getFullYear(),now.getMonth(),now.getDate()))/86400000);
if(d > 1) return 'باقي '+d+' يوم';
if(d === 1) return 'باقي يوم واحد (غدًا)';
if(d === 0) return 'تصل اليوم';
if(d === -1) return 'تأخرت يومًا';
return 'تأخرت '+(-d)+' يوم';
}
function renderContainerList(){
const q = document.getElementById('searchBox').value.trim().toLowerCase();
const list = document.getElementById('containerList');
const pool = containers.filter(k => !!k.archived === containerArchiveView);
const filtered = pool.filter(k => !q || (k.number||'').toLowerCase().includes(q) || (k.vessel||'').toLowerCase().includes(q) || (k.destination||'').toLowerCase().includes(q) || String(k.num||'') === q.replace('#','') || (k.carRefs||[]).some(r => { const c = customers.find(x=>x.id===r.customerId); return c && !c.isStock && ((c.name||'').toLowerCase().includes(q) || (c.phone||'').includes(q)); }));
if(pool.length === 0){
list.innerHTML = containerArchiveView
? `<div class="empty"><div class="big">📦</div>لا توجد حاويات في الأرشيف</div>`
: `<div class="empty"><div class="big">📦</div>لا توجد حاويات بعد<br>اضغط "حاوية جديدة" للبدء</div>`;
return;
}
if(filtered.length === 0){
list.innerHTML = `<div class="empty">لا توجد نتائج مطابقة</div>`;
return;
}
filtered.sort((a,b) => {
const da = a.expectedDate||'', db = b.expectedDate||'';
if(!da && !db) return (a.num||0)-(b.num||0);
if(!da) return 1;
if(!db) return -1;
if(da !== db) return containerArchiveView ? db.localeCompare(da) : da.localeCompare(db);
return (a.num||0)-(b.num||0);
});
list.innerHTML = filtered.map(k => {
const names = (k.carRefs||[]).map(r => {
const c = customers.find(x=>x.id===r.customerId);
if(!c) return null;
const car = (c.cars||[]).find(x=>x.id===r.carId);
const label = car ? [car.makeType, car.category].filter(Boolean).join(' - ') : '';
return c.name + (label ? ' - ' + label : '');
}).filter(Boolean);
return `
<div class="container-card ${isSup() ? '' : (k.paid?'paid':'unpaid')} ${k.vessel?'has-vessel':''} ${openContainerId===k.id?'open':''}" ${k.vessel?`style="border-left-color:${vesselColor(k.vessel)}"`:''}>
<div class="container-head" data-toggle-container="${k.id}">
<div>
<h3 style="margin:0;font-size:15.5px;"><span class="num-tag">${k.num||''}</span>📦 ${escapeHtml(k.number||'بدون رقم')}${k.vessel ? ` <span class="vessel-tag" style="margin-right:6px;background:${vesselColor(k.vessel)}">🚢 ${escapeHtml(k.vessel)}</span>` : ''}${k.destination ? ` <span class="dest-tag">📍 ${escapeHtml(k.destination)}</span>` : ''}</h3>
<div style="font-size:12px;color:var(--muted);margin-top:2px;line-height:1.7;">${k.expectedDate ? 'الوصول المتوقع: '+escapeHtml(k.expectedDate)+(k.archived?'':' <b style="color:var(--navy);">· '+daysLeftText(k.expectedDate)+'</b>') : ''}${k.archived ? ' · <span style="color:var(--muted);font-weight:600;">مؤرشفة</span>' : ''}</div>
</div>
<div class="right">
<div class="ownerOnly" style="font-weight:700;color:var(--gold);font-size:14px;white-space:nowrap;">${fmt(k.price,'$')}</div>
<span class="chev">▾</span>
</div>
</div>
<div class="container-body">
<div class="ownerOnly" style="margin-bottom:8px;"><span class="badge ${k.paid?'ok':'due'}">${k.paid?'✓ تم الدفع':'لم يتم الدفع'}</span></div>
${!isSup() && liveRefs(k).length && k.price ? `<div style="font-size:13px;color:var(--navy);background:#f7f8fa;border-radius:10px;padding:8px 12px;margin-bottom:8px;">نصيب كل سيارة: ${fmt(k.price,'$')} ÷ ${liveRefs(k).length} = <b>${fmt(containerShare(k),'$')}</b>${Number(k.rate)>0 ? ` · سعر الدولار: <b>${fmt(k.rate,'دج')}</b>` : ' · <span style="color:var(--coral);">لم يُحدد سعر الدولار</span>'}</div>` : ''}
${names.length ? `<div class="container-customers">${names.map(n=>`<span class="customer-chip">${escapeHtml(n)}</span>`).join('')}</div>` : '<p style="font-size:12.5px;color:var(--muted);margin:8px 0 0;">لا يوجد زبائن مرتبطون</p>'}
${k.notes ? `<div class="notes">${escapeHtml(k.notes)}</div>` : ''}
<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;">
<button class="btn ${k.paid?'btn-ghost':'btn-gold'} btn-sm ownerOnly" style="flex:1" data-toggle-paid="${k.id}">${k.paid?'إلغاء حالة الدفع':'💵 تم الدفع'}</button>
<button class="btn btn-ghost btn-sm" style="flex:1" data-print-container="${k.id}">🖨 قائمة الشحن (PDF)</button>
<button class="btn btn-ghost btn-sm" style="flex:1" data-docs-container="${k.id}">📄 وثائق الزبائن (PDF)</button>
${k.archived ? `
<button class="btn btn-ghost btn-sm ownerOnly" style="flex:1" data-restore-container="${k.id}">↩ استعادة من الأرشيف</button>
<button class="btn btn-danger-ghost btn-sm ownerOnly" style="flex:1" data-delete-container="${k.id}">حذف نهائي</button>
` : `
<button class="btn btn-ghost btn-sm" style="flex:1" data-edit-container="${k.id}">تعديل</button>
<button class="btn btn-gold btn-sm ownerOnly" style="flex:1" data-archive-container="${k.id}">📦 أرشفة الحاوية</button>
<button class="btn btn-danger-ghost btn-sm ownerOnly" style="flex:1" data-delete-container="${k.id}">حذف</button>
`}
</div>
</div>
</div>`;
}).join('');
}
function getSuggestions(field){
const set = new Set();
customers.forEach(c => (c.cars||[]).forEach(car => {
if(car[field]) set.add(car[field]);
}));
return Array.from(set);
}
function nowStr(){
const d = new Date();
const date = d.toLocaleDateString('en-GB');
const time = d.toLocaleTimeString('en-GB', {hour:'2-digit', minute:'2-digit'});
return date + ' ' + time;
}
document.getElementById('mainAddBtn').addEventListener('click', () => {
if(viewMode === 'containers') openModal(containerFormHtml(null));
else if(viewMode === 'stock'){ getStock(true); openModal(`<h2>سيارة جديدة للمخزون</h2>${carFormFields()}<div class="field"><label>عدد السيارات من هذا النوع</label><input type="number" id="f_stockQty" value="1" min="1" max="50"></div><div class="modal-actions"><button class="btn btn-primary btn-block" id="saveCar" data-customer="${STOCK_ID}">إضافة للمخزون</button></div>`); }
else openModal(customerFormHtml(null));
});
document.getElementById('searchBox').addEventListener('input', () => {
if(viewMode === 'containers') renderContainerList();
else if(viewMode === 'stock') renderStock();
else renderList();
});
document.querySelectorAll('.tab-btn').forEach(btn => {
btn.addEventListener('click', () => {
viewMode = btn.dataset.view;
document.querySelectorAll('.tab-btn').forEach(b=>b.classList.toggle('active', b===btn));
document.getElementById('customerList').style.display = viewMode==='customers' ? '' : 'none';
document.getElementById('containerList').style.display = viewMode==='containers' ? '' : 'none';
document.getElementById('stockList').style.display = viewMode==='stock' ? '' : 'none';
document.getElementById('mainAddBtn').textContent = viewMode==='customers' ? '+ زبون جديد' : viewMode==='stock' ? '+ سيارة للمخزون' : '+ حاوية جديدة';
document.getElementById('mainAddBtn').classList.toggle('ownerOnly', viewMode==='stock');
document.getElementById('searchBox').placeholder = viewMode==='customers' ? 'ابحث بالاسم أو الهاتف...' : viewMode==='stock' ? 'ابحث بنوع السيارة...' : 'ابحث برقم الحاوية أو السفينة أو الوجهة أو الزبون...';
document.getElementById('searchBox').value = '';
updateArchiveToggleLabel();
render();
});
});
document.getElementById('archiveToggleBtn').addEventListener('click', () => {
if(viewMode === 'customers') customerArchiveView = !customerArchiveView;
else containerArchiveView = !containerArchiveView;
openCustomerId = null;
updateArchiveToggleLabel();
render();
});
document.getElementById('settingsBtn').addEventListener('click', () => {
openModal(settingsModalHtml());
});
document.getElementById('exportBtn').addEventListener('click', exportBackup);
document.getElementById('importBtn').addEventListener('click', () => {
document.getElementById('importFile').click();
});
document.getElementById('importFile').addEventListener('change', (e) => {
const file = e.target.files[0];
if(file) importBackup(file);
e.target.value = '';
});
document.getElementById('idPhotoInput').addEventListener('change', async (e) => {
const file = e.target.files[0];
const custId = e.target.dataset.customer;
if(!file || !custId) return;
try{
const dataUrl = await compressImage(file, 1400, 0.82);
const c = customers.find(x=>x.id===custId);
const prev = c.idPhoto;
c.idPhoto = dataUrl;
const ok = await saveData();
if(!ok){
if(prev === undefined) delete c.idPhoto; else c.idPhoto = prev;
render();
return;
}
render();
showToast('تم حفظ صورة الهوية');
}catch(err){
showToast('تعذّر معالجة الصورة');
}
e.target.value = '';
});
document.getElementById('overlay').addEventListener('click', (e) => {
if(e.target.id === 'overlay') closeModal();
});
function updateContainerPreview(){
const box = document.getElementById('containerSharePreview');
if(!box) return;
const price = parseFloat(document.getElementById('f_containerPrice').value)||0;
const rate = parseFloat(document.getElementById('f_containerRate').value)||0;
const n = document.querySelectorAll('.f_containerCar:checked').length;
if(!n){ box.textContent = 'اختر السيارات لحساب نصيب كل سيارة'; return; }
const share = round2(price/n);
box.textContent = `نصيب كل سيارة: ${fmt(price,'$')} ÷ ${n} = ${fmt(share,'$')}` + (rate>0 ? ` (≈ ${fmt(Math.round(share*rate),'دج')})` : '');
}
document.getElementById('modalBody').addEventListener('input', updateContainerPreview);
document.getElementById('modalBody').addEventListener('change', (e) => {
if(e.target.id === 'f_includesCustoms'){
const box = document.getElementById('customsFields');
if(box) box.style.display = e.target.checked ? 'block' : 'none';
}
});
document.getElementById('modalBody').addEventListener('click', async (e) => {
if(e.target.id === 'closeModal'){ closeModal(); return; }
if(e.target.id === 'downloadDocBtn'){ downloadDoc(e.target.dataset.key); return; }
if(e.target.id === 'saveDoc'){
const custId = e.target.dataset.customer;
const c = customers.find(x=>x.id===custId);
const file = document.getElementById('f_docFile').files[0];
const label = document.getElementById('f_docLabel').value.trim() || 'وثيقة';
if(!file){ showToast('اختر صورة الوثيقة أولاً'); return; }
try{
const img = await compressImage(file, 1400, 0.82);
c.docs = c.docs || [];
const newDoc = {id: uid(), label, img, added: nowStr()};
c.docs.push(newDoc);
openCustomerId = custId;
const ok = await saveData();
if(!ok){ c.docs = c.docs.filter(x=>x.id!==newDoc.id); return; }
closeModal();
render();
showToast('تمت إضافة الوثيقة');
}catch(err){
showToast('تعذّر قراءة الصورة');
}
return;
}
if(e.target.id === 'downloadIdBtn'){ downloadIdPhoto(e.target.dataset.customer); return; }
if(e.target.id === 'saveSettings'){
settings.businessName = document.getElementById('s_businessName').value.trim();
settings.tagline = document.getElementById('s_tagline').value.trim();
settings.brokerName = document.getElementById('s_brokerName').value.trim();
settings.brokerDoc = document.getElementById('s_brokerDoc').value.trim();
settings.address = document.getElementById('s_address').value.trim();
settings.phone = document.getElementById('s_phone').value.trim();
settings.regNumber = document.getElementById('s_regNumber').value.trim();
settings.nextInvoiceNumber = parseInt(document.getElementById('s_nextInvoice').value) || settings.nextInvoiceNumber;
const logoFile = document.getElementById('s_logoFile').files[0];
if(logoFile){
try{ settings.logo = await compressImage(logoFile, 300, 0.85); }catch(e){}
}
saveSettings();
closeModal();
showToast('تم حفظ الإعدادات');
return;
}
if(e.target.id === 'saveCustomer'){
const name = document.getElementById('f_name').value.trim();
if(!name){ showToast('الرجاء إدخال اسم الزبون'); return; }
const location = document.getElementById('f_location').value.trim();
const phone = document.getElementById('f_phone').value.trim();
const nin = document.getElementById('f_nin').value.trim();
const postalCode = document.getElementById('f_postalCode').value.trim();
const passportCode = document.getElementById('f_passportCode').value.trim();
const email = document.getElementById('f_email').value.trim();
if(e.target.dataset.editing){
const c = customers.find(x=>x.id===e.target.dataset.editing);
c.name = name; c.location = location; c.phone = phone;
c.nin = nin; c.postalCode = postalCode; c.passportCode = passportCode; c.email = email;
} else {
const newCustomer = {id: uid(), num: nextNum(customers), name, location, phone, nin, postalCode, passportCode, email, cars: []};
const hasCarData = document.getElementById('f_customerPriceDZD');
if(hasCarData && parseFloat(hasCarData.value) > 0){
const carData = readCarForm();
carData.id = uid();
carData.dateAdded = nowStr();
newCustomer.cars.push(carData);
}
customers.push(newCustomer);
openCustomerId = newCustomer.id;
}
await saveData();
closeModal();
render();
showToast('تم الحفظ');
}
if(e.target.id === 'saveCar'){
const custId = e.target.dataset.customer;
const carId = e.target.dataset.car;
const c = customers.find(x=>x.id===custId);
const carData = readCarForm();
if(carId){
const idx = c.cars.findIndex(x=>x.id===carId);
c.cars[idx] = {...c.cars[idx], ...carData};
} else {
const qtyEl = document.getElementById('f_stockQty');
const qty = (custId===STOCK_ID && qtyEl) ? Math.min(50, Math.max(1, parseInt(qtyEl.value)||1)) : 1;
const stamp = nowStr();
for(let i=0;i<qty;i++){
const cd = JSON.parse(JSON.stringify(carData));
cd.id = uid(); cd.dateAdded = stamp;
c.cars.push(cd);
}
if(qty>1) showToast('تمت إضافة '+qty+' سيارات');
}
openCustomerId = custId;
await saveData();
closeModal();
render();
showToast('تم الحفظ');
}
if(e.target.id === 'savePayment'){
const [custId, carId, type] = e.target.dataset.target.split('|');
const amount = parseFloat(document.getElementById('f_paymentAmount').value)||0;
if(amount <= 0){ showToast('الرجاء إدخال مبلغ صحيح'); return; }
const c = customers.find(x=>x.id===custId);
const car = c.cars.find(x=>x.id===carId);
if(!car.payments) car.payments = {customer:[],seller:[],shipper:[],customs:[]};
if(!car.payments[type]) car.payments[type] = [];
car.payments[type].push({amount, datetime: nowStr()});
openCustomerId = custId;
await saveData();
closeModal();
render();
showToast('تمت إضافة الدفعة');
}
if(e.target.closest('[data-delete-payment]')){
const btn = e.target.closest('[data-delete-payment]');
const [custId, carId, type, idx] = btn.dataset.deletePayment.split('|');
if(!confirm('حذف هذه الدفعة؟')) return;
const c = customers.find(x=>x.id===custId);
const car = c.cars.find(x=>x.id===carId);
car.payments[type].splice(Number(idx), 1);
openCustomerId = custId;
await saveData();
render();
openHistoryModal(custId, carId);
showToast('تم حذف الدفعة');
}
if(e.target.id === 'confirmDeleteCustomer'){
customers = customers.filter(x=>x.id!==e.target.dataset.customer);
await saveData();
closeModal();
render();
showToast('تم حذف الزبون');
}
if(e.target.id === 'confirmDeleteCar'){
const c = customers.find(x=>x.id===e.target.dataset.customer);
c.cars = c.cars.filter(x=>x.id!==e.target.dataset.car);
await saveData();
closeModal();
render();
showToast('تم حذف السيارة');
}
if(e.target.id === 'confirmStockContainer'){
const carId = e.target.dataset.car;
const sel = document.querySelector('input[name="stockCtr"]:checked');
const target = sel && sel.value ? containers.find(x=>x.id===sel.value) : null;
const touched = [];
containers.forEach(k => {
const n = (k.carRefs||[]).length;
k.carRefs = (k.carRefs||[]).filter(r => !(r.customerId===STOCK_ID && r.carId===carId));
if(k.carRefs.length !== n) touched.push(k);
});
if(target){ target.carRefs.push({customerId:STOCK_ID, carId}); if(!touched.includes(target)) touched.push(target); }
touched.forEach(k => syncContainerPayments(k));
await saveData();
await saveContainers();
closeModal();
render();
showToast(target ? 'تمت إضافة السيارة إلى الحاوية' : 'تمت إزالة السيارة من الحاوية');
return;
}
if(e.target.id === 'confirmStockAssign'){
const carId = e.target.dataset.car;
const s = getStock(false);
const car = s && s.cars.find(x=>x.id===carId);
if(!car) return;
let target;
const selId = document.getElementById('f_stockCust').value;
if(selId){ target = customers.find(x=>x.id===selId); }
else {
const name = document.getElementById('f_name').value.trim();
if(!name){ showToast('اختر زبوناً أو أدخل اسم زبون جديد'); return; }
target = {id: uid(), num: nextNum(customers), name,
location: document.getElementById('f_location').value.trim(),
phone: document.getElementById('f_phone').value.trim(),
nin: document.getElementById('f_nin').value.trim(),
postalCode: document.getElementById('f_postalCode').value.trim(),
passportCode: document.getElementById('f_passportCode').value.trim(),
email: document.getElementById('f_email').value.trim(), cars: []};
migrateCustomer(target);
customers.push(target);
}
if(!target) return;
const price = parseFloat(document.getElementById('f_stockPrice').value)||0;
if(price > 0) car.customerPriceDZD = price;
s.cars = s.cars.filter(x=>x.id!==carId);
target.cars.push(car);
containers.forEach(k => (k.carRefs||[]).forEach(r => { if(r.customerId===STOCK_ID && r.carId===carId) r.customerId = target.id; }));
openCustomerId = target.id;
await saveData();
await saveContainers();
closeModal();
document.querySelector('.tab-btn[data-view="customers"]').click();
showToast('انتقلت السيارة إلى الزبون ' + target.name);
return;
}
if(e.target.id === 'saveContainer'){
const number = document.getElementById('f_containerNumber').value.trim();
if(!number){ showToast('الرجاء إدخال رقم الحاوية'); return; }
const data = readContainerForm();
let syncedCount = 0, destCount = 0, oldDest = null;
if(e.target.dataset.editing){
const idx = containers.findIndex(x=>x.id===e.target.dataset.editing);
const oldDate = containers[idx].expectedDate || '';
oldDest = containers[idx].destination || '';
containers[idx] = {...containers[idx], ...data};
if(data.vessel && data.expectedDate && data.expectedDate !== oldDate){
containers.forEach((o,i) => {
if(i!==idx && !o.archived && vesselKey(o.vessel)===vesselKey(data.vessel) && o.expectedDate !== data.expectedDate){ o.expectedDate = data.expectedDate; syncedCount++; }
});
}
} else {
data.id = uid();
data.num = nextNum(containers);
data.archived = false;
data.dateAdded = nowStr();
if(data.vessel){
if(data.expectedDate){
containers.forEach(o => { if(!o.archived && vesselKey(o.vessel)===vesselKey(data.vessel) && o.expectedDate !== data.expectedDate){ o.expectedDate = data.expectedDate; syncedCount++; } });
} else {
const sib = containers.find(o => !o.archived && o.expectedDate && vesselKey(o.vessel)===vesselKey(data.vessel));
if(sib) data.expectedDate = sib.expectedDate;
}
}
containers.push(data);
}
const savedK = containers.find(x=>x.id === (e.target.dataset.editing || data.id));
if(savedK.vessel){
const vk = vesselKey(savedK.vessel);
const sibs = containers.filter(o => o !== savedK && !o.archived && vesselKey(o.vessel)===vk);
if(savedK.destination){
if(oldDest === null || savedK.destination !== oldDest){
sibs.forEach(o => { if((o.destination||'') !== savedK.destination){ o.destination = savedK.destination; destCount++; } });
}
} else {
const sd = sibs.find(o => o.destination);
if(sd) savedK.destination = sd.destination;
}
}
syncContainerPayments(savedK);
await saveData();
await saveContainers();
closeModal();
render();
updateArchiveToggleLabel();
{
const parts = [];
if(syncedCount) parts.push(`تاريخ ${syncedCount}`);
if(destCount) parts.push(`وجهة ${destCount}`);
showToast(parts.length ? `تم الحفظ — وتحديث ${parts.join(' و')} حاوية أخرى بنفس السفينة` : 'تم الحفظ');
}
}
if(e.target.id === 'confirmDeleteContainer'){
const delK = containers.find(x=>x.id===e.target.dataset.container);
if(delK){ delK.paid = false; syncContainerPayments(delK); await saveData(); }
containers = containers.filter(x=>x.id!==e.target.dataset.container);
await saveContainers();
closeModal();
render();
updateArchiveToggleLabel();
showToast('تم حذف الحاوية');
}
});
async function listClick(e){
const tgS = e.target.closest('[data-toggle-stock]');
if(tgS){ const id = tgS.dataset.toggleStock; openStockId = openStockId===id ? null : id; renderStock(); return; }
const stCtr = e.target.closest('[data-stock-container]');
if(stCtr){
const carId = stCtr.dataset.stockContainer;
const cur = containerForCar(carId);
openModal(`<h2>إضافة السيارة إلى حاوية</h2>
<div style="max-height:300px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:8px 10px;">
<label style="display:flex;align-items:center;gap:8px;padding:6px 0;cursor:pointer;"><input type="radio" name="stockCtr" value="" style="width:auto;" ${cur?'':'checked'}> بدون حاوية</label>
${containers.filter(k=>!k.archived || (cur && cur.id===k.id)).map(k=>`<label style="display:flex;align-items:center;gap:8px;padding:6px 0;cursor:pointer;"><input type="radio" name="stockCtr" value="${k.id}" style="width:auto;" ${cur&&cur.id===k.id?'checked':''}> <span>📦 ${escapeHtml(k.number||'بدون رقم')}${k.vessel?' · 🚢 '+escapeHtml(k.vessel):''}${k.destination?' · 📍 '+escapeHtml(k.destination):''}</span></label>`).join('')}
</div>
<div class="modal-actions"><button class="btn btn-primary btn-block" id="confirmStockContainer" data-car="${carId}">حفظ</button></div>`);
return;
}
const stAs = e.target.closest('[data-stock-assign]');
if(stAs){
const carId = stAs.dataset.stockAssign;
const s = getStock(false);
const car = s && s.cars.find(x=>x.id===carId);
if(!car) return;
openModal(`<h2>تعيين زبون: ${escapeHtml(stockLabel(car))}</h2>
<div class="field"><label>زبون موجود</label><select id="f_stockCust"><option value="">— اختر زبوناً —</option>${customers.filter(c=>!c.isStock && !c.archived).map(c=>`<option value="${c.id}">${escapeHtml(c.name)}${c.phone?' · '+escapeHtml(c.phone):''}</option>`).join('')}</select></div>
<div class="section-title">أو زبون جديد</div>
<div class="field"><label>Full Name</label><input id="f_name"></div>
<div class="field"><label>Address</label><input id="f_location"></div>
<div class="field-row"><div class="field"><label>NIN</label><input id="f_nin"></div><div class="field"><label>Code Postal</label><input id="f_postalCode"></div></div>
<div class="field"><label>Passport Code</label><input id="f_passportCode"></div>
<div class="field-row"><div class="field"><label>Phone N°</label><input id="f_phone"></div><div class="field"><label>Email</label><input type="email" id="f_email"></div></div>
<div class="field"><label>السعر الإجمالي المتفق عليه مع الزبون - دج</label><input type="number" id="f_stockPrice" value="${car.customerPriceDZD||''}"></div>
<div class="modal-actions"><button class="btn btn-primary btn-block" id="confirmStockAssign" data-car="${carId}">تعيين ونقل إلى الزبون</button></div>`);
return;
}
const toggle = e.target.closest('[data-toggle]');
if(toggle){
const id = toggle.dataset.toggle;
openCustomerId = openCustomerId === id ? null : id;
renderList();
return;
}
const addDoc = e.target.closest('[data-add-doc]');
if(addDoc){ openModal(addDocFormHtml(addDoc.dataset.addDoc)); return; }
const viewDoc = e.target.closest('[data-view-doc]');
if(viewDoc){
const {c, d} = findDoc(viewDoc.dataset.viewDoc);
if(d){
openModal(`
<h2>${escapeHtml(d.label||'وثيقة')} - ${escapeHtml(c.name)}</h2>
<img src="${d.img}" class="id-view-img">
<div class="modal-actions" style="margin-top:12px;display:flex;gap:8px;">
<button class="btn btn-primary" style="flex:1" id="downloadDocBtn" data-key="${c.id}|${d.id}">⬇ تحميل الصورة</button>
<button class="btn btn-ghost" style="flex:1" id="closeModal">إغلاق</button>
</div>
`);
}
return;
}
const dlDoc = e.target.closest('[data-download-doc]');
if(dlDoc){ downloadDoc(dlDoc.dataset.downloadDoc); return; }
const delDoc = e.target.closest('[data-delete-doc]');
if(delDoc){
const {c, d} = findDoc(delDoc.dataset.deleteDoc);
if(d && confirm('حذف هذه الوثيقة؟')){
c.docs = c.docs.filter(x=>x.id!==d.id);
await saveData();
render();
showToast('تم حذف الوثيقة');
}
return;
}
const viewId = e.target.closest('[data-view-id]');
if(viewId){
const c = customers.find(x=>x.id===viewId.dataset.viewId);
if(c && c.idPhoto){
openModal(`
<h2>بطاقة الهوية - ${escapeHtml(c.name)}</h2>
<img src="${c.idPhoto}" class="id-view-img">
<div class="modal-actions" style="margin-top:12px;display:flex;gap:8px;">
<button class="btn btn-primary" style="flex:1" id="downloadIdBtn" data-customer="${c.id}">⬇ تحميل الصورة</button>
<button class="btn btn-ghost" style="flex:1" id="closeModal">إغلاق</button>
</div>
`);
}
return;
}
const dlId = e.target.closest('[data-download-id]');
if(dlId){
downloadIdPhoto(dlId.dataset.downloadId);
return;
}
const uploadId = e.target.closest('[data-upload-id]');
if(uploadId){
const input = document.getElementById('idPhotoInput');
input.dataset.customer = uploadId.dataset.uploadId;
input.click();
return;
}
const removeId = e.target.closest('[data-remove-id]');
if(removeId){
if(!confirm('حذف صورة الهوية لهذا الزبون؟')) return;
const c = customers.find(x=>x.id===removeId.dataset.removeId);
delete c.idPhoto;
await saveData();
render();
showToast('تم حذف الصورة');
return;
}
const archiveCustomer = e.target.closest('[data-archive-customer]');
if(archiveCustomer){
const c = customers.find(x=>x.id===archiveCustomer.dataset.archiveCustomer);
const {dueIn, dueOut, dueCustoms} = customerTotals(c);
const hasDue = dueIn > 0 || dueOut > 0 || dueCustoms > 0;
if(hasDue && !confirm('لا تزال هناك مستحقات غير مسددة لهذا الزبون. هل تريد أرشفته رغم ذلك؟')) return;
c.archived = true;
delete c.archivedBy;
await saveData();
render();
updateArchiveToggleLabel();
showToast('تم أرشفة الزبون');
return;
}
const restoreCustomer = e.target.closest('[data-restore-customer]');
if(restoreCustomer){
const c = customers.find(x=>x.id===restoreCustomer.dataset.restoreCustomer);
c.archived = false;
delete c.archivedBy;
await saveData();
render();
updateArchiveToggleLabel();
showToast('تمت استعادة الزبون');
return;
}
const addCar = e.target.closest('[data-add-car]');
if(addCar){
const custId = addCar.dataset.addCar;
openModal(`
<h2>إضافة سيارة جديدة</h2>
${carFormFields()}
<div class="modal-actions">
<button class="btn btn-primary btn-block" id="saveCar" data-customer="${custId}">إضافة السيارة</button>
</div>
`);
return;
}
const history = e.target.closest('[data-history]');
if(history){
const [custId, carId] = history.dataset.history.split('|');
openHistoryModal(custId, carId);
return;
}
const printBtn = e.target.closest('[data-print]');
if(printBtn){
const [custId, carId] = printBtn.dataset.print.split('|');
printInvoice(custId, carId);
return;
}
const editCar = e.target.closest('[data-edit-car]');
if(editCar){
const [custId, carId] = editCar.dataset.editCar.split('|');
const c = customers.find(x=>x.id===custId);
const car = c.cars.find(x=>x.id===carId);
openModal(`
<h2>تعديل بيانات السيارة</h2>
${carFormFields(car)}
<div class="modal-actions">
<button class="btn btn-primary btn-block" id="saveCar" data-customer="${custId}" data-car="${carId}">حفظ التعديلات</button>
</div>
`);
return;
}
const deleteCar = e.target.closest('[data-delete-car]');
if(deleteCar){
const [custId, carId] = deleteCar.dataset.deleteCar.split('|');
openModal(`
<h2>تأكيد الحذف</h2>
<p>هل أنت متأكد من حذف هذه السيارة؟ لا يمكن التراجع عن هذا الإجراء.</p>
<div class="modal-actions">
<button class="btn btn-danger-ghost btn-block" id="confirmDeleteCar" data-customer="${custId}" data-car="${carId}">نعم، احذف</button>
</div>
`);
return;
}
const editCustomer = e.target.closest('[data-edit-customer]');
if(editCustomer){
const c = customers.find(x=>x.id===editCustomer.dataset.editCustomer);
const html = customerFormHtml(c);
openModal(html);
document.getElementById('saveCustomer').dataset.editing = c.id;
return;
}
const deleteCustomer = e.target.closest('[data-delete-customer]');
if(deleteCustomer){
const custId = deleteCustomer.dataset.deleteCustomer;
openModal(`
<h2>تأكيد الحذف</h2>
<p>هل أنت متأكد من حذف هذا الزبون وكل سياراته؟ لا يمكن التراجع عن هذا الإجراء.</p>
<div class="modal-actions">
<button class="btn btn-danger-ghost btn-block" id="confirmDeleteCustomer" data-customer="${custId}">نعم، احذف</button>
</div>
`);
return;
}
const addPayment = e.target.closest('[data-add-payment]');
if(addPayment){
const [custId, carId, type] = addPayment.dataset.addPayment.split('|');
const labels = {customer:'دفعة من الزبون (دج)', seller:'دفعة للبائع الصيني ($)', shipper:'دفعة لشركة الشحن ($)', customs:'دفعة للجمركة (دج)'};
openModal(`
<h2>${labels[type]}</h2>
<div class="field"><label>المبلغ</label><input type="number" id="f_paymentAmount" placeholder="0" autofocus></div>
<div class="modal-actions">
<button class="btn btn-primary btn-block" id="savePayment" data-target="${custId}|${carId}|${type}">إضافة الدفعة</button>
</div>
`);
return;
}
}
document.getElementById('customerList').addEventListener('click', listClick);
document.getElementById('stockList').addEventListener('click', listClick);
document.getElementById('containerList').addEventListener('click', async (e) => {
const headBtn = e.target.closest('[data-toggle-container]');
if(headBtn){
const id = headBtn.dataset.toggleContainer;
openContainerId = openContainerId === id ? null : id;
render();
return;
}
const paidBtn = e.target.closest('[data-toggle-paid]');
if(paidBtn){
const k = containers.find(x=>x.id===paidBtn.dataset.togglePaid);
k.paid = !k.paid;
syncContainerPayments(k);
await saveData();
await saveContainers();
render();
showToast(k.paid ? 'تم تسجيل الدفع' : 'تم إلغاء حالة الدفع');
return;
}
const docsBtn = e.target.closest('[data-docs-container]');
if(docsBtn){
await exportContainerDocs(docsBtn.dataset.docsContainer);
return;
}
const printBtn = e.target.closest('[data-print-container]');
if(printBtn){
printContainerManifest(printBtn.dataset.printContainer);
return;
}
const editBtn = e.target.closest('[data-edit-container]');
if(editBtn){
const k = containers.find(x=>x.id===editBtn.dataset.editContainer);
openModal(containerFormHtml(k));
return;
}
const archiveBtn = e.target.closest('[data-archive-container]');
if(archiveBtn){
const k = containers.find(x=>x.id===archiveBtn.dataset.archiveContainer);
const plan = containerArchivePlan(k);
let msg = 'هل تم تسليم جميع السيارات في الحاوية ' + (k.number||'') + '؟\n\n';
msg += '• كل المستحقات (البائع، الشحن، الجمركة) ستُسجَّل كمدفوعة.\n';
msg += plan.archive.length ? '• سيُؤرشف الزبائن: ' + plan.archive.map(c=>c.name).join('، ') + '\n' : '• لن يُؤرشف أي زبون.\n';
if(plan.stay.length) msg += '• سيبقون في القائمة: ' + plan.stay.map(x=>x.c.name + ' (' + x.reason + ')').join('، ') + '\n';
msg += '\nمتابعة؟';
if(!confirm(msg)) return;
archiveContainerNow(k);
await saveData();
await saveContainers();
render();
updateArchiveToggleLabel();
showToast('تم أرشفة الحاوية');
return;
}
const restoreBtn = e.target.closest('[data-restore-container]');
if(restoreBtn){
const k = containers.find(x=>x.id===restoreBtn.dataset.restoreContainer);
restoreContainerNow(k);
await saveData();
await saveContainers();
render();
updateArchiveToggleLabel();
showToast('تمت استعادة الحاوية');
return;
}
const deleteBtn = e.target.closest('[data-delete-container]');
if(deleteBtn){
const containerId = deleteBtn.dataset.deleteContainer;
openModal(`
<h2>تأكيد الحذف</h2>
<p>هل أنت متأكد من حذف هذه الحاوية؟ لا يمكن التراجع عن هذا الإجراء.</p>
<div class="modal-actions">
<button class="btn btn-danger-ghost btn-block" id="confirmDeleteContainer" data-container="${containerId}">نعم، احذف</button>
</div>
`);
return;
}
});
document.getElementById('hideStatsBtn').addEventListener('click', () => {
statsHidden = !statsHidden;
try{ localStorage.setItem('carbroker_hide_stats', statsHidden ? '1' : '0'); }catch(e){}
renderStats();
});
(async function init(){
try{
await CLOUD.detect();
if(CLOUD.on){
await CLOUD.start();
}else{
await loadSettings();
await loadData();
await loadContainers();
}
updateArchiveToggleLabel();
render();
window.__appLoaded = true;
}catch(err){
console.error(err);
if(window.__showErr) window.__showErr('⚠ تعذّر تشغيل التطبيق: '+(err&&err.message||err)+'<br>بياناتك لم تُحذف — أرسل لي هذه الرسالة.');
}
})();
if('serviceWorker' in navigator){
window.addEventListener('load', () => {
navigator.serviceWorker.register('sw.js').catch(()=>{ /* not available over file:// - fine, app still works */ });
});
}
(function(){
const mb = document.getElementById('menuBtn'), mp = document.getElementById('menuPanel');
mb.addEventListener('click', e => { e.stopPropagation(); mp.classList.toggle('show'); });
document.addEventListener('click', e => { if(!mp.contains(e.target) && e.target !== mb) mp.classList.remove('show'); });
mp.addEventListener('click', e => { if(e.target.closest('button')) mp.classList.remove('show'); });
})();
(function(){
const ov=document.getElementById('overlay'), mp=document.getElementById('menuPanel');
let last=0, t=null;
function toast(m){
if(!t){ t=document.createElement('div'); t.style.cssText='position:fixed;bottom:60px;left:50%;transform:translateX(-50%);background:rgba(20,28,38,.92);color:#fff;padding:10px 18px;border-radius:20px;font-size:14px;z-index:999;transition:opacity .3s;pointer-events:none'; document.body.appendChild(t); }
t.textContent=m; t.style.opacity='1'; clearTimeout(t._h); t._h=setTimeout(()=>{t.style.opacity='0';},1800);
}
try{ history.replaceState({cb:0},''); history.pushState({cb:1},''); }catch(e){ return; }
window.addEventListener('popstate', () => {
if(history.state && history.state.cb===1) return;
history.pushState({cb:1},'');
if(ov.classList.contains('show')){ closeModal(); return; }
if(mp.classList.contains('show')){ mp.classList.remove('show'); return; }
const n=Date.now();
if(n-last<2000){ last=0; history.go(-2); return; }
last=n; toast('اضغط مرة أخرى للخروج');
});
})();
(function(){
const btn = document.getElementById('mainAddBtn'), slot = document.getElementById('addSlot'), hw = document.querySelector('header.top .wrap');
if(!btn || !slot || !hw || !window.matchMedia) return;
const mq = window.matchMedia('(min-width:900px)');
const place = () => { const t = mq.matches ? hw : slot; if(btn.parentNode !== t) t.appendChild(btn); };
place();
if(mq.addEventListener) mq.addEventListener('change', place); else mq.addListener(place);
})();
window.__appVer = 12;
window.__p2 = true;
