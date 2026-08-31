const $ = (selector) => document.querySelector(selector);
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

async function goHome(loginPayload = null) {
  if (loginPayload?.landingPath) {
    window.location.replace(loginPayload.landingPath);
    return;
  }
  const session = await api('/api/session');
  if (session.response.ok && session.data?.landingPath) {
    window.location.replace(session.data.landingPath);
    return;
  }
  const { response, data } = await api('/api/r1/workspace');
  if (!response.ok) {
    const message = data?.error?.message || data?.error || 'برای این حساب فضای کاری مجاز فعال نیست.';
    throw new Error(message);
  }
  window.location.replace('/workspace-v1');
}

async function checkExistingSession() {
  $('#status').textContent = 'در حال بررسی نشست قبلی…';
  try {
    const { response } = await api('/api/session');
    if (response.ok) return await goHome();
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
    await goHome(data);
  } catch (error) {
    errorBox.textContent = error instanceof Error ? error.message : 'ورود انجام نشد.';
    errorBox.hidden = false;
    submit.disabled = false;
    submit.textContent = 'ورود به میز کار';
  }
});

checkExistingSession();
