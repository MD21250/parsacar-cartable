# People, Roles, Positions and Access

## اصل معماری

منطق سیستم نباید به نام افراد وابسته باشد. Business rule باید به Position/Role/Capability وصل شود و Person/User فقط Occupant آن مسئولیت در یک بازه زمانی باشد.

مفاهیم جدا:
- Person
- User Account
- Position
- Role
- Capability/Permission
- Assignment (valid_from / valid_to)
- Delegation
- Work Queue
- Responsibility Assignment

## نمونه Mapping فعلی پارساکار

این نام‌ها Context سازمانی فعلی‌اند، نه Constant کد:
- پژمان آقمیان — مدیریت کل / تأیید نهایی در بسیاری از Workflowها
- مبین — مدیریت اجرایی/عملیاتی؛ در Workflow جدید شراکت، Occupant فعلی Position بررسی شراکت
- زهرا نوعی — کنترل مالی، دریافت/پرداخت/انتقال/هزینه/چک/بانک/تطبیق و Sepidar-related workflow طبق Permission جاری
- علیرضا محمودی — فروش و عملیات؛ بدون دسترسی به اطلاعات مالی حساس؛ Assignment عمومی او باید محدود و Server-enforced باشد
- امیر ذوالفقاری — کارهای خود و خودروهای مرتبط؛ ثبت پیشرفت/نتیجه
- داریوش سعادتی — کارهای خود و عملیات اجرایی مرتبط؛ بدون داده مالی
- ابوالفضل شاهرخی — پاره‌وقت/پروژه؛ کارهای خود و اطلاعات لازم
- یوسف ذوالفقاری — پروژه؛ کارهای خود
- مسلم رضایی چگینی — فنی/مکانیک؛ فقط Work order فنی مرتبط، نه دسترسی عمومی مالی/فرم/انبار

قبل از تغییر Permission، وضعیت جاری Repo و API باید Verify شود.

## Position-first routing

مثال‌های معماری هدف:
- `partnership_reviewer` → امروز مبین
- `general_manager` → امروز پژمان
- `finance_controller` → امروز زهرا
- `operations_sales` → امروز علیرضا
- `vehicle_intake` → یک یا چند کاربر با Capability مربوط

کد نباید بنویسد `if user == alireza` مگر در Adapter موقت و ثبت‌شده برای Migration.

## خروج کارمند

اگر علیرضا یا هر کارمند دیگری از مجموعه خارج شد:
1. User/membership غیرفعال شود؛ حذف تاریخچه ممنوع.
2. تمام Task، Approval، Vehicle responsibility، Follow-up، Queue و Workflow ownership باز Preview شوند.
3. موارد باز/آینده در یک Transaction کنترل‌شده به Person یا Position جدید منتقل شوند.
4. `original_assignee`, actor/time/reason حفظ شود.
5. اقدامات تاریخی همچنان به فرد واقعی قبلی نسبت داده شوند.

هدف: تغییر Occupant یک Position بدون تغییر سورس و با حداقل وقفه عملیاتی.

## Delegation

مرخصی/غیبت موقت با Delegation زمان‌دار حل شود، نه تغییر دائمی Role. Delegation باید start/end، scope، actor و audit داشته باشد و خودکار منقضی شود.

## RBAC

- Permission سمت Worker/API enforce شود.
- UI-only hiding ممنوع است.
- Search count/snippet، Export، Notification، AI context و Developer Console هم جزو سطح حمله دسترسی‌اند.
- هر تغییر RBAC باید Allowed/Forbidden regression test داشته باشد.
- داده مالی و سود/قیمت خرید برای نقش‌های غیرمالی نشت نکند.

## Partnership workflow

Workflow نباید «فقط مبین» و «بعد برای پژمان» را در کد بنویسد. باید:
`partnership_reviewer` → `general_manager`
باشد. Configuration پارساکار Occupantهای فعلی را تعیین می‌کند.

## تفکیک Actorها

در یک رویداد این‌ها را یکی فرض نکن:
- creator/registrar
- performer/runner
- payer
- approver/reviewer
- assignee
- custodian
- counterparty

Audit باید Actor واقعی را حفظ کند. Technical seeding principal نیز نباید به‌جای Business Actor در لاگ امنیتی جعل شود.