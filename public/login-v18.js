const $ = (selector) => document.querySelector(selector);
const HOME = {
  pejman: '/manager-v18',
  mobin: '/manager-v18',
  alireza: '/alireza-v18',
  zahra: '/finance-v18',
  amir: '/employee-v18',
  dariush: '/employee-v18',
  abolfazl: '/employee-v18',
  yousef: '/employee-v18',
  moslem: '/technical-v19',
};

async function api(path, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(path, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...options,
      signal: controller.signal,
    });
    const text = await response.text();
    let data = {};
    if (text) {
      try { data = JSON.parse(text); } catch { data = { error: 'پاسخ سرور قابل خواندن نیست.' }; }
    }
    return { response, data };
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error('پاسخ سرور بیش از حد طول کشید؛ اتصال را بررسی کنید.');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function goHome(user) {
  const home = HOME[user?.id];
  if (!home) throw new Error('برای این حساب میز کاری تعریف نشده است.');
  window.location.replace(home);
}

async function checkExistingSession() {
  $('#status').textContent = 'در حال بررسی نشست قبلی…';
  try {
    const { response, data } = await api('/api/session');
    if (response.ok) return goHome(data.user);
  } catch {}
  $('#status').textContent = 'نام کاربری و رمز خود را وارد کنید.';
  $('#username').focus();
}

$('#togglePassword').addEventListener('click', () => {
  const input = $('#password');
  const visible = input.type === 'text';
  input.type = visible ? 'password' : 'text';
  $('#togglePassword').textContent = visible ? 'نمایش' : 'پنهان';
});

$('#loginForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = $('#submit');
  const errorBox = $('#error');
  submit.disabled = true;
  submit.textContent = 'در حال ورود…';
  errorBox.hidden = true;
  try {
    const body = {
      username: $('#username').value.trim(),
      password: $('#password').value,
    };
    const { response, data } = await api('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(data.error || `ورود انجام نشد (${response.status})`);
    submit.textContent = 'ورود موفق؛ انتقال به میز کار…';
    goHome(data.user);
  } catch (error) {
    errorBox.textContent = error instanceof Error ? error.message : 'ورود انجام نشد.';
    errorBox.hidden = false;
    submit.disabled = false;
    submit.textContent = 'ورود به میز کار';
  }
});

checkExistingSession();
