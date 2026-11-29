const $ = (s) => document.querySelector(s);
const money = (n) => Number(n || 0).toLocaleString('ar-EG',{minimumFractionDigits:2,maximumFractionDigits:2}) + ' ج.م';
let categories = [], products = [], activeCategory = 'all', cart = [];
let knownOrderIds = new Set(), orderPollTimer = null, alertAudioContext = null, alertsEnabled = false, adminOrdersInitialized = false;
const statusNames = {new:'جديد',preparing:'قيد التجهيز',out_for_delivery:'قيد التوصيل',delivered:'تم التوصيل',cancelled:'ملغي'};
async function api(url, options={}) {
  const r = await fetch(url,{credentials:'same-origin',headers:{'Content-Type':'application/json',...(options.headers||{})},...options});
  const data = await r.json().catch(()=>({}));
  if (!r.ok) throw new Error(data.error || 'حدث خطأ');
  return data;
}
function renderCategories(){
  $('#categories').innerHTML = '<button class="category '+(activeCategory==='all'?'active':'')+'" data-cat="all">الكل</button>'+categories.map(c=>'<button class="category '+(String(activeCategory)===String(c.id)?'active':'')+'" data-cat="'+esc(c.id)+'">'+esc(c.name)+'</button>').join('');
  $('#adminCategory').innerHTML = categories.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
}
function renderProducts(){
  const q = $('#search').value.trim().toLowerCase();
  if(!products.length){
    $('#productGrid').innerHTML='<div class="empty"><div class="empty-ico">🛒</div><b>لسه مفيش منتجات</b><span>جرب تاني قريب، بنجهز المتجر ليك.</span></div>';
    return;
  }
  const list = products.filter(p=>(activeCategory==='all'||String(p.category_id)===String(activeCategory))&&(!q||p.name.toLowerCase().includes(q)));
  $('#productGrid').innerHTML = list.length ? list.map(p=>'<article class="product"><div class="product-media">'+(p.image_data?'<img src="'+esc(p.image_data)+'" alt="'+esc(p.name)+'" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement(\'div\'),{className:\'placeholder\',textContent:\'🛍️\'}))">':'<div class="placeholder">🛍️</div>')+(p.sale_type==='weight'?'<span class="badge">بالوزن</span>':'')+'</div><div class="product-body"><h3>'+esc(p.name)+'</h3><p>'+esc(p.description||'')+'</p><div class="product-foot"><div class="price">'+money(p.price)+(p.sale_type==='weight'?'<small> / كيلو</small>':'')+'</div><button class="add" data-add="'+esc(p.id)+'" aria-label="أضف للسلة">＋ أضف</button></div></div></article>').join('') : '<div class="empty"><div class="empty-ico">🔎</div><b>لا توجد منتجات مطابقة</b><span>جرب قسم تاني أو كلمة بحث مختلفة.</span></div>';
}
function toast(msg){const t=$('#toast');if(!t)return;t.textContent=msg;t.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(()=>t.classList.remove('show'),1800);}
function setDrawer(open){$('#cartDrawer').classList.toggle('show',open);document.body.classList.toggle('lock',open);}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
async function loadStore(){const d=await api('/api/store');categories=d.categories;products=d.products;renderCategories();renderProducts();}
function addCart(id){const p=products.find(x=>Number(x.id)===Number(id));if(!p)return;let entry=cart.find(x=>x.productId===Number(id));if(entry){if(p.sale_type==='unit')entry.quantity++;else entry.grams+=250;}else cart.push({productId:Number(id),name:p.name,saleType:p.sale_type,price:Number(p.price),quantity:1,grams:250,amountEGP:null});renderCart();toast('تمت الإضافة للسلة ✓');}
function cartValue(x){return x.saleType==='weight'?(x.amountEGP?Number(x.amountEGP):(x.grams/1000*x.price)):x.quantity*x.price;}
function renderCart(){
  $('#cartCount').textContent=cart.length;$('#cartCount').classList.toggle('has',cart.length>0);
  $('#cartItems').innerHTML=cart.length?cart.map((x,i)=>'<div class="cart-line"><div><b>'+esc(x.name)+'</b><br><small>'+money(cartValue(x))+(x.saleType==='weight'?' · '+(x.amountEGP?Math.round(x.amountEGP/x.price*1000):x.grams)+' جم':'')+'</small></div><div>'+(x.saleType==='weight'?'<input type="number" min="1" data-grams="'+i+'" value="'+(x.amountEGP?'':x.grams)+'" placeholder="جرام"><input type="number" min="1" data-amount="'+i+'" value="'+(x.amountEGP||'')+'" placeholder="جنيه">':'<input type="number" min="1" max="100" data-qty="'+i+'" value="'+x.quantity+'">')+' <button class="text-btn" data-remove="'+i+'">حذف</button></div></div>').join(''):'<div class="cart-empty"><div class="empty-ico">🧺</div>السلة فارغة، ضيف منتجات وابدأ.</div>';
  $('#cartTotal').textContent=money(cart.reduce((s,x)=>s+cartValue(x),0));
}
$('#categories').addEventListener('click',e=>{const b=e.target.closest('[data-cat]');if(b){activeCategory=b.dataset.cat;renderCategories();renderProducts();}});
$('#productGrid').addEventListener('click',e=>{const b=e.target.closest('[data-add]');if(b)addCart(b.dataset.add);});
$('#search').addEventListener('input',renderProducts);
$('#cartOpen').onclick=()=>setDrawer(true);
$('#cartDrawer').addEventListener('click',e=>{if(e.target.id==='cartDrawer')setDrawer(false);});
document.addEventListener('keydown',e=>{if(e.key==='Escape')setDrawer(false);});
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>{$('#'+b.dataset.close).classList.remove('show');document.body.classList.remove('lock');});
$('#cartItems').addEventListener('change',e=>{const i=Number(e.target.dataset.qty??e.target.dataset.grams??e.target.dataset.amount);if(!Number.isInteger(i)||!cart[i])return;if(e.target.dataset.qty)cart[i].quantity=Math.max(1,Math.min(100,Number(e.target.value)||1));if(e.target.dataset.grams){cart[i].grams=Math.max(1,Number(e.target.value)||1);cart[i].amountEGP=null;}if(e.target.dataset.amount){cart[i].amountEGP=Math.max(1,Number(e.target.value)||1);cart[i].grams=Math.round(cart[i].amountEGP/cart[i].price*1000);}renderCart();});
$('#cartItems').addEventListener('click',e=>{const b=e.target.closest('[data-remove]');if(b){cart.splice(Number(b.dataset.remove),1);renderCart();}});
$('#checkoutForm').onsubmit=async e=>{e.preventDefault();if(!cart.length){$('#checkoutMsg').textContent='السلة فارغة، ضيف منتجات الأول';return;}const f=new FormData(e.target);const items=cart.map(x=>x.saleType==='weight'?{productId:x.productId,grams:x.amountEGP?undefined:x.grams,amountEGP:x.amountEGP||undefined}:{productId:x.productId,quantity:x.quantity});try{const d=await api('/api/orders',{method:'POST',body:JSON.stringify({customerName:f.get('customerName'),phone:f.get('phone'),address:f.get('address'),notes:f.get('notes'),items})});$('#checkoutMsg').classList.add('ok');$('#checkoutMsg').textContent='تم تسجيل طلبك بنجاح. رقم الطلب: '+d.orderCode+' — الإجمالي '+money(d.total);cart=[];renderCart();e.target.reset();}catch(err){$('#checkoutMsg').classList.remove('ok');$('#checkoutMsg').textContent=err.message;}};
if (location.pathname === '/mk-admin-7f3c9') { $('#adminModal').classList.add('show'); api('/api/admin/me').then(d=>{if(d.authenticated)showAdmin();}).catch(()=>{}); }
function showAdmin(){ $('#adminLogin').hidden=true;$('#adminDashboard').hidden=false;loadAdmin();}
$('#loginForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);try{await api('/api/admin/login',{method:'POST',body:JSON.stringify({username:f.get('username'),password:f.get('password')})});$('#loginMsg').textContent='';showAdmin();}catch(err){$('#loginMsg').textContent=err.message;}};
$('#changePasswordForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);const currentPassword=f.get('currentPassword'),newPassword=f.get('newPassword');if(newPassword!==f.get('confirmPassword')){$('#passwordMsg').textContent='تأكيد كلمة المرور غير مطابق';return;}try{const d=await api('/api/admin/change-password',{method:'POST',body:JSON.stringify({currentPassword,newPassword})});$('#passwordMsg').textContent=d.message;e.target.reset();}catch(err){$('#passwordMsg').textContent=err.message;}};
$('#logout').onclick=async()=>{await api('/api/admin/logout',{method:'POST',body:'{}'});$('#adminDashboard').hidden=true;$('#adminLogin').hidden=false;};
function normalizeEgyptWhatsAppPhone(value){
  let n=String(value??'').replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[\s()+.\-]/g,'');
  if(n.startsWith('00')) n=n.slice(2);
  if(n.startsWith('+')) n=n.slice(1);
  if(/^01[0125]\d{8}$/.test(n)) n='2'+n;
  else if(/^1[0125]\d{8}$/.test(n)) n='20'+n;
  return /^201[0125]\d{8}$/.test(n)?n:null;
}
function renderAdminOrders(orders){
  $('#adminOrders').innerHTML=orders.map(o=>{
    const waPhone=normalizeEgyptWhatsAppPhone(o.phone);
    const waAction=waPhone?'<a href="https://wa.me/'+waPhone+'?text='+encodeURIComponent('بخصوص طلبك '+o.order_code)+'" target="_blank" rel="noopener noreferrer">واتساب العميل</a>':'<span class="message">رقم الهاتف غير صالح لواتساب</span>';
    return '<div class="order-card"><b>'+esc(o.order_code)+' · '+esc(o.customer_name)+'</b><p>'+esc(o.phone)+' · '+esc(o.address)+'<br>الإجمالي: '+money(o.total)+' · '+new Date(o.created_at).toLocaleString('ar-EG')+'</p><p>'+o.items.map(i=>esc(i.name)+' × '+(i.grams?i.grams+' جم':i.quantity)).join('، ')+'</p><select data-status="'+o.id+'">'+Object.entries(statusNames).map(([k,v])=>'<option value="'+k+'" '+(o.status===k?'selected':'')+'>'+v+'</option>').join('')+'</select> '+waAction+'</div>';
  }).join('')||'<p class="message">لا توجد طلبات بعد.</p>';
  const fresh=orders.filter(o=>o.status==='new').length;
  $('#newOrderBadge').textContent=fresh+' طلب جديد';
  $('#newOrderBadge').classList.toggle('has-new',fresh>0);
}
function playOrderAlert(){
  try {
    const Ctx=window.AudioContext||window.webkitAudioContext;
    if(!Ctx)return;
    alertAudioContext=alertAudioContext||new Ctx();
    if(alertAudioContext.state==='suspended') alertAudioContext.resume();
    const now=alertAudioContext.currentTime;
    [0,0.22,0.44].forEach((offset,i)=>{
      const osc=alertAudioContext.createOscillator(), gain=alertAudioContext.createGain();
      osc.type='sine'; osc.frequency.value=[880,1046,1318][i];
      gain.gain.setValueAtTime(0.0001,now+offset);
      gain.gain.exponentialRampToValueAtTime(0.16,now+offset+0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001,now+offset+0.18);
      osc.connect(gain);gain.connect(alertAudioContext.destination);
      osc.start(now+offset);osc.stop(now+offset+0.19);
    });
  } catch(e){ console.warn('Order alert sound unavailable',e); }
}
async function pollNewOrders(){
  try {
    const orders=await api('/api/admin/orders');
    const freshIds=orders.filter(o=>o.status==='new').map(o=>String(o.id));
    const arrived=freshIds.filter(id=>!knownOrderIds.has(id));
    if(adminOrdersInitialized && arrived.length){
      playOrderAlert();
      $('#alertStatus').textContent='وصل '+arrived.length+' طلب جديد للتو.';
      if('Notification' in window && Notification.permission==='granted'){
        new Notification('طلب جديد - سوبر ماركت خالد حسن',{body:'وصل طلب جديد. افتح لوحة الإدارة لمراجعة التفاصيل.'});
      }
    }
    knownOrderIds=new Set(freshIds);
    renderAdminOrders(orders);
  } catch(e){ console.warn('Order polling failed',e); }
}
async function enableOrderAlerts(){
  alertsEnabled=true;
  try {
    const Ctx=window.AudioContext||window.webkitAudioContext;
    if(Ctx){alertAudioContext=alertAudioContext||new Ctx();await alertAudioContext.resume();}
    if('Notification' in window){
      const permission=await Notification.requestPermission();
      $('#alertStatus').textContent=permission==='granted'?'تم تفعيل إشعارات المتصفح والصوت.':'تم تفعيل الصوت داخل لوحة الإدارة. لم تسمح بإشعارات المتصفح.';
    } else $('#alertStatus').textContent='تم تفعيل الصوت داخل لوحة الإدارة. المتصفح لا يدعم إشعارات النظام.';
    playOrderAlert();
    $('#enableOrderAlerts').textContent='التنبيهات مفعّلة';
  } catch(e){$('#alertStatus').textContent='تعذر تفعيل إشعارات المتصفح؛ سيظل تحديث الطلبات داخل اللوحة متاحًا.';}
}
$('#enableOrderAlerts').onclick=enableOrderAlerts;
async function loadAdmin(){
  const [stats,prods,orders]=await Promise.all([api('/api/admin/stats'),api('/api/admin/products'),api('/api/admin/orders')]);
  $('#stats').innerHTML=[['الطلبات',stats.orders],['المنتجات',stats.products],['طلبات جديدة',stats.new_orders],['إجمالي المبيعات',money(stats.revenue)]].map(x=>'<div class="stat"><b>'+x[1]+'</b><small>'+x[0]+'</small></div>').join('');
  $('#adminProducts').innerHTML=prods.map(p=>'<div class="admin-row"><span>'+esc(p.name)+' · '+money(p.price)+(p.sale_type==='weight'?' / كيلو':'')+'</span><span><button data-edit-product="'+p.id+'">تعديل</button> <button data-delete-product="'+p.id+'">حذف</button></span></div>').join('')||'<p class="message">لم تتم إضافة منتجات بعد.</p>';
  renderAdminOrders(orders);
  knownOrderIds=new Set(orders.filter(o=>o.status==='new').map(o=>String(o.id)));
  adminOrdersInitialized=true;
  if(orderPollTimer)clearInterval(orderPollTimer);
  orderPollTimer=setInterval(pollNewOrders,12000);
}
$('#productForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);let imageData='';const file=f.get('image');if(file&&file.size){if(file.size>1500000){$('#productMsg').textContent='الصورة أكبر من 1.5 ميجابايت';return;}imageData=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(file);});}try{await api('/api/admin/products',{method:'POST',body:JSON.stringify({name:f.get('name'),description:f.get('description'),categoryId:f.get('categoryId'),saleType:f.get('saleType'),price:f.get('price'),imageData})});e.target.reset();$('#productMsg').textContent='تمت إضافة المنتج';loadAdmin();}catch(err){$('#productMsg').textContent=err.message;}};
$('#adminProducts').addEventListener('click',async e=>{const edit=e.target.closest('[data-edit-product]');if(edit){const p=products.find(x=>Number(x.id)===Number(edit.dataset.editProduct));const all=await api('/api/admin/products');const item=all.find(x=>Number(x.id)===Number(edit.dataset.editProduct));if(!item)return;const name=prompt('اسم المنتج',item.name);if(name===null)return;const price=prompt('السعر بالجنيه'+(item.sale_type==='weight'?' للكيلو':''),item.price);if(price===null)return;const description=prompt('وصف المنتج',item.description||'');if(description===null)return;try{await api('/api/admin/products/'+item.id,{method:'PATCH',body:JSON.stringify({name,price,description,categoryId:item.category_id,saleType:item.sale_type})});await loadStore();await loadAdmin();}catch(err){alert(err.message);}return;}const b=e.target.closest('[data-delete-product]');if(b&&confirm('حذف المنتج؟')){await api('/api/admin/products/'+b.dataset.deleteProduct,{method:'DELETE',body:'{}'});await loadStore();loadAdmin();}});
$('#adminOrders').addEventListener('change',async e=>{const s=e.target.closest('[data-status]');if(s){await api('/api/admin/orders/'+s.dataset.status+'/status',{method:'PATCH',body:JSON.stringify({status:s.value})});loadAdmin();}});
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('active',x===b));$('#productsAdmin').hidden=b.dataset.tab!=='productsAdmin';$('#ordersAdmin').hidden=b.dataset.tab!=='ordersAdmin';});
loadStore().catch(e=>{$('#productGrid').innerHTML='<div class="empty"><div class="empty-ico">⚠️</div><b>تعذر تحميل المنتجات</b><span>تأكد من الاتصال وحاول مرة تانية.</span></div>';});
