const $ = (selector) => document.querySelector(selector);
const HOME = { pejman:'/manager-v18', mobin:'/manager-v18', alireza:'/operations-v18', zahra:'/finance-v18', amir:'/employee-v18', dariush:'/employee-v18', abolfazl:'/employee-v18', yousef:'/employee-v18', moslem:'/technical-v19' };
const state = { profile:null, metrics:null, performance:[], performanceMeta:null, vehicles:[], tasks:[], notifications:[], errors:[] };
const TASK_STATUSES = ['جدید','دیده‌شده','شروع‌شده','متوقف','منتظر شخص دیگر','منتظر قطعه/هزینه/تأیید','انجام‌شده و منتظر بررسی','تأییدشده','برگشت برای اصلاح','لغوشده'];
const GENERAL_ASSIGNEES = ['پژمان آقمیان','مبین داس‌دار','علیرضا محمودی','امیر ذوالفقاری','داریوش سعادتی','ابوالفضل شاهرخی','یوسف ذوالفقاری'];

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
const fa = (value) => Number(value || 0).toLocaleString('fa-IR');
const when = (value) => { if (!value) return 'بدون مهلت'; const date = new Date(value); return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat('fa-IR-u-ca-persian',{dateStyle:'medium',timeStyle:'short',hour12:false,timeZone:'Asia/Tehran'}).format(date); };

async function api(path, options = {}, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = { accept:'application/json', ...(options.headers || {}) };
    if (options.body && !(options.body instanceof FormData) && !headers['content-type']) headers['content-type'] = 'application/json; charset=utf-8';
    const response = await fetch(path, { credentials:'same-origin', cache:'no-store', ...options, headers, signal:controller.signal });
    const text = await response.text();
    let data = {};
    if (text) try { data = JSON.parse(text); } catch { data = { error:'پاسخ سرور قابل خواندن نیست.' }; }
    if (response.status === 401) { location.replace('/'); throw new Error('نشست ورود پایان یافته است.'); }
    if (!response.ok) throw new Error(data.error || `خطای سرور (${response.status})`);
    return data;
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error(`مهلت پاسخ ${path} تمام شد.`);
    throw error;
  } finally { clearTimeout(timer); }
}

function toast(message) {
  const box = $('#toast'); box.textContent = message; box.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => box.hidden = true, 3000);
}

function taskStatusOptions(current = '', includePlaceholder = false) {
  const values = TASK_STATUSES.includes(current) || !current ? TASK_STATUSES : [current, ...TASK_STATUSES];
  return `${includePlaceholder ? '<option value="">انتخاب وضعیت</option>' : ''}${values.map((status) => `<option ${status === current ? 'selected' : ''}>${esc(status)}</option>`).join('')}`;
}

function badge(text, tone = '') { return `<span class="badge ${tone}">${esc(text || '—')}</span>`; }
function activeTask(task) { return !['تأییدشده','لغوشده'].includes(String(task.status)); }

function renderMetrics() {
  const metrics = state.metrics || {};
  const items = [
    ['خودروهای فعال', metrics.activeVehicles, `${fa(metrics.inside)} داخل مجموعه`],
    ['خارج از مجموعه', metrics.outside, `${fa(metrics.activeWorkOrders)} دستورکار فعال`],
    ['وظایف باز', metrics.openTasks, `${fa(metrics.urgentTasks)} فوری`],
    ['گزارش‌های امروز', metrics.todayReports, 'ثبت‌شده در سامانه'],
  ];
  $('#metrics').innerHTML = items.map(([label,value,detail]) => `<article><small>${label}</small><strong>${value == null ? '—' : fa(value)}</strong><em>${detail}</em></article>`).join('');
}


function renderPerformance() {
  const rows = state.performance || [];
  const meta = state.performanceMeta || {};
  $('#performance').innerHTML = rows.map((item) => {
    const score = item.provisionalScore == null ? 'داده ناکافی' : `${fa(item.provisionalScore)} از ۱۰۰`;
    const tone = item.provisionalScore == null ? '' : item.provisionalScore >= 75 ? 'green' : item.provisionalScore >= 50 ? 'amber' : 'red';
    return `<article class="performance-card">
      <header><div><b>${esc(item.fullName)}</b><small>${esc(item.role)}</small></div>${badge(score,tone)}</header>
      <dl>
        <div><dt>وظایف محول‌شده</dt><dd>${fa(item.assigned)}</dd></div>
        <div><dt>تأییدشده</dt><dd>${fa(item.approved)}</dd></div>
        <div><dt>عقب‌افتاده</dt><dd class="${item.overdue ? 'danger' : ''}">${fa(item.overdue)}</dd></div>
        <div><dt>برگشت برای اصلاح</dt><dd>${fa(item.returned)}</dd></div>
        <div><dt>انجام به‌موقع</dt><dd>${fa(item.onTimeRate)}٪</dd></div>
        <div><dt>گزارش ۳۰ روز</dt><dd>${fa(item.reports30d)}</dd></div>
        <div><dt>فعالیت تاریخی فایل مادر</dt><dd>${fa(item.historicalMasterEvents)}</dd></div>
        <div><dt>رویداد قطعه در فایل مادر</dt><dd>${fa(item.historicalMasterPartEvents)}</dd></div>
      </dl>
    </article>`;
  }).join('') || '<div class="empty">هنوز داده‌ای برای سنجش عملکرد وجود ندارد.</div>';
  $('#performanceNote').textContent = [meta.note,meta.masterNote].filter(Boolean).join(' ') || 'ارزیابی فقط از رویدادهای واقعی وظایف و گزارش‌ها محاسبه می‌شود.';
}

function vehicleRow(vehicle) {
  const tone = vehicle.statusTone === 'red' ? 'red' : vehicle.statusTone === 'green' ? 'green' : 'amber';
  return `<article class="v20-vehicle-card"><div class="v20-vehicle-card__head"><div><b>${esc(vehicle.name)}</b><small>${esc(vehicle.plate || 'بدون پلاک')} · کد ${esc(vehicle.id)}</small></div>${badge(vehicle.status,tone)}</div><div class="v20-vehicle-card__facts"><span><b>موقعیت</b><br>${esc(vehicle.currentLocation || 'نامشخص')}</span><span><b>مسئول</b><br>${esc(vehicle.currentResponsible || 'ثبت نشده')}</span><span><b>اقدام بعدی</b><br>${esc(vehicle.openAction || 'بدون اقدام')}</span></div><div class="v20-vehicle-card__actions"><button type="button" data-vehicle-dossier="${esc(vehicle.id)}">مشاهده پرونده کامل</button></div></article>`;
}

function renderVehicles() {
  const query = ($('#vehicleSearch').value || '').trim().toLowerCase();
  const rows = state.vehicles.filter((vehicle) => !query || `${vehicle.id} ${vehicle.name} ${vehicle.plate || ''} ${vehicle.currentResponsible || ''}`.toLowerCase().includes(query));
  $('#vehicles').innerHTML = rows.slice(0,20).map(vehicleRow).join('') || '<div class="empty">خودرویی مطابق جستجو وجود ندارد.</div>';
}

function renderTasks() {
  const tasks = state.tasks.filter(activeTask).sort((a,b) => (a.priority === 'فوری' ? -1 : 0) - (b.priority === 'فوری' ? -1 : 0));
  $('#tasks').innerHTML = tasks.slice(0,12).map((task) => `<article class="row task-row"><div><b>${esc(task.title)}</b><small>مسئول: ${esc(task.assignee)}${task.collaborator ? ` · همکار: ${esc(task.collaborator)}` : ''} · ${esc(when(task.dueAt))}</small><div class="task-meta">${badge(task.priority,task.priority === 'فوری' ? 'red' : 'amber')}${Number(task.attachmentCount) ? `<button type="button" data-task-files="${task.id}">📎 ${fa(task.attachmentCount)}</button>` : ''}</div></div><select data-task-status="${task.id}" aria-label="تغییر وضعیت ${esc(task.title)}">${taskStatusOptions(task.status)}</select></article>`).join('') || '<div class="empty">وظیفه بازی ثبت نشده است.</div>';
}

function openTaskDialog() {
  const dialog = $('#taskDialog'); const form = $('#taskForm'); form.reset(); $('#taskFormError').hidden = true;
  const people = GENERAL_ASSIGNEES.map((name) => `<option value="${esc(name)}">${esc(name)}</option>`).join('');
  form.assignee.innerHTML = people;
  form.collaborator.innerHTML = `<option value="">بدون همکار</option>${people}`;
  form.vehicleId.innerHTML = `<option value="">بدون خودرو</option>${state.vehicles.map((vehicle) => `<option value="${esc(vehicle.id)}">${esc(vehicle.name)} · ${esc(vehicle.plate || vehicle.id)}</option>`).join('')}`;
  form.status.innerHTML = taskStatusOptions('جدید');
  dialog.showModal();
}

async function uploadTaskFiles(files, taskId, vehicleId) {
  for (const file of files) {
    const body = new FormData(); body.append('file', file); body.append('entityType', 'task'); body.append('entityId', String(taskId));
    if (vehicleId) body.append('vehicleId', vehicleId);
    await api('/api/attachments', { method:'POST', body }, 30000);
  }
}

async function submitTask(event) {
  event.preventDefault(); const form = event.currentTarget; const formData = new FormData(form); const files = formData.getAll('files').filter((file) => file instanceof File && file.size); const payload = Object.fromEntries(formData.entries()); delete payload.files;
  const errorBox = $('#taskFormError'); const button = form.querySelector('button[type="submit"]'); errorBox.hidden = true; button.disabled = true; button.textContent = 'در حال ثبت…';
  try {
    if (Boolean(payload.dueDate) !== Boolean(payload.dueTime)) throw new Error('برای مهلت، تاریخ و ساعت را با هم انتخاب کنید.');
    payload.dueAt = payload.dueDate ? new Date(`${payload.dueDate}T${payload.dueTime}:00+03:30`).toISOString() : '';
    delete payload.dueDate; delete payload.dueTime;
    const result = await api('/api/tasks', { method:'POST', body:JSON.stringify(payload) });
    let uploadError = null;
    try { await uploadTaskFiles(files, result.task.id, payload.vehicleId); } catch (error) { uploadError = error; }
    $('#taskDialog').close(); await loadDashboard();
    toast(uploadError ? `وظیفه #${fa(result.task.id)} ثبت شد؛ یک پیوست کامل نشد: ${uploadError.message}` : `وظیفه #${fa(result.task.id)} ثبت شد.`);
  } catch (error) { errorBox.textContent = error.message; errorBox.hidden = false; }
  finally { button.disabled = false; button.textContent = 'ثبت وظیفه'; }
}

async function showTaskFiles(taskId) {
  try {
    const data = await api(`/api/tasks/${taskId}/attachments`); const dialog = $('#taskFilesDialog');
    $('#taskFilesContent').innerHTML = `<header><div><h2>پیوست‌های وظیفه #${fa(taskId)}</h2><p>${fa(data.attachments.length)} فایل مجاز</p></div><button type="button" data-close-files>×</button></header><div class="file-links">${data.attachments.map((file) => `<a href="${esc(file.url)}" target="_blank" rel="noopener"><b>${esc(file.file_name)}</b><small>${fa(Math.ceil(Number(file.size_bytes || 0) / 1024))} کیلوبایت · ${esc(file.uploaded_by)}</small></a>`).join('') || '<div class="empty">پیوستی ثبت نشده است.</div>'}</div>`;
    dialog.showModal(); $('[data-close-files]').onclick = () => dialog.close();
  } catch (error) { toast(error.message); }
}

function dossierList(rows, renderRow, emptyText) {
  return rows?.length ? `<ul>${rows.map((row) => `<li>${renderRow(row)}</li>`).join('')}</ul>` : `<p class="empty">${emptyText}</p>`;
}

async function showVehicleDossier(vehicleId) {
  const dialog = $('#vehicleDossierDialog');
  $('#vehicleDossierContent').innerHTML = '<div class="boot"><span></span><b>در حال خواندن پرونده خودرو…</b></div>';
  dialog.showModal();
  try {
    const data = await api(`/api/vehicles/${encodeURIComponent(vehicleId)}/dossier`);
    const vehicle = data.vehicle;
    const stage = String(vehicle.lifecycle_stage || vehicle.status || '');
    const stages = ['خرید','پذیرش','آماده‌سازی','فروش','تحویل'];
    const activeStage = Math.max(0, stages.findIndex((item) => stage.includes(item)));
    const intake = data.intake || {};
    $('#vehicleDossierContent').innerHTML = `<header><div><h2>${esc(vehicle.name)} · ${esc(vehicle.plate || 'بدون پلاک')}</h2><p>پرونده یکپارچه خودرو · کد ${esc(vehicle.id)}</p></div><button type="button" data-close-dossier aria-label="بستن">×</button></header><div class="v20-dossier dossier-tabs-root"><div class="dossier-status-card"><div><b>${esc(vehicle.status)}</b><small>${esc(vehicle.current_location || 'موقعیت نامشخص')} · مسئول: ${esc(vehicle.current_responsible || 'ثبت نشده')}</small></div>${badge(data.summary.nextAction || 'بدون اقدام باز','amber')}</div><div class="dossier-progress">${stages.map((item,index)=>`<span class="${index<=activeStage?'done':''} ${index===activeStage?'current':''}"><i></i>${item}</span>`).join('')}</div><div class="v20-dossier__summary"><div><b>وظایف باز</b><small>${fa(data.summary.openTaskCount)} مورد</small></div><div><b>دستورکار باز</b><small>${fa(data.summary.openWorkOrderCount)} مورد</small></div><div><b>مدارک ناقص</b><small>${fa(data.summary.missingDocumentCount)} مورد</small></div><div><b>پیگیری</b><small>${esc(when(vehicle.follow_up_at))}</small></div></div><nav class="dossier-tabbar" aria-label="بخش‌های پرونده">${[['overview','نمای کلی'],['intake','خرید و پذیرش'],['documents','استعلام و مدارک'],['movements','جابه‌جایی'],['work','دستورکارها'],['finance','قطعات و هزینه'],['files','فایل‌ها'],['history','تاریخچه']].map(([id,label],index)=>`<button type="button" class="${index===0?'active':''}" data-dossier-tab="${id}">${label}</button>`).join('')}</nav><div class="dossier-panes"><section data-dossier-pane="overview"><h3>نمای کلی پرونده</h3><div class="dossier-facts"><span><b>مدل و رنگ</b>${esc(vehicle.model_year || 'نامشخص')} · ${esc(vehicle.color || 'نامشخص')}</span><span><b>مرحله</b>${esc(vehicle.lifecycle_stage || 'نامشخص')}</span><span><b>اقدام بعدی</b>${esc(data.summary.nextAction || 'بدون اقدام')}</span><span><b>آخرین جابه‌جایی</b>${data.summary.latestMovement ? `${esc(data.summary.latestMovement.to_location)} · ${esc(when(data.summary.latestMovement.created_at))}` : 'ثبت نشده'}</span></div></section><section hidden data-dossier-pane="intake"><h3>خرید و پذیرش اولیه</h3>${data.intake ? `<div class="dossier-facts"><span><b>فروشنده</b>${esc(intake.seller_name || 'ثبت نشده')}</span><span><b>تاریخ ورود/خرید</b>${esc(when(intake.purchase_date))}</span><span><b>بیمه</b>${esc(when(intake.insurance_expires_at))}</span><span><b>کنترل اولیه</b>${esc(intake.notes || 'بدون توضیح')}</span></div>` : '<p class="empty">فرم پذیرش اولیه‌ای ثبت نشده است.</p>'}</section><section hidden data-dossier-pane="documents"><h3>استعلام، مدارک و بیمه</h3>${dossierList([...(data.documents || []), ...(data.insurance || [])], (row) => `<b>${esc(row.document_type || row.policy_type)}</b> · ${esc(row.status)}${row.expires_at ? ` · انقضا ${esc(when(row.expires_at))}` : ''}`, 'مدرک یا بیمه‌ای ثبت نشده است.')}</section><section hidden data-dossier-pane="movements"><h3>ورود، خروج و تحویل</h3>${dossierList(data.movements, (row) => `${esc(row.from_location || 'نامشخص')} ← ${esc(row.to_location)} · ${esc(row.handed_to || row.moved_by)} · ${esc(when(row.created_at))}`, 'گردش مکانی ثبت نشده است.')}</section><section hidden data-dossier-pane="work"><h3>وظایف و دستورکارها</h3>${dossierList([...(data.tasks || []),...(data.workOrders || [])], (row) => `<b>${esc(row.title || row.service_type)}</b> · ${esc(row.assignee || row.contractor || 'مسئول نامشخص')} · ${esc(row.status)}`, 'وظیفه یا دستورکاری ثبت نشده است.')}</section><section hidden data-dossier-pane="finance"><h3>قطعات، هزینه و تراکنش‌ها</h3>${data.finance ? `<div class="dossier-money"><span>دریافت <b>${fa(data.finance.totals.incomingRial)} ریال</b></span><span>پرداخت/هزینه <b>${fa(data.finance.totals.outgoingRial)} ریال</b></span><span>خالص <b>${fa(data.finance.totals.netRial)} ریال</b></span></div>${dossierList(data.finance.transactions, (row) => `<b>${esc(row.transaction_type)}</b> · ${fa(row.amount_rial)} ریال · ${esc(row.counterparty || 'طرف حساب نامشخص')} · ${esc(when(row.occurred_at))}`, 'تراکنش مالی ثبت نشده است.')}` : '<p class="empty">این نقش اجازه مشاهده اطلاعات مالی ندارد.</p>'}</section><section hidden data-dossier-pane="files"><h3>فایل‌ها و تصاویر</h3>${dossierList(data.files, (row) => `<a href="${esc(row.url)}" target="_blank" rel="noopener">${esc(row.file_name)}</a> · ${esc(row.uploaded_by)}`, 'فایلی ثبت نشده است.')}</section><section hidden data-dossier-pane="history"><h3>تاریخچه حسابرسی خودرو</h3>${dossierList(data.history, (row) => `<b>${esc(row.action)}</b> · ${esc(row.actor)} · ${esc(when(row.created_at))}`, 'رویداد حسابرسی مستقیمی برای این خودرو ثبت نشده است.')}</section></div></div>`;
    const identityPane=$('#vehicleDossierContent [data-dossier-pane="intake"]');
    if(identityPane&&data.identity){const identity=data.identity;identityPane.insertAdjacentHTML('beforeend',`<h3>هویت و الزامات ورود</h3><div class="dossier-facts"><span><b>شماره شاسی</b>${esc(identity.chassis_number||'ثبت نشده')}</span><span><b>شماره موتور</b>${esc(identity.engine_number||'ثبت نشده')}</span><span><b>مالکیت</b>${esc(identity.ownership_type||'نامشخص')}</span><span><b>تاریخ ورود</b>${esc(when(identity.entry_date))}</span><span><b>سند مالکیت</b>${esc(identity.title_document_status||'نامشخص')}</span><span><b>وکالت/تعویض پلاک</b>${esc(identity.power_of_attorney_status||'نامشخص')}</span><span><b>معاینه فنی</b>${esc(identity.inspection_status||'نامشخص')}</span></div>`)}
    const masterWorkPane=$('#vehicleDossierContent [data-dossier-pane="work"]');
    if(masterWorkPane)masterWorkPane.insertAdjacentHTML('beforeend',`<h3>سوابق عملیاتی فایل مادر</h3>${dossierList(data.masterEvents || [],(row)=>`<b>${esc(row.event_type)}</b> · ${esc(row.description)} · ${esc(row.occurred_on || 'تاریخ نامشخص')} · ${esc(row.record_state)}`,'رویداد رابطه‌مند قدیمی ثبت نشده است.')}`);
    const masterFinancePane=$('#vehicleDossierContent [data-dossier-pane="finance"]');
    if(masterFinancePane&&data.finance)masterFinancePane.insertAdjacentHTML('beforeend',`<h3>مصرف و تحویل قطعات طبق فایل مادر</h3>${dossierList(data.masterParts || [],(row)=>`<b>${esc(row.item_name)}</b> · ${esc(row.movement_type)} · ${fa(row.quantity)} ${esc(row.unit || '')} · ${esc(row.occurred_on || 'تاریخ نامشخص')}`,'مصرف قطعه‌ای در فایل مادر به این خودرو وصل نشده است.')}`);
    window.ParsacarDossier?.activate($('#vehicleDossierContent .dossier-tabs-root'));
    $('[data-close-dossier]').onclick = () => dialog.close();
  } catch (error) {
    $('#vehicleDossierContent').innerHTML = `<header><div><h2>پرونده آماده نشد</h2><p>${esc(error.message)}</p></div><button type="button" data-close-dossier>×</button></header>`;
    $('[data-close-dossier]').onclick = () => dialog.close();
  }
}

function renderNotifications() {
  $('#notifications').innerHTML = state.notifications.slice(0,12).map((item) => `<article class="row"><div><b>${esc(item.title)}</b><small>${esc(item.kind)} · ${esc(item.detail)}</small></div>${badge('!',item.tone === 'danger' ? 'red' : 'amber')}</article>`).join('') || '<div class="empty">هشدار بازی وجود ندارد.</div>';
}

function renderErrors() {
  const box = $('#globalError');
  box.hidden = state.errors.length === 0;
  $('#globalErrorText').textContent = state.errors.join(' | ');
}

function assistantActions(actions = []) {
  if (!actions.length) return '';
  return `<div class="assistant-actions">${actions.map((action) => {
    if (action.actionType === 'navigate') return `<a href="${esc(action.href)}">${esc(action.title)}</a>`;
    return `<article><b>${esc(action.title)}</b><small>${esc(action.summary || '')}</small><button type="button" data-assistant-confirm="${esc(action.id)}">تأیید و ثبت</button></article>`;
  }).join('')}</div>`;
}

async function confirmAssistantDraft(button) {
  const id = button.dataset.assistantConfirm;
  if (!id || button.disabled) return;
  button.disabled = true;
  button.textContent = 'در حال ثبت…';
  try {
    const result = await api(`/api/assistant/drafts/${encodeURIComponent(id)}/confirm`, { method:'POST', body:'{}' });
    button.textContent = `ثبت شد · #${result.entityId || ''}`;
    button.classList.add('done');
    toast('پیشنهاد تأیید و در کارتابل ثبت شد.');
    await loadDashboard();
  } catch (error) {
    button.disabled = false;
    button.textContent = 'تلاش دوباره';
    toast(error.message);
  }
}

async function loadDashboard() {
  state.errors = [];
  $('#refresh').disabled = true;
  const requests = [
    ['شاخص‌ها','/api/pilot/metrics'],
    ['خودروها','/api/vehicles'],
    ['وظایف','/api/tasks'],
    ['هشدارها','/api/notifications'],
    ['عملکرد کارکنان','/api/management/employee-performance'],
  ];
  const results = await Promise.allSettled(requests.map(([,path]) => api(path)));
  results.forEach((result,index) => {
    const label = requests[index][0];
    if (result.status === 'rejected') { state.errors.push(`${label}: ${result.reason.message}`); return; }
    if (index === 0) state.metrics = result.value.metrics;
    if (index === 1) state.vehicles = result.value.vehicles || [];
    if (index === 2) state.tasks = result.value.tasks || [];
    if (index === 3) state.notifications = result.value.notifications || [];
    if (index === 4) { state.performance = result.value.employees || []; state.performanceMeta = result.value.methodology || null; }
  });
  renderMetrics(); renderPerformance(); renderVehicles(); renderTasks(); renderNotifications(); renderErrors();
  $('#refresh').disabled = false;
}

async function boot() {
  const bootBox = $('#boot');
  try {
    const session = await api('/api/session');
    const user = session.user;
    if (!['pejman','mobin'].includes(user?.id)) {
      location.replace(HOME[user?.id] || '/');
      return;
    }
    state.profile = user;
    $('#userName').textContent = user.fullName;
    $('#userRole').textContent = user.role;
    $('#avatar').textContent = String(user.fullName || 'م').slice(0,1);
    $('#app').hidden = false;
    bootBox.hidden = true;
    await loadDashboard();
  } catch (error) {
    bootBox.hidden = false;
    bootBox.className = 'boot failed';
    bootBox.innerHTML = `<b>داشبورد آماده نشد</b><small>${esc(error.message)}</small><button id="bootRetry">تلاش دوباره</button>`;
    $('#bootRetry').onclick = () => location.reload();
  }
}

function updateClock() {
  $('#clock').textContent = new Intl.DateTimeFormat('fa-IR-u-ca-persian',{weekday:'long',year:'numeric',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false,timeZone:'Asia/Tehran'}).format(new Date());
}

$('#vehicleSearch').addEventListener('input', renderVehicles);
$('#refresh').addEventListener('click', () => loadDashboard().then(() => toast('اطلاعات بروزرسانی شد')).catch((error) => toast(error.message)));
$('#retry').addEventListener('click', loadDashboard);
$('#newTask').addEventListener('click', openTaskDialog);
$('#taskForm').addEventListener('submit', submitTask);
document.querySelectorAll('[data-close-task]').forEach((button) => button.addEventListener('click', () => $('#taskDialog').close()));
$('#taskDialog').addEventListener('click', (event) => { if (event.target === $('#taskDialog')) $('#taskDialog').close(); });
$('#taskFilesDialog').addEventListener('click', (event) => { if (event.target === $('#taskFilesDialog')) $('#taskFilesDialog').close(); });
$('#tasks').addEventListener('change', async (event) => {
  const select = event.target.closest('[data-task-status]'); if (!select) return; select.disabled = true;
  try { await api('/api/tasks', { method:'PATCH', body:JSON.stringify({ id:Number(select.dataset.taskStatus), status:select.value }) }); toast('وضعیت وظیفه ثبت شد.'); await loadDashboard(); }
  catch (error) { toast(error.message); await loadDashboard(); }
});
$('#tasks').addEventListener('click', (event) => { const button = event.target.closest('[data-task-files]'); if (button) showTaskFiles(Number(button.dataset.taskFiles)); });
$('#vehicles').addEventListener('click', (event) => { const button = event.target.closest('[data-vehicle-dossier]'); if (button) showVehicleDossier(button.dataset.vehicleDossier); });
$('#vehicleDossierDialog').addEventListener('click', (event) => { if (event.target === $('#vehicleDossierDialog')) $('#vehicleDossierDialog').close(); });
$('#logout').addEventListener('click', async () => { try { await api('/api/auth/logout',{method:'POST',body:'{}'}); } finally { location.replace('/'); } });
$('#assistantForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = $('#assistantInput'); const message = input.value.trim(); if (!message) return;
  const messages = $('#assistantMessages');
  messages.insertAdjacentHTML('beforeend',`<p class="user">${esc(message)}</p>`); input.value = '';
  const button = event.currentTarget.querySelector('button'); button.disabled = true; button.textContent = '…';
  try {
    const result = await api('/api/assistant',{method:'POST',body:JSON.stringify({message})},30000);
    messages.insertAdjacentHTML('beforeend',`<div class="assistant"><p>${esc(result.answer)}</p>${assistantActions(result.actions || [])}</div>`);
  } catch (error) { messages.insertAdjacentHTML('beforeend',`<p class="assistant">${esc(error.message)}</p>`); }
  finally { button.disabled = false; button.textContent = 'ارسال'; messages.scrollTop = messages.scrollHeight; }
});
$('#assistantMessages').addEventListener('click', (event) => {
  const button = event.target.closest('[data-assistant-confirm]');
  if (button) confirmAssistantDraft(button);
});

updateClock(); setInterval(updateClock,1000); boot();
