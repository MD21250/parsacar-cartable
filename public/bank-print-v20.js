const $=(selector)=>document.querySelector(selector);
const esc=(value)=>String(value??'').replace(/[&<>"']/g,(character)=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[character]));
const money=(value)=>Number(value||0).toLocaleString('fa-IR');
const when=(value)=>value?new Intl.DateTimeFormat('fa-IR-u-ca-persian',{dateStyle:'short',timeStyle:'short',hour12:false,timeZone:'Asia/Tehran'}).format(new Date(value)):'—';
function fact(label,value,alert=false){return `<div class="fact${alert?' alert':''}"><small>${esc(label)}</small><b>${esc(value??'—')}</b></div>`}
function allocation(link){const label=link.source_entity_type==='supplier_invoice'?'فاکتور تأمین‌کننده':link.source_entity_type==='vehicle_deal'?'معامله خودرو':link.source_entity_type;return `${esc(label)} ${esc(link.source_entity_id)}: ${money(link.applied_amount_rial)} ریال${link.reason?`<small>${esc(link.reason)}</small>`:''}`}
async function load(){
  const identifier=new URLSearchParams(location.search).get('identifier')||'';
  if(!identifier)throw Error('شناسه بانکی در نشانی صفحه وجود ندارد.');
  const response=await fetch(`/api/finance/bank-print-data?identifier=${encodeURIComponent(identifier)}`,{credentials:'same-origin',cache:'no-store',headers:{accept:'application/json'}});
  const data=await response.json().catch(()=>({}));if(response.status===401){location.replace('/');return}if(!response.ok)throw Error(data.error||`خطای سرور (${response.status})`);
  const account=data.identifier;$('#subtitle').textContent=`تولیدشده در ${when(data.printedAt)} · شناسه تطبیق دقیق ${account.value}`;
  $('#identity').innerHTML=[fact('بانک',account.bankName||'نامشخص'),fact('نوع و شناسه',`${account.type||'شناسه'} · ${account.value}`),fact('صاحب حساب',account.resolvedOwnerName||account.ownerStatus,!account.resolvedOwnerName),fact('وضعیت کنترل',account.ownerStatus,!account.resolvedOwnerName)].join('');
  $('#totals').innerHTML=[fact('تعداد ردیف',Number(data.totals.rowCount).toLocaleString('fa-IR')),fact('جمع ورود',`${money(data.totals.incomingRial)} ریال`),fact('جمع خروج',`${money(data.totals.outgoingRial)} ریال`),fact('خالص',`${money(data.totals.netRial)} ریال`)].join('');
  $('#rows').innerHTML=data.rows.length?data.rows.map((row,index)=>`<tr><td>${(index+1).toLocaleString('fa-IR')}</td><td>${when(row.occurred_at)}</td><td>${esc(row.direction)}</td><td><b>${esc(row.transaction_type)} · ${esc(row.counterparty||'طرف حساب نامشخص')}</b><small>${esc(row.description||row.economic_purpose||'بدون شرح')}</small>${row.vehicle_name?`<small>خودرو: ${esc(row.vehicle_name)} · ${esc(row.plate||row.vehicle_id)}</small>`:''}</td><td>${esc(row.tracking_ref||'—')}</td><td class="amount">${money(row.amount_rial)}</td><td>${row.allocations.length?row.allocations.map(allocation).join('<hr>'):'بدون تخصیص ثبت‌شده'}</td></tr>`).join(''):`<tr><td colspan="7" class="empty">ردیف قطعی و تأییدشده‌ای برای این شناسه ثبت نشده است.</td></tr>`;
  $('#evidence').innerHTML=`<h2>شواهد دفترچه حساب/شبا</h2><ul>${account.evidence.map((item)=>`<li><b>${esc(item.owner_name||'بدون نام')}</b> · ${esc(item.confidence)} · ${esc(item.source_label||'فایل مادر')}${item.notes?` — ${esc(item.notes)}`:''}</li>`).join('')||'<li>شاهدی در دفترچه پیدا نشد.</li>'}</ul>`;
}
$('#print').addEventListener('click',()=>window.print());
load().catch((error)=>{const box=$('#error');box.textContent=error.message;box.hidden=false});
