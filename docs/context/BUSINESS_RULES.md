# Business Rules

## 1. یک واقعیت، چند Projection کنترل‌شده

رویداد واقعی باید یک هویت مرکزی داشته باشد. سالنامه، Task، Finance، Inventory، Vehicle History و Report نباید نسخه‌های مستقل و متناقض همان واقعیت باشند.

هدف معماری جدید: `canonical event / operation id` که Projectionهای دامنه‌ای به آن متصل شوند.

## 2. داده مبهم اثر قطعی ایجاد نمی‌کند

- مبلغ نامعلوم حدس زده نمی‌شود.
- پلاک/خودروی مبهم Auto-merge نمی‌شود.
- طرف‌حساب مشابه بدون Evidence قطعی Merge نمی‌شود.
- Voice/AI/Free text ابتدا Proposal یا Review item است.
- اختلاف داده باید صف بررسی بسازد، نه اینکه یکی از مقادیر بی‌صدا Overwrite شود.

## 3. تاریخ‌ها

`created_at` با تاریخ کسب‌وکار یکی نیست. در طراحی باید در صورت نیاز این زمان‌ها جدا باشند:
- زمان واقعی رویداد عملیاتی
- تاریخ سند/فاکتور
- تاریخ بانک/Posting
- تاریخ حسابداری
- زمان ثبت در سامانه
- زمان تأیید/بازبینی

گزارش عملکرد تاریخی باید بر Event date و Performer متکی باشد، نه صرفاً Creator و زمان ورود داده.

## 4. اشخاص و Actorها

Creator، Performer، Payer، Recipient، Approver، Reviewer، Assignee، Custodian و Counterparty مفاهیم جدا هستند. عبارت «توسط فلانی» در گزارش عملیاتی الزاماً به معنی پرداخت‌کننده نیست.

شخص/شرکت باید Canonical ID داشته باشد؛ نقش‌های متفاوت او در رویدادها با همان موجودیت مرکزی مرتبط می‌شوند.

## 5. خودرو

هویت خودرو، پلاک یا مدل نیست. قواعد کامل در `VEHICLE_IDENTITY_AND_LIFECYCLE.md` است.

هر Fact مالی/انبار/قرارداد مرتبط با خودرو باید در نهایت به `vehicle_id` و در صورت اقتصادی بودن به `ownership_cycle_id` متصل شود.

## 6. فرم‌ها

فرم صرفاً Container عمومی نیست. هر فرم باید Domain semantics داشته باشد و پس از تأیید، رکوردهای معتبر دامنه را ایجاد/پیوند دهد.

شش حوزه فرم فعلی/تاریخی شامل سالنامه، گردش قطعات، ادعای تراکنش مدیر، فاکتور تأمین‌کننده، قولنامه/خریدوفروش و ورود/خروج/تحویل خودرو بوده‌اند. نام و Schema جاری را همیشه از Repo Verify کن.

## 7. داده مرجع در برابر Free Text

هر مقدار قابل شمارش/شناخت/تکرار باید تا جای ممکن Stable ID داشته باشد و از Searchable Select انتخاب شود:
- مدل/برند خودرو
- شخص/طرف‌حساب
- قطعه/SKU
- بانک/حساب
- Location/Warehouse
- Position/Assignee
- نوع Task/Event/Movement/Document

Free text برای Notes، Description، سؤال، شرح خرابی و توضیح باز باقی می‌ماند.

## 8. Audit و اصلاح

عملیات مالی/عملیاتی مهم نباید برای اصلاح، تاریخچه را نابود کنند. از Version/Revision/Reverse/Void/Reclassify/Correction و Audit before/after استفاده شود. Hard delete باید استثنا و مطابق Policy باشد.

## 9. Idempotency و Retry

Workflow، Notification، Import، Export، Seed و عملیات حساس باید در برابر Retry و Double Submit ایمن باشند. دوبار زدن Submit نباید دو Task، دو تخصیص بانکی یا دو Approval بسازد.

## 10. دسترسی

Authorization سمت API/Worker است. مخفی کردن Button کافی نیست. Search، Report، Export، Notification، AI context و Autocomplete هم باید همان Permission را رعایت کنند.

## 11. موبایل و RTL

رابط اصلی فارسی/RTL و استفاده روزمره روی Desktop و Mobile است. عملیات سریع باید بدون نیاز به ورود متن طولانی یا پیدا کردن Identifier فنی انجام شود.