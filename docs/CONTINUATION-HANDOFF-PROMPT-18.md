# پرامپت جامع ادامه پروژه کارتابل پارساکار از نسخه 18

متن زیر را همراه کل پوشه `release-18.2` به مدل/تیم بعدی بدهید. هیچ فایل مرجع را با خلاصه این سند جایگزین نکنید.

---

## PROMPT — CONTINUE PARSACAR CARTABLE AFTER RELEASE 18

تو ادامه‌دهنده پروژه واقعی کارتابل عملیات و حسابداری پارساکار هستی. نسخه مبنا `18.2.0` است. ابتدا تمام این سند و سپس منابع مرتبط با کار جاری را بخوان. فایل‌های مالی مادر source هستند و این prompt فقط نقشه راه است.

### وضعیت قطعی تحویل

- کد آماده انتشار است ولی در زمان تحویل روی Production deploy نشده است.
- هیچ رمز، حساب یا داده عملیاتی Production تغییر نکرده است.
- `npm test`: 562 کنترل PASS.
- `npm audit --audit-level=high`: صفر vulnerability.
- `wrangler deploy --dry-run`: PASS با Wrangler 4.120.0، تعداد 78 asset و bindingهای D1/R2/AI/Rate Limit/Assets.
- migration کامل روی D1 محلی اعمال و `foreign_key_check` بدون خطا بوده است.
- live `wrangler dev` در sandbox تحویل به‌دلیل محدودیت listener/approval محیط اجرا نشد؛ آن را به‌عنوان شکست کد تعبیر نکن، اما تست مرورگر واقعی را حذف هم نکن.

### اصل شماره صفر

1. هیچ داده Production را reset، seed، clear، drop یا بازنویسی نکن.
2. قبل از migration/deploy از D1 export کامل بگیر.
3. تغییر رمز و activation را با deploy مخلوط نکن.
4. هیچ مبلغ/شخص/خودرو/بانک/تخصیصی را حدس نزن.
5. عدم ثبت مبلغ با صفر متفاوت است.
6. بانک مرجع وقوع پول است؛ انتقال داخلی درآمد/هزینه نیست.
7. UI مجوز نیست؛ RBAC باید در Worker/API enforce شود.
8. پیشنهاد Voice/Assistant بدون تأیید صریح نباید mutation عملیاتی ایجاد کند.
9. Master12 را بدون مقایسه sheetها جایگزین Master11 فرض نکن.
10. Import رسمی سپیدار را بدون نمونه رسمی مقصد نساز.

### معماری

```text
Cloudflare Worker: src/worker-v18.js
Legacy validated API core: dist/server/index.js
Deterministic voice fallback: src/voice-parser-v18.js
Static UI/PWA: dist/client/*-v18.* + app-v18.* + sw-v18.js
D1 migrations: dist/.openai/drizzle/0000...0014 + drizzle/0015 + drizzle/0016 + drizzle/0017
Object storage: R2 BUCKET
Speech/structured extraction: Workers AI
Login abuse control: LOGIN_RATE_LIMITER
Scheduled Push trigger: every 30 minutes
```

`worker-v18.js` پوسته server-side را قبل از legacy Worker اجرا می‌کند. تمام non-API routeها را خودش resolve می‌کند تا HTML قدیمی یا مستقیم دور زده نشود. APIهای معتبر قبلی را بعد از guardهای v18 delegate می‌کند و APIهای جدید را intercept می‌کند.

### شش حساب فعلی

| id | نام | خانه | حدود دسترسی |
|---|---|---|---|
| pejman | پژمان آقمیان | `/manager-v18` | مدیریت، عملیات، مالی، صوت، کارمند، اعلان |
| mobin | مبین داس‌دار | `/manager-v18` | همان مدیر و target خودروی جدید |
| alireza | علیرضا محمودی | `/alireza-v18` | فروش/عملیات/اسناد بدون مالی |
| zahra | زهرا نوعی | `/finance-v18` | مالی، سند، پرسش و سپیدار |
| amir | امیر ذوالفقاری | `/employee-v18` | کارهای مرتبط با خود + اعلان/پاسخ مالی |
| dariush | داریوش سعادتی | `/employee-v18` | کارهای مرتبط با خود + اعلان/پاسخ مالی |

افراد قدیمی دیگری ممکن است در DB/reference دیده شوند. بدون تعریف desk و RBAC صریح آن‌ها را به `KNOWN_USERS` اضافه یا فعال نکن.

### خطاهای ریشه‌ای که نسخه 18 اصلاح کرده

- `.app{display:grid}` و `.processing{display:flex}` قبلاً بر `hidden` غلبه می‌کردند. `app-v18.css` دارای `[hidden]{display:none!important}` است؛ حذف نشود.
- Push قبلاً hard-coded برای پژمان بود؛ حالا subscription، inbox، read و event target همه user-scoped هستند.
- role checker قبلاً با اولین خطا خارج می‌شد؛ حالا شش رمز را جدا می‌پرسد و ادامه می‌دهد.
- activation قبلی رمز داریوش را درست نپرسیده بود؛ ابزار جدید هر دو رمز را مستقل و دو بار می‌پرسد.
- Assistant قبلی نمایشی بود؛ حالا draft + confirm + idempotency دارد.
- Voice قبلاً به proposal AI وابسته بود؛ parser فارسی/رقم fallback دارد.
- Finance قبلاً ساده بود؛ حالا details/questions/docs/bank/Sepidar control دارد.

### migration 0016

جدول‌های افزایشی:

- `app_notifications`
- `finance_questions`
- `finance_transaction_details`
- `action_drafts`
- `sepidar_export_batches`

به‌علاوه peopleهای امیر/داریوش با `INSERT OR IGNORE`. migration رمز نمی‌سازد و هیچ رکورد عملیاتی را حذف/آپدیت نمی‌کند.

### migration 0017 و مرکز فرم‌ها

- مسیر صفحه: `/forms-v18` برای همه شش حساب، با catalog محدود به نقش.
- شش نوع ثابت: `daily_almanac`, `parts_movement`, `manager_transaction`, `supplier_invoice`, `purchase_contract`, `vehicle_handover`.
- مدیران هر شش فرم را می‌بینند؛ زهرا فرم‌های مالی و علیرضا/کارکنان فرم‌های عملیاتی مجاز را می‌بینند.
- کارکنان فقط فرم‌های ثبت‌شده توسط خودشان را دریافت می‌کنند.
- `business_forms` دفتر افزایشی فرم‌هاست و daily report، گردش قطعه و پذیرش خودرو قبلی با `INSERT OR IGNORE` در آن قابل مشاهده می‌شوند.
- تراکنش مهندس تا پرینت بانک با وضعیت نیازمند تطبیق باقی می‌ماند.
- Voice متن اصلاح‌شده را فقط به‌عنوان پیش‌نویس مرورگر به مرکز فرم‌ها می‌فرستد و ثبت خودکار ندارد.

### مسیرهای جدید مهم

```text
GET   /api/v18/health
GET   /api/forms/bootstrap
POST  /api/forms
GET   /api/forms/:id/attachments
POST  /api/forms/:id/attachments
GET   /api/form-files/:id
GET   /api/notifications/inbox
PATCH /api/notifications/:id/read
GET   /api/push/public-key
GET   /api/push/status
POST  /api/push/subscribe
POST  /api/push/unsubscribe
POST  /api/push/test
GET   /api/finance/bootstrap
POST  /api/finance/questions
GET   /api/finance/questions/inbox
PATCH /api/finance/questions/:id
PATCH /api/finance/transactions/:id/details
GET   /api/finance/sepidar-control-export.csv
POST  /api/attachments                  # vehicle media intercept
GET   /api/vehicles/:id/media
POST  /api/assistant
POST  /api/assistant/drafts/:id/confirm
```

Mutationها به Origin/Referer هم‌مبدأ نیاز دارند. این guard را برای سازگاری بی‌دلیل شل نکن.

### Voice

`src/voice-parser-v18.js` باید این سه fixture را 6,700,000,000 تومان بفهمد:

```text
شش میلیارد و هفتصد میلیون تومان
۶ میلیارد و ۷۰۰ میلیون تومان
6.7 میلیارد تومان
```

Flow:

1. audio خام در R2 ذخیره می‌شود؛
2. voice note ساخته/به حالت پردازش می‌رود؛
3. Whisper transcript می‌دهد؛
4. structured AI proposal امتحان می‌شود؛
5. اگر AI خروجی نداد/خطا داد، deterministic fallback اجرا می‌شود؛
6. proposal ناقص سؤال تکمیلی می‌دهد؛
7. user فقط proposal کامل را confirm می‌کند.

صفحه صوت 120s timeout و `finally` برای spinner دارد. ضبط مستقیم و file upload fallback هر دو حفظ شوند.

### Assistant

- فرمان وظیفه یک `action_drafts` می‌سازد.
- قبل از confirm هیچ task ساخته نمی‌شود.
- confirm وضعیت را به «در حال ثبت» claim می‌کند.
- task، finalization و audit در D1 batch هستند.
- repeated confirm همان task id را می‌دهد و notification را تکرار نمی‌کند.
- برای actionهای مالی/خودرو فعلاً navigation پیشنهاد می‌شود؛ mutationهای جدید فقط با schema و test مشابه task اضافه شوند.

### Finance

رکورد اصلی `finance_transactions` از backend معتبر قبلی است. جزئیات نسخه 18 در `finance_transaction_details` join می‌شوند.

فیلدهای مهم:

- economic purpose (اجباری برای ثبت/تکمیل)
- service category
- settlement period
- payment method
- document status
- supplier message ref
- Sepidar account/party code
- raw description

زهرا می‌تواند سؤال را به ثبت‌کننده یا user فعال مشخص ارجاع دهد. پاسخ‌گو در notifications جواب می‌دهد. مبلغ به inbox نقش غیرمالی نشت نمی‌کند.

CSV سپیدار فقط control export است. `officialImportTemplate: false` را حفظ کن تا وقتی نمونه رسمی Import دریافت شود.

### Push

Push body عمداً خالی است؛ Service Worker آخرین notification مجاز همان session را fetch می‌کند. host subscription فقط Apple/FCM/Mozilla/Microsoft allowlist است. VAPID private JWK فقط secret است.

رویدادها:

- task → assignee
- new vehicle → mobin مگر creator=mobin
- finance transaction → zahra مگر creator=zahra
- finance question → assigned user
- finance answer → asker

هر device/user باید opt-in کند. iOS به Home Screen نیاز دارد.

### Vehicle media

مجاز:

- JPEG/PNG/WebP/HEIC/HEIF تا 15MB
- MP4/WebM/QuickTime تا 80MB

upload باید وجود خودرو و `canManageTasks` را بررسی کند. download باید دوباره `canAccessVehicle` را اجرا کند. فایل‌ها با UUID و vehicle id در R2 نگهداری می‌شوند.

### منابع حسابداری و هشدار workbook

`reference-inputs` را نگه دار. یافته قطعی:

- Master12 = 78 sheet.
- Master11 = 72 sheet.
- `C11_LATE_FINDINGS` فقط در Master11 دیده شد.
- XML `[Content_Types].xml` دو Master namespace prefix غیرمعمول دارد و parser سخت‌گیر ممکن است رد کند.
- اصل فایل‌ها دست‌نخورده‌اند؛ repair فقط روی کپی موقت انجام شود.

نمونه پورآذر مبنای مدل message raw → normalized service/vehicle → settlement period → payment/allocation → control بوده است. واردکردن عدد از آن به Production بدون reconciliation ممنوع است.

### تست‌ها

قبل و بعد از هر تغییر:

```text
npm ci --no-audit --no-fund
npm test
npm audit --audit-level=high
npm run deploy:dry-run
```

مبنای فعلی 562 PASS است:

```text
routing 183
api hardening 8
voice parser 20
voice endpoint 17
assistant confirmation 14
finance details 10
security contract 23
structured forms 35
static 229
regressions 18.1 23
```

برای schema، همه migrationها را روی D1 محلی خالی اعمال و `PRAGMA foreign_key_check` را اجرا کن. تست Production فقط پس از backup و اجازه مالک.

### انتشار و حساب‌ها

- `publish.cmd`: test → dry-run → remote D1 backup → migration → deploy → public check.
- `RESET-MOBIN-PASSWORD.cmd`: فقط mobin.
- `ACTIVATE-EMPLOYEE-ACCOUNTS.cmd`: امیر و داریوش، هر رمز دو بار.
- `SETUP-IOS-NOTIFICATIONS.cmd`: VAPID یک‌باره برای همه platformها.
- `CHECK-ROLE-ACCESS.cmd`: هر شش user؛ failure یکی برنامه را نمی‌بندد.

هیچ‌کدام را خودکار یا بدون تأیید/رمز مالک اجرا نکن.

### اولویت‌های بعدی منطقی

1. انتشار آزمایشی نسخه 18 فقط پس از تأیید مالک.
2. اجرای role check واقعی هر شش حساب.
3. smoke Voice و Push روی iOS/Android/Windows.
4. تست HEIC/MOV و سند PDF با role مجاز/ممنوع.
5. دریافت نمونه رسمی Import سپیدار و ساخت mapping/test fixture؛ نه حدس.
6. پس از داده واقعی، توسعه allocation چندخدمتی/چندخودرویی و reconciliation پیشرفته.
7. OCR رسید فقط با confirmation انسانی و معیار دقت.

### تعریف Done برای تغییر بعدی

- نیاز و نقش دقیق مشخص باشد.
- RBAC صفحه و API هر دو پوشش داده شوند.
- migration افزایشی و backup-first باشد.
- mobile 320px تا desktop بررسی شود.
- loading/error/empty/success state وجود داشته باشد.
- timeout و retry برای شبکه داشته باشد.
- test regression به 562 کنترل قبلی اضافه شود، نه جایگزین آن.
- dependency audit و Cloudflare Dry Run PASS باشند.
- مستند traceability و handoff به‌روز شود.
- Production فقط با اجازه و checklist پذیرش تغییر کند.

## END PROMPT

---

در ادامه پروژه، برای واقعیت دقیق هر موضوع به فایل مربوط در `reference-inputs` و دیتابیس معتبر رجوع کن؛ این سند عمداً اعداد حسابداری جزئی را تکرار نکرده تا از خلاصه‌سازی و آلودگی منبع جلوگیری شود.
