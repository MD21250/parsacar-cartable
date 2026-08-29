"use client";

import Image from "next/image";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";

import { Icon } from "./ui-next-icons";
import {
  dashboardView,
  reviewViews,
  rial,
  type IconName,
  type ViewKey,
  type WorkspaceRole,
  vehicles,
  workspaceLabels,
} from "./ui-next-data";

type GoTo = (view: ViewKey, role?: WorkspaceRole) => void;

function SectionHeader({ eyebrow, title, description, actions }: { eyebrow: string; title: string; description: string; actions?: ReactNode }) {
  return (
    <header className="page-heading">
      <div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{description}</p></div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </header>
  );
}

function Panel({ title, subtitle, children, action }: { title: string; subtitle?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="panel">
      <header className="panel-heading"><div><h2>{title}</h2>{subtitle ? <p>{subtitle}</p> : null}</div>{action}</header>
      {children}
    </section>
  );
}

function StatusTag({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "good" | "warning" | "danger" | "info" }) {
  return <span className={`status-tag ${tone}`}>{children}</span>;
}

function PrimaryButton({ children, icon = "plus", onClick }: { children: ReactNode; icon?: IconName; onClick?: () => void }) {
  return <button type="button" className="primary-action" onClick={onClick}><Icon name={icon} />{children}</button>;
}

function TextButton({ children, onClick }: { children: ReactNode; onClick?: () => void }) {
  return <button type="button" className="text-action" onClick={onClick}>{children}<Icon name="chevron" size={15} /></button>;
}

export function LoginScreen({ onEnter, onReview }: { onEnter: (role: WorkspaceRole) => void; onReview: () => void }) {
  const [error, setError] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [recovering, setRecovering] = useState(false);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (!data.get("username") || !data.get("password")) {
      setError(true);
      return;
    }
    onEnter("management");
  };

  return (
    <main className="login-surface">
      <button type="button" className="review-return" onClick={onReview}><Icon name="eye" /> مرور همهٔ نماها</button>
      <section className="login-story">
        <div className="login-brand"><Image src="/parsacar-logo.jpg" alt="نشان پارساکار" width={44} height={44} unoptimized /><span><b>پارساکار</b><small>سامانه یکپارچه عملیات خودرو</small></span></div>
        <div className="login-story-copy"><span className="eyebrow">یک مسیر روشن از ورود تا تسویه</span><h1>کار امروز،<br />بدون گم‌شدن میان فرم‌ها.</h1><p>خودرو، وظیفه، قطعه و جریان مالی در یک تجربهٔ پیوسته و متناسب با نقش شما.</p></div>
        <div className="login-proof-row"><span><Icon name="check" /> دسترسی متناسب با نقش</span><span><Icon name="check" /> تاریخچه قابل پیگیری</span><span><Icon name="check" /> طراحی فارسی و سازگار با موبایل</span></div>
      </section>
      <section className="login-card">
        <div className="login-card-head"><span className="login-lock"><Icon name="lock" /></span><div><h2>ورود امن</h2><p>برای ادامه، نام کاربری و رمز عبور خود را وارد کنید.</p></div></div>
        {recovering ? (
          <div className="recovery-state"><span><Icon name="refresh" size={25} /></span><h3>بازیابی وضعیت ورود</h3><p>اگر پیش‌تر وارد شده‌اید، آخرین فضای کاری مجاز شما بازیابی می‌شود.</p><button type="button" className="primary-action full-width" onClick={() => onEnter("management")}>بازیابی و ادامه</button><button type="button" className="text-action centered-link" onClick={() => setRecovering(false)}>بازگشت به ورود</button></div>
        ) : (
          <form onSubmit={submit} noValidate>
            <label className={error ? "field-has-error" : ""}><span>نام کاربری</span><div className="input-shell"><Icon name="users" /><input name="username" autoComplete="username" placeholder="نام کاربری" onChange={() => setError(false)} /></div></label>
            <label className={error ? "field-has-error" : ""}><span>رمز عبور</span><div className="input-shell"><Icon name="lock" /><input name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" placeholder="رمز عبور" onChange={() => setError(false)} /><button type="button" onClick={() => setShowPassword((value) => !value)} aria-label="نمایش یا پنهان‌کردن رمز"><Icon name="eye" /></button></div></label>
            {error ? <div className="form-error" role="alert"><Icon name="warning" /><span><b>ورود کامل نشد</b>نام کاربری و رمز عبور را وارد کنید، سپس دوباره تلاش کنید.</span></div> : null}
            <button type="submit" className="primary-action full-width login-submit">ورود به میز کار<Icon name="arrow" /></button>
            <button type="button" className="recovery-link" onClick={() => setRecovering(true)}>بازیابی وضعیت ورود</button>
          </form>
        )}
        <footer>دسترسی‌ها پس از ورود و بر اساس نقش سازمانی اعمال می‌شوند.</footer>
      </section>
    </main>
  );
}

export function ReviewScreen({ onOpen }: { onOpen: GoTo }) {
  return (
    <main className="review-surface">
      <header className="review-hero">
        <div className="review-brand"><Image src="/parsacar-logo.jpg" alt="نشان پارساکار" width={44} height={44} unoptimized /><span><b>پارساکار</b><small>مرور طراحی رابط آینده</small></span></div>
        <div className="review-hero-copy"><span className="eyebrow">نمونهٔ تعاملی مستقل</span><h1>از ورود تا بستن پرونده،<br />یک مسیر یکپارچه و آرام.</h1><p>ده نمای اصلی با زبان فارسی، ناوبری مبتنی بر نقش و زمینهٔ ثابت خودرو و چرخه. برای باز کردن هر نما روی آن بزنید.</p></div>
        <div className="review-principles"><span><Icon name="check" /> نقش‌محور</span><span><Icon name="check" /> راست‌به‌چپ واقعی</span><span><Icon name="check" /> بدون شناسه داخلی</span><span><Icon name="check" /> آمادهٔ لمس</span></div>
      </header>

      <section className="review-role-launchers" aria-label="ورود مستقیم به فضاهای کاری">
        {(Object.keys(workspaceLabels) as WorkspaceRole[]).map((role) => (
          <button type="button" key={role} onClick={() => onOpen(dashboardView[role], role)}>
            <span className="role-launch-icon"><Icon name={role === "management" ? "chart" : role === "operations" ? "wrench" : "wallet"} /></span>
            <span><small>ورود به فضای</small><b>{workspaceLabels[role]}</b></span>
            <Icon name="chevron" />
          </button>
        ))}
      </section>

      <section className="review-board">
        <div className="review-board-heading"><div><span className="eyebrow">نقشهٔ تجربه</span><h2>همهٔ نماها در یک نگاه</h2></div><p>مسیر پیشنهادی: ورود ← میز کار ← خودرو یا کار ← جزئیات و اقدام</p></div>
        <div className="review-grid">
          {reviewViews.map((item, index) => (
            <button type="button" className={`review-card tone-${index % 4}`} key={item.view} onClick={() => onOpen(item.view, item.role)}>
              <span className="review-card-number">{new Intl.NumberFormat("fa-IR", { minimumIntegerDigits: 2 }).format(index + 1)}</span>
              <span className="review-card-icon"><Icon name={item.icon} size={24} /></span>
              <span className="review-card-copy"><small>{item.eyebrow}</small><b>{item.title}</b><em>{item.description}</em></span>
              <span className="review-card-open">مشاهده <Icon name="chevron" size={15} /></span>
            </button>
          ))}
        </div>
      </section>
      <footer className="review-footer"><span>داده‌های این نمونه ساختگی و فقط برای مرور طراحی هستند.</span><button type="button" onClick={() => onOpen("login", "management")}>شروع از صفحه ورود <Icon name="arrow" /></button></footer>
    </main>
  );
}

export function ManagementDashboard({ onGo }: { onGo: GoTo }) {
  return (
    <div className="screen-stack">
      <SectionHeader eyebrow="چهارشنبه، ۴ شهریور" title="تصمیم‌های امروز مدیریت" description="مواردی که برای حرکت روان خودروها و بستن پرونده‌ها به توجه شما نیاز دارند." actions={<><button className="secondary-action" type="button" onClick={() => onGo("notifications")}><Icon name="bell" /> ۴ هشدار</button><PrimaryButton icon="plus" onClick={() => onGo("tasks")}>اقدام جدید</PrimaryButton></>} />
      <section className="metric-strip five-up">
        <Metric icon="car" label="خودروهای در جریان" value="۲۲" note="۴ خودرو نزدیک تحویل" tone="orange" />
        <Metric icon="clipboard" label="وظایف باز" value="۱۴" note="۳ مورد فوری" tone="red" />
        <Metric icon="clock" label="تحویل امروز" value="۳" note="همه طبق برنامه" tone="green" />
        <Metric icon="wallet" label="مانده دریافتنی" value="۴٫۸ میلیارد" note="۲ پرونده نیازمند تطبیق" tone="blue" />
        <Metric icon="warning" label="تعهدات باز" value="۷" note="۲ مبلغ هنوز نهایی نیست" tone="amber" />
      </section>

      <div className="dashboard-grid management-grid">
        <Panel title="اقدام‌های فوری" subtitle="بر اساس اثر و موعد مرتب شده" action={<TextButton onClick={() => onGo("notifications")}>مشاهده همه</TextButton>}>
          <div className="action-list">
            <ActionRow priority="بحرانی" tone="danger" title="سه خودرو با تأخیر بیش از دو روز" meta="نیازمند تصمیم برای زمان تحویل" icon="car" />
            <ActionRow priority="فوری" tone="warning" title="تأیید سفارش قطعات تعمیر بدنه" meta="چهار قلم · مهلت تا ساعت ۱۲" icon="box" />
            <ActionRow priority="بررسی" tone="info" title="دو پرداخت بدون تطبیق کامل" meta="مدرک پرداخت ثبت شده است" icon="bank" />
            <ActionRow priority="امروز" tone="neutral" title="بازبینی برنامه تحویل هفته" meta="پنج خودرو در صف تحویل" icon="calendar" />
          </div>
        </Panel>
        <Panel title="روند مالی مجموعه" subtitle="گردش مجاز ۳۰ روز اخیر" action={<span className="legend"><i className="income" />دریافت <i className="expense" />پرداخت</span>}>
          <div className="trend-chart" aria-label="نمودار نمایشی دریافت و پرداخت">
            {[42, 55, 48, 68, 61, 78, 66, 84, 73, 88, 81, 92].map((value, index) => <span key={index} style={{ "--bar": `${value}%` } as React.CSSProperties}><i /><b /></span>)}
          </div>
          <div className="chart-summary"><div><small>دریافت این ماه</small><b>۱۶٫۴ میلیارد ریال</b></div><div><small>پرداخت این ماه</small><b>۱۲٫۸ میلیارد ریال</b></div><StatusTag tone="good">خالص مثبت</StatusTag></div>
        </Panel>
        <Panel title="وضعیت خودروها" subtitle="مرحله فعلی و گلوگاه نزدیک" action={<TextButton onClick={() => onGo("vehicles")}>همه خودروها</TextButton>}>
          <div className="compact-vehicle-list">
            {vehicles.slice(0, 4).map((vehicle) => <button type="button" key={vehicle.key} onClick={() => onGo("dossier")}><span className="vehicle-monogram">{vehicle.name.slice(0, 1)}</span><span><b>{vehicle.name}</b><small>{vehicle.status} · {vehicle.attention}</small></span><div className="progress-inline"><i style={{ width: `${vehicle.progress}%` }} /></div><span className="muted">{vehicle.due}</span><Icon name="chevron" /></button>)}
          </div>
        </Panel>
        <Panel title="عملکرد گروه‌ها" subtitle="ترکیب تکمیل به‌موقع، کیفیت گزارش و بازگشت برای اصلاح">
          <div className="performance-list">
            {[{ name: "پذیرش و ارزیابی", score: 88, note: "۱۲ کار تکمیل‌شده" }, { name: "تعمیرات و فنی", score: 76, note: "۲ مورد بازگشت برای اصلاح" }, { name: "فروش و تحویل", score: 93, note: "۵ تحویل بدون تأخیر" }, { name: "تأمین و انبار", score: 81, note: "یک کمبود اثرگذار" }].map((item) => <div key={item.name}><span><b>{item.name}</b><small>{item.note}</small></span><div className="score-track"><i style={{ width: `${item.score}%` }} /></div><strong>{new Intl.NumberFormat("fa-IR").format(item.score)}٪</strong></div>)}
          </div>
        </Panel>
      </div>
      <QuickActions onGo={onGo} role="management" />
    </div>
  );
}

export function OperationsDashboard({ onGo }: { onGo: GoTo }) {
  return (
    <div className="screen-stack operations-theme">
      <SectionHeader eyebrow="میز کار فروش و عملیات" title="امروز چه چیزی باید حرکت کند؟" description="خودروهای در جریان، کارهای موعددار و قطعات موردنیاز؛ بدون نمایش اطلاعات مالی." actions={<PrimaryButton icon="car" onClick={() => onGo("vehicles")}>ورود خودروی جدید</PrimaryButton>} />
      <section className="operations-quick-grid">
        <QuickActionCard icon="car" title="پذیرش خودرو" description="ثبت ورود، تصاویر و وضعیت اولیه" onClick={() => onGo("vehicles")} />
        <QuickActionCard icon="users" title="ارجاع کار" description="انتخاب گروه یا پیمانکار مجاز" onClick={() => onGo("tasks")} />
        <QuickActionCard icon="box" title="دریافت قطعه" description="ثبت رسید و محل نگهداری" onClick={() => onGo("inventory")} />
        <QuickActionCard icon="image" title="گزارش روزانه" description="ثبت توضیح و تصویر پیشرفت" onClick={() => onGo("tasks")} />
      </section>
      <section className="metric-strip four-up">
        <Metric icon="car" label="خودروهای در جریان" value="۱۲" note="۳ خودرو خارج از مجموعه" tone="orange" />
        <Metric icon="clock" label="وظایف امروز" value="۸" note="۲ مورد تا یک ساعت دیگر" tone="red" />
        <Metric icon="wrench" label="کارهای پیمانکار" value="۵" note="۲ مورد منتظر دریافت" tone="blue" />
        <Metric icon="box" label="قطعه در انتظار نصب" value="۹" note="۳ مورد برای امروز" tone="amber" />
      </section>
      <div className="dashboard-grid operations-grid">
        <Panel title="برنامه امروز" subtitle="مسئول و موعد هر اقدام روشن است" action={<TextButton onClick={() => onGo("tasks")}>همه وظایف</TextButton>}>
          <div className="day-timeline">
            {[
              ["۰۹:۰۰", "تحویل خودرو به مرکز خدمات بدنه", "تویوتا راو۴ سفید", "در جریان"],
              ["۱۰:۳۰", "دریافت و کنترل چراغ عقب", "چانگان سی‌اس۳۵ نقره‌ای", "فوری"],
              ["۱۲:۰۰", "بازبینی نهایی رنگ سپر", "تویوتا راو۴ سفید", "در انتظار"],
              ["۱۵:۰۰", "آماده‌سازی مدارک تحویل", "کی‌ام‌سی تی۸ مشکی", "امروز"],
            ].map(([time, title, vehicle, status]) => <button type="button" key={time} onClick={() => onGo("tasks")}><time>{time}</time><span className="timeline-dot" /><span><b>{title}</b><small>{vehicle}</small></span><StatusTag tone={status === "فوری" ? "danger" : status === "در جریان" ? "good" : "neutral"}>{status}</StatusTag><Icon name="chevron" /></button>)}
          </div>
        </Panel>
        <Panel title="خودروهای در جریان" subtitle="مرحله، مسئول و مانع بعدی" action={<TextButton onClick={() => onGo("vehicles")}>نمایش فهرست</TextButton>}>
          <div className="vehicle-kanban-list">
            {vehicles.slice(0, 4).map((vehicle) => <button type="button" key={vehicle.key} onClick={() => onGo("dossier")}><div className="kanban-row-head"><span><b>{vehicle.name}</b><small>{vehicle.plate}</small></span><StatusTag tone={vehicle.progress > 90 ? "good" : vehicle.progress < 40 ? "info" : "warning"}>{vehicle.status}</StatusTag></div><div className="kanban-progress"><i style={{ width: `${vehicle.progress}%` }} /></div><div className="kanban-meta"><span><Icon name="users" size={15} /> {vehicle.owner}</span><span><Icon name="clock" size={15} /> {vehicle.due}</span></div></button>)}
          </div>
        </Panel>
        <Panel title="ارجاع‌های بیرون مجموعه" subtitle="کارهای سپرده‌شده به پیمانکاران و زمان بازگشت">
          <div className="provider-list">
            {[{ title: "رنگ سپر جلو", center: "مرکز خدمات بدنه شرق", due: "بازگشت امروز ۱۶:۰۰", tone: "warning" as const }, { title: "بررسی سیستم دو دیفرانسیل", center: "مرکز فنی منتخب", due: "گزارش فردا ۱۰:۰۰", tone: "info" as const }, { title: "روکش صندلی", center: "کارگاه تودوزی همکار", due: "تحویل پنجشنبه", tone: "neutral" as const }].map((item) => <div key={item.title}><span className="provider-icon"><Icon name="wrench" /></span><span><b>{item.title}</b><small>{item.center}</small></span><StatusTag tone={item.tone}>{item.due}</StatusTag></div>)}
          </div>
        </Panel>
        <Panel title="وضعیت قطعات امروز" subtitle="موجودی عملیاتی؛ بدون مبلغ">
          <div className="inventory-glance"><div><span className="ring orange">۳</span><b>آماده نصب</b><small>برای دو خودرو</small></div><div><span className="ring blue">۴</span><b>در راه</b><small>تا فردا می‌رسد</small></div><div><span className="ring red">۲</span><b>کمبود</b><small>نیازمند پیگیری</small></div></div>
          <TextButton onClick={() => onGo("inventory")}>رفتن به انبار</TextButton>
        </Panel>
      </div>
    </div>
  );
}

export function FinanceDashboard({ onGo }: { onGo: GoTo }) {
  return (
    <div className="screen-stack finance-theme">
      <SectionHeader eyebrow="میز کار مالی" title="کنترل جریان وجه و پرونده‌های باز" description="تصویر فشردهٔ بانک‌ها، تطبیق‌ها و اسنادی که برای تسویه نیاز به تکمیل دارند." actions={<><button type="button" className="secondary-action" onClick={() => onGo("notifications")}><Icon name="warning" /> ۶ مورد بررسی</button><PrimaryButton icon="plus" onClick={() => onGo("bank")}>ثبت پرداخت یا دریافت</PrimaryButton></>} />
      <section className="bank-account-strip">
        {[{ bank: "بانک ملی ایران", purpose: "دریافت‌های رسمی", balance: 12840000000, state: "به‌روز تا امروز", accent: "navy" }, { bank: "بلوبانک", purpose: "هزینه‌های جاری", balance: 2740000000, state: "به‌روز تا ۲ ساعت پیش", accent: "blue" }, { bank: "بانک ملت", purpose: "گردش عملیاتی", balance: 6850000000, state: "نیازمند دریافت صورتحساب", accent: "red" }].map((account) => <button type="button" key={account.bank} className={`bank-account-card ${account.accent}`} onClick={() => onGo("bank")}><span className="bank-symbol"><Icon name="bank" /></span><span><small>{account.purpose}</small><b>{account.bank}</b></span><strong>{rial(account.balance)}</strong><em>{account.state}</em><Icon name="chevron" /></button>)}
      </section>
      <section className="metric-strip four-up">
        <Metric icon="arrow" label="دریافت امروز" value="۱٫۹ میلیارد" note="۵ تراکنش" tone="green" />
        <Metric icon="arrow" label="پرداخت امروز" value="۸۴۰ میلیون" note="۸ تراکنش" tone="red" />
        <Metric icon="refresh" label="انتقال داخلی" value="۲ مورد" note="اثر خالص صفر" tone="blue" />
        <Metric icon="warning" label="اسناد ناقص" value="۶" note="۲ مورد موعد امروز" tone="amber" />
      </section>
      <div className="dashboard-grid finance-grid">
        <Panel title="موارد نیازمند بررسی" subtitle="براساس موعد و اثر مرتب شده" action={<TextButton onClick={() => onGo("notifications")}>صف کامل</TextButton>}>
          <div className="reconciliation-list">
            <ReconcileRow tone="danger" title="دریافت مشتری با کسری تطبیق" meta="۳۰ میلیون ریال باقی‌مانده · تحویل انجام شده" action="بررسی تخصیص" />
            <ReconcileRow tone="warning" title="پرداخت توسط شخص ثالث" meta="مدرک پیوست شده · پرداخت‌کننده نیازمند تأیید" action="تکمیل طرف‌ها" />
            <ReconcileRow tone="info" title="انتقال داخلی جفت‌نشده" meta="خروج ثبت شده · ورود متناظر یافت نشد" action="پیدا کردن طرف دوم" />
            <ReconcileRow tone="neutral" title="هزینه خودرو بدون تصویر سند" meta="پرونده تویوتا راو۴ سفید" action="درخواست مدرک" />
          </div>
        </Panel>
        <Panel title="جریان وجه ۳۰ روز اخیر" subtitle="دریافت، پرداخت و خالص روزانه">
          <div className="cashflow-chart">
            {[18, 32, 22, 44, 35, 52, 47, 61, 42, 68, 58, 73, 64, 79].map((value, index) => <span key={index}><i style={{ height: `${value}%` }} /><b style={{ height: `${Math.max(12, value - 18)}%` }} /></span>)}
          </div>
          <div className="cashflow-footer"><span><i className="income" />دریافت</span><span><i className="expense" />پرداخت</span><strong>خالص دوره: ۳٫۶ میلیارد ریال</strong></div>
        </Panel>
        <Panel title="پرونده‌های نزدیک تسویه" subtitle="مانده و مانع آخر" action={<TextButton onClick={() => onGo("vehicles")}>همه پرونده‌ها</TextButton>}>
          <div className="settlement-list">
            {[{ vehicle: "کی‌ام‌سی تی۸ مشکی", remaining: "صفر", blocker: "یک سند فروش ناقص", tone: "good" as const }, { vehicle: "دایون وای۵ آبی", remaining: "۱۲۰ میلیون ریال", blocker: "تطبیق دریافت مشتری", tone: "warning" as const }, { vehicle: "تویوتا راو۴ سفید", remaining: "مبلغ نهایی نشده", blocker: "کار بیرون مجموعه باز است", tone: "danger" as const }].map((item) => <button type="button" key={item.vehicle} onClick={() => onGo("dossier")}><span><b>{item.vehicle}</b><small>{item.blocker}</small></span><span><small>مانده</small><b>{item.remaining}</b></span><StatusTag tone={item.tone}>{item.tone === "good" ? "آماده بررسی" : "باز"}</StatusTag><Icon name="chevron" /></button>)}
          </div>
        </Panel>
        <Panel title="پوشش صورتحساب بانک" subtitle="تازه‌بودن دادهٔ هر حساب">
          <div className="coverage-list"><Coverage bank="بانک ملی ایران" width={100} label="کامل تا امروز" tone="good" /><Coverage bank="بلوبانک" width={96} label="کامل تا ۲ ساعت پیش" tone="good" /><Coverage bank="بانک ملت" width={72} label="سه روز عقب‌تر" tone="warning" /></div>
          <TextButton onClick={() => onGo("bank")}>مدیریت صورتحساب‌ها</TextButton>
        </Panel>
      </div>
    </div>
  );
}

function Metric({ icon, label, value, note, tone }: { icon: IconName; label: string; value: string; note: string; tone: string }) {
  return <div className={`metric-item ${tone}`}><span className="metric-icon"><Icon name={icon} /></span><span><small>{label}</small><b>{value}</b><em>{note}</em></span></div>;
}

function ActionRow({ priority, tone, title, meta, icon }: { priority: string; tone: "danger" | "warning" | "info" | "neutral"; title: string; meta: string; icon: IconName }) {
  return <button type="button"><span className={`action-icon ${tone}`}><Icon name={icon} /></span><span><b>{title}</b><small>{meta}</small></span><StatusTag tone={tone}>{priority}</StatusTag><Icon name="chevron" /></button>;
}

function QuickActionCard({ icon, title, description, onClick }: { icon: IconName; title: string; description: string; onClick: () => void }) {
  return <button type="button" className="quick-action-card" onClick={onClick}><span><Icon name={icon} /></span><b>{title}</b><small>{description}</small><Icon name="chevron" size={16} /></button>;
}

function ReconcileRow({ tone, title, meta, action }: { tone: "danger" | "warning" | "info" | "neutral"; title: string; meta: string; action: string }) {
  return <button type="button"><span className={`severity-bar ${tone}`} /><span><b>{title}</b><small>{meta}</small></span><em>{action}</em><Icon name="chevron" /></button>;
}

function Coverage({ bank, width, label, tone }: { bank: string; width: number; label: string; tone: "good" | "warning" }) {
  return <div><span><b>{bank}</b><small>{label}</small></span><div className={`coverage-track ${tone}`}><i style={{ width: `${width}%` }} /></div><strong>{new Intl.NumberFormat("fa-IR").format(width)}٪</strong></div>;
}

function QuickActions({ onGo, role }: { onGo: GoTo; role: WorkspaceRole }) {
  const items = role === "management" ? [{ title: "مرور خودروها", icon: "car" as const, view: "vehicles" as const }, { title: "ساخت دستورکار", icon: "clipboard" as const, view: "tasks" as const }, { title: "بررسی انبار", icon: "box" as const, view: "inventory" as const }, { title: "مرور مالی", icon: "bank" as const, view: "bank" as const }] : [];
  return <section className="quick-actions-row"><div><span className="eyebrow">دسترسی سریع</span><h2>کار را از همین‌جا ادامه دهید</h2></div>{items.map((item) => <button type="button" key={item.view} onClick={() => onGo(item.view)}><Icon name={item.icon} /><span>{item.title}</span><Icon name="chevron" size={15} /></button>)}</section>;
}

export function VehicleListScreen({ role, onGo }: { role: WorkspaceRole; onGo: GoTo }) {
  const [query, setQuery] = useState("");
  const filteredVehicles = useMemo(() => vehicles.filter((vehicle) => `${vehicle.name} ${vehicle.model} ${vehicle.plate} ${vehicle.status}`.includes(query.trim())), [query]);
  const canCreate = role !== "finance";
  return (
    <div className="screen-stack">
      <SectionHeader eyebrow="خودروها" title="فهرست خودروهای مجموعه" description="جست‌وجو با نام، مدل یا پلاک؛ وضعیت مالکیت و مرحلهٔ هر خودرو در یک نگاه." actions={canCreate ? <PrimaryButton icon="plus">ایجاد خودروی جدید</PrimaryButton> : undefined} />
      <section className="filter-toolbar">
        <label className="search-field"><Icon name="search" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="جست‌وجوی پلاک، نام، مدل یا وضعیت…" /></label>
        <label><span>مرحله</span><select><option>همه مرحله‌ها</option><option>بررسی اولیه</option><option>در جریان تعمیر</option><option>آماده فروش</option></select></label>
        <label><span>مسئول</span><select><option>همه گروه‌ها</option><option>پذیرش و ارزیابی</option><option>تعمیرات و فنی</option><option>فروش و تحویل</option></select></label>
        <label><span>مالکیت</span><select><option>چرخه‌های فعال</option><option>نزدیک بستن</option><option>بسته‌شده</option></select></label>
        <button type="button" className="icon-button filter-button" aria-label="فیلترهای بیشتر"><Icon name="filter" /></button>
      </section>
      <section className="vehicle-table-panel">
        <header><span><b>{new Intl.NumberFormat("fa-IR").format(filteredVehicles.length)} خودرو</b><small>نتیجه بر اساس فیلترهای فعلی</small></span><button type="button" className="secondary-action compact"><Icon name="refresh" /> به‌روزرسانی</button></header>
        <div className="vehicle-table desktop-only-table">
          <div className="vehicle-table-head"><span>خودرو</span><span>چرخه مالکیت</span><span>مرحله فعلی</span><span>مسئول</span><span>موعد بعدی</span><span>پیشرفت</span><span /></div>
          {filteredVehicles.map((vehicle) => <button type="button" className="vehicle-table-row" key={vehicle.key} onClick={() => onGo("dossier")}><span className="vehicle-cell"><i>{vehicle.name.slice(0, 1)}</i><span><b>{vehicle.name}</b><small>{vehicle.plate} · {vehicle.model}</small></span></span><span><b>{vehicle.cycle}</b><small>فعال</small></span><span><StatusTag tone={vehicle.progress > 90 ? "good" : vehicle.progress < 40 ? "info" : "warning"}>{vehicle.status}</StatusTag></span><span>{vehicle.owner}</span><span>{vehicle.due}</span><span><div className="table-progress"><i style={{ width: `${vehicle.progress}%` }} /></div><small>{new Intl.NumberFormat("fa-IR").format(vehicle.progress)}٪</small></span><Icon name="chevron" /></button>)}
        </div>
        <div className="vehicle-mobile-list">
          {filteredVehicles.map((vehicle) => <button type="button" key={vehicle.key} onClick={() => onGo("dossier")}><div className="mobile-vehicle-head"><span className="vehicle-monogram">{vehicle.name.slice(0, 1)}</span><span><b>{vehicle.name}</b><small>{vehicle.plate}</small></span><StatusTag tone={vehicle.progress > 90 ? "good" : vehicle.progress < 40 ? "info" : "warning"}>{vehicle.status}</StatusTag></div><div className="mobile-vehicle-meta"><span><small>چرخه</small><b>{vehicle.cycle}</b></span><span><small>مسئول</small><b>{vehicle.owner}</b></span></div><div className="mobile-vehicle-foot"><span><Icon name="clock" size={15} />{vehicle.due}</span><span>باز کردن پرونده <Icon name="chevron" size={15} /></span></div></button>)}
        </div>
      </section>
    </div>
  );
}

export function VehicleDossierScreen({ role, onGo, onConfirmClose }: { role: WorkspaceRole; onGo: GoTo; onConfirmClose: () => void }) {
  const [tab, setTab] = useState("summary");
  const vehicle = vehicles[0];
  const tabs = [{ key: "summary", label: "خلاصه" }, { key: "timeline", label: "خط زمانی" }, { key: "tasks", label: "وظایف" }, { key: "parts", label: "قطعات" }, { key: "documents", label: "اسناد و تصاویر" }, { key: "parties", label: "طرف‌حساب‌ها" }, ...(role !== "operations" ? [{ key: "finance", label: "مالی و تسویه" }] : [])];
  return (
    <div className="screen-stack dossier-screen">
      <section className="dossier-hero">
        <div className="vehicle-visual"><span className="vehicle-silhouette"><Icon name="car" size={44} /></span><StatusTag tone="warning">{vehicle.status}</StatusTag></div>
        <div className="dossier-title"><span className="eyebrow">پرونده خودرو</span><h1>{vehicle.name}</h1><p>{vehicle.model}</p><div className="identity-row"><span className="plate-view"><small>ایران</small><b>۱۱</b><strong>۳۲۱ ب ۵۵</strong></span><span><small>شماره شناسایی خودرو</small><b className="latin-value">{vehicle.vin}</b></span><span><small>چرخه مالکیت</small><b>{vehicle.cycle}</b></span></div></div>
        <div className="dossier-actions"><button type="button" className="secondary-action"><Icon name="more" /> اقدام‌ها</button><PrimaryButton icon="plus" onClick={() => onGo("tasks")}>وظیفه جدید</PrimaryButton></div>
      </section>
      <nav className="dossier-tabs" aria-label="بخش‌های پرونده">{tabs.map((item) => <button type="button" key={item.key} className={tab === item.key ? "is-active" : ""} onClick={() => setTab(item.key)}>{item.label}</button>)}</nav>
      <div className="dossier-layout">
        <section className="dossier-primary">
          <Panel title={tab === "summary" ? "وضعیت فعلی" : tabs.find((item) => item.key === tab)?.label ?? "جزئیات"} subtitle={tab === "summary" ? "آخرین وضعیت ثبت‌شده برای این چرخه" : "اطلاعات این بخش در نمونهٔ تعاملی به‌صورت خلاصه نمایش داده شده است"}>
            {tab === "summary" ? <DossierSummary onGo={onGo} /> : <DossierTabPlaceholder tab={tab} role={role} onGo={onGo} />}
          </Panel>
          <Panel title="خط زمانی خودرو" subtitle="از ورود تا وضعیت فعلی" action={<TextButton onClick={() => setTab("timeline")}>نمای کامل</TextButton>}>
            <div className="event-timeline">
              {[{ title: "ورود خودرو به مجموعه", date: "۲۸ مرداد · ۰۹:۱۵", detail: "پذیرش در شعبه مرکزی", icon: "car" as const, done: true }, { title: "ارزیابی اولیه و ثبت تصاویر", date: "۲۸ مرداد · ۱۱:۴۰", detail: "۱۲ تصویر و یک گزارش", icon: "image" as const, done: true }, { title: "تأمین قطعات بدنه", date: "۳۰ مرداد · ۱۴:۱۰", detail: "سه قلم دریافت شد", icon: "box" as const, done: true }, { title: "تعمیرات نهایی", date: "امروز · در جریان", detail: "بازبینی رنگ سپر باقی مانده", icon: "wrench" as const, done: false }, { title: "آماده‌سازی برای فروش", date: "پس از تأیید نهایی", detail: "مرحله بعدی", icon: "check" as const, done: false }].map((event) => <div key={event.title} className={event.done ? "is-done" : ""}><span className="event-icon"><Icon name={event.icon} /></span><span><b>{event.title}</b><small>{event.detail}</small></span><time>{event.date}</time></div>)}
            </div>
          </Panel>
        </section>
        <aside className="dossier-aside">
          <Panel title="کارهای باز" action={<span className="count-badge">۳</span>}>
            <div className="dossier-task-list"><button type="button" onClick={() => onGo("tasks")}><span><b>تأیید رنگ سپر</b><small>فوری · امروز ۱۲:۰۰</small></span><StatusTag tone="danger">فوری</StatusTag></button><button type="button" onClick={() => onGo("tasks")}><span><b>کنترل کیفیت نصب چراغ</b><small>تا فردا</small></span><StatusTag tone="warning">باز</StatusTag></button><button type="button" onClick={() => onGo("tasks")}><span><b>تکمیل تصاویر نهایی</b><small>پس از تعمیر</small></span><StatusTag>برنامه‌ریزی‌شده</StatusTag></button></div>
          </Panel>
          <section className="dossier-stats-grid"><button type="button" onClick={() => setTab("parts")}><Icon name="box" /><span><small>قطعات</small><b>۵ قلم</b><em>۳ نصب‌شده</em></span></button><button type="button" onClick={() => setTab("documents")}><Icon name="document" /><span><small>اسناد</small><b>۸ سند</b><em>یک مورد ناقص</em></span></button><button type="button" onClick={() => setTab("parties")}><Icon name="users" /><span><small>طرف‌حساب‌ها</small><b>۴ مجموعه</b><em>همه مشخص</em></span></button><button type="button" onClick={() => setTab("timeline")}><Icon name="image" /><span><small>رسانه</small><b>۲۴ تصویر</b><em>۲ گزارش</em></span></button></section>
          {role !== "operations" ? <section className="close-status"><div><span className="close-icon"><Icon name="lock" /></span><span><small>وضعیت مالی چرخه</small><b>آماده بستن نیست</b></span></div><ul><li className="done"><Icon name="check" /> مانده مشتری صفر است</li><li><Icon name="warning" /> مبلغ کار بدنه نهایی نشده</li><li><Icon name="warning" /> یک سند هزینه ناقص است</li></ul><button type="button" onClick={onConfirmClose}>بررسی شرایط و بستن پرونده</button></section> : <section className="operations-privacy-note"><Icon name="lock" /><span><b>اطلاعات مالی حفاظت شده است</b><small>در فضای عملیات فقط وضعیت اجرایی پرونده نمایش داده می‌شود.</small></span></section>}
        </aside>
      </div>
    </div>
  );
}

function DossierSummary({ onGo }: { onGo: GoTo }) {
  return <div className="dossier-summary-grid"><div><small>محل فعلی</small><b>مرکز خدمات بدنه شرق</b><span>خارج از مجموعه</span></div><div><small>مسئول مرحله</small><b>گروه پذیرش و فنی</b><span>پیگیری امروز ۱۲:۰۰</span></div><div><small>زمان ورود</small><b>۲۸ مرداد · ۰۹:۱۵</b><span>شعبه مرکزی</span></div><div><small>مرحله بعدی</small><b>کنترل کیفیت نهایی</b><span>پس از تأیید رنگ</span></div><div className="summary-note"><Icon name="warning" /><span><b>یک مانع برای حرکت به مرحله بعد</b><small>رنگ سپر باید بازبینی و تأیید شود.</small></span><button type="button" onClick={() => onGo("tasks")}>دیدن وظیفه</button></div></div>;
}

function DossierTabPlaceholder({ tab, role, onGo }: { tab: string; role: WorkspaceRole; onGo: GoTo }) {
  const content: Record<string, { icon: IconName; title: string; text: string; action: string; view: ViewKey }> = {
    timeline: { icon: "clock", title: "۲۱ رویداد مرتب‌شده", text: "ورود، ارجاع، تعمیر، دریافت قطعه و تحویل در یک خط زمانی قابل پیگیری‌اند.", action: "مرور خط زمانی", view: "dossier" },
    tasks: { icon: "clipboard", title: "۳ وظیفه باز", text: "هر کار، مسئول، موعد، اولویت و تاریخچه تغییر روشن دارد.", action: "رفتن به دستورکار", view: "tasks" },
    parts: { icon: "box", title: "۵ قلم مرتبط", text: "سه قطعه نصب شده، یک قطعه برگشت خورده و یک قطعه هنوز در انبار است.", action: "رفتن به انبار", view: "inventory" },
    documents: { icon: "document", title: "۸ سند و ۲۴ تصویر", text: "تصاویر، مدارک مالکیت و گزارش‌های کار براساس نوع دسته‌بندی شده‌اند.", action: "مرور مدارک", view: "dossier" },
    parties: { icon: "users", title: "۴ طرف‌حساب مرتبط", text: "فروشنده، مرکز خدمات، تأمین‌کننده قطعه و خریدار در نقش‌های مستقل دیده می‌شوند.", action: "مرور ارتباط‌ها", view: "dossier" },
    finance: { icon: "wallet", title: "وضعیت مالی باز", text: "مانده مشتری صفر است؛ مبلغ کار بدنه و یک سند هزینه هنوز کامل نیست.", action: "رفتن به مالی", view: "bank" },
  };
  const item = content[tab] ?? content.timeline;
  if (role === "operations" && tab === "finance") return null;
  return <div className="tab-placeholder"><span><Icon name={item.icon} size={32} /></span><h3>{item.title}</h3><p>{item.text}</p><button type="button" className="secondary-action" onClick={() => onGo(item.view)}>{item.action}<Icon name="chevron" /></button></div>;
}

export function TasksScreen({ onGo }: { onGo: GoTo }) {
  const [selected, setSelected] = useState("task-a");
  return (
    <div className="screen-stack">
      <SectionHeader eyebrow="وظایف و دستورکار" title="کار روشن، مسئول روشن، موعد روشن" description="ایجاد و ارجاع کار، گزارش پیشرفت و تاریخچه تغییرات در یک جریان ساده." actions={<PrimaryButton icon="plus">وظیفه جدید</PrimaryButton>} />
      <section className="task-summary-strip"><span><b>۱۴</b><small>وظیفه باز</small></span><span className="danger"><b>۳</b><small>عقب‌افتاده</small></span><span className="warning"><b>۵</b><small>موعد امروز</small></span><span className="good"><b>۹</b><small>تکمیل این هفته</small></span><label><Icon name="search" /><input placeholder="جست‌وجوی وظیفه یا خودرو…" /></label></section>
      <div className="tasks-layout">
        <section className="task-board">
          {[
            { title: "فوری و عقب‌افتاده", count: 3, tone: "danger", tasks: [{ key: "task-a", title: "تأیید رنگ سپر جلو", vehicle: "تویوتا راو۴ سفید", due: "۲ ساعت تأخیر", tags: ["بدنه", "بازبینی"] }, { key: "task-b", title: "پیگیری رسیدن چراغ عقب", vehicle: "چانگان سی‌اس۳۵ نقره‌ای", due: "امروز ۱۵:۰۰", tags: ["قطعه"] }] },
            { title: "در حال انجام", count: 5, tone: "info", tasks: [{ key: "task-c", title: "نصب چراغ و کنترل برق", vehicle: "چانگان سی‌اس۳۵ نقره‌ای", due: "تا فردا", tags: ["فنی", "نصب"] }, { key: "task-d", title: "ارزیابی بدنه و ثبت تصاویر", vehicle: "فونیکس تیگو ۷ خاکستری", due: "امروز ۱۷:۰۰", tags: ["پذیرش"] }] },
            { title: "منتظر اقدام بعدی", count: 4, tone: "warning", tasks: [{ key: "task-e", title: "آماده‌سازی مدارک تحویل", vehicle: "کی‌ام‌سی تی۸ مشکی", due: "پس از بازبینی", tags: ["تحویل"] }, { key: "task-f", title: "تکمیل تصویر سند فروش", vehicle: "کی‌ام‌سی تی۸ مشکی", due: "امروز", tags: ["مدرک"] }] },
          ].map((column) => <div className={`task-column ${column.tone}`} key={column.title}><header><span><i />{column.title}</span><b>{new Intl.NumberFormat("fa-IR").format(column.count)}</b></header>{column.tasks.map((task) => <button type="button" className={selected === task.key ? "is-selected" : ""} key={task.key} onClick={() => setSelected(task.key)}><div className="task-card-top"><span className="task-priority"><Icon name={column.tone === "danger" ? "warning" : "clipboard"} /></span><Icon name="more" /></div><h3>{task.title}</h3><p><Icon name="car" size={15} />{task.vehicle}</p><div className="task-tags">{task.tags.map((tag) => <span key={tag}>{tag}</span>)}</div><footer><span><Icon name="clock" size={14} />{task.due}</span><span className="assignee-mark">گروه مجاز</span></footer></button>)}</div>)}
        </section>
        <aside className="task-detail-panel">
          <header><div><small>جزئیات دستورکار</small><h2>تأیید رنگ سپر جلو</h2></div><button type="button" className="icon-button"><Icon name="more" /></button></header>
          <StatusTag tone="danger">فوری · ۲ ساعت تأخیر</StatusTag>
          <button type="button" className="task-vehicle-link" onClick={() => onGo("dossier")}><span className="vehicle-monogram">ت</span><span><small>خودرو</small><b>تویوتا راو۴ سفید</b><em>چرخه دوم مالکیت</em></span><Icon name="chevron" /></button>
          <div className="task-detail-grid"><div><small>مسئول</small><b>گروه پذیرش و فنی</b></div><div><small>موعد</small><b>امروز · ۱۲:۰۰</b></div><div><small>اولویت</small><b>فوری</b></div><div><small>محل انجام</small><b>مرکز خدمات بدنه شرق</b></div></div>
          <div className="task-description"><h3>شرح کار</h3><p>کیفیت رنگ، اختلاف طیف با بدنه و تمیزی لبه‌ها بررسی شود. نتیجه با دو تصویر نزدیک و یک تصویر کلی ثبت شود.</p></div>
          <div className="daily-report"><h3>آخرین گزارش</h3><div><span className="report-avatar"><Icon name="image" /></span><span><b>آماده بازبینی نهایی</b><small>رنگ انجام شده و خودرو زیر نور طبیعی آماده است.</small><time>امروز · ۱۰:۳۵</time></span></div></div>
          <div className="task-detail-actions"><button type="button" className="secondary-action"><Icon name="image" /> افزودن گزارش</button><button type="button" className="primary-action"><Icon name="check" /> ثبت تکمیل کار</button></div>
        </aside>
      </div>
    </div>
  );
}

export function InventoryScreen({ onGo }: { onGo: GoTo }) {
  const [mode, setMode] = useState("stock");
  return (
    <div className="screen-stack">
      <SectionHeader eyebrow="قطعات و انبار" title="هر قطعه از دریافت تا نصب قابل پیگیری است" description="موجودی واقعی، قطعات نصب‌نشده و حرکت‌های مرتبط با خودرو در یک نمای عملیاتی." actions={<PrimaryButton icon="plus">ثبت دریافت قطعه</PrimaryButton>} />
      <section className="operations-quick-grid inventory-actions">
        <QuickActionCard icon="box" title="دریافت قطعه" description="ثبت رسید و محل نگهداری" onClick={() => setMode("receipt")} />
        <QuickActionCard icon="wrench" title="نصب روی خودرو" description="انتخاب خودرو، چرخه و قطعه" onClick={() => setMode("install")} />
        <QuickActionCard icon="refresh" title="برگشت قطعه" description="برگشت به انبار یا تأمین‌کننده" onClick={() => setMode("return")} />
        <QuickActionCard icon="arrow" title="انتقال بین محل‌ها" description="جابجایی با ثبت مبدأ و مقصد" onClick={() => setMode("transfer")} />
      </section>
      <section className="metric-strip four-up">
        <Metric icon="box" label="قلم موجود" value="۱۲۸" note="در سه محل نگهداری" tone="orange" />
        <Metric icon="wrench" label="آماده نصب" value="۹" note="برای پنج خودرو" tone="blue" />
        <Metric icon="warning" label="کمبود موجودی" value="۴" note="دو مورد اثرگذار" tone="red" />
        <Metric icon="refresh" label="برگشتی باز" value="۳" note="یک مورد موعد امروز" tone="amber" />
      </section>
      {mode !== "stock" ? <section className="inventory-mode-banner"><span><Icon name={mode === "install" ? "wrench" : mode === "return" ? "refresh" : mode === "transfer" ? "arrow" : "box"} /></span><span><small>جریان انتخاب‌شده</small><b>{mode === "install" ? "نصب قطعه روی خودرو" : mode === "return" ? "برگشت قطعه" : mode === "transfer" ? "انتقال بین محل‌های نگهداری" : "دریافت قطعه"}</b><em>برای ادامه، قطعه و زمینهٔ واقعی خودرو انتخاب می‌شود.</em></span><button type="button" className="secondary-action" onClick={() => setMode("stock")}>بستن جریان</button></section> : null}
      <div className="inventory-layout">
        <Panel title="موجودی و قطعات در جریان" subtitle="آخرین وضعیت ثبت‌شده" action={<div className="panel-tools"><label><Icon name="search" /><input placeholder="جست‌وجوی نام یا کد کالا…" /></label><button type="button" className="icon-button"><Icon name="filter" /></button></div>}>
          <div className="inventory-table desktop-only-table"><div className="inventory-head"><span>قطعه</span><span>موجودی</span><span>رزرو و نصب</span><span>محل</span><span>آخرین حرکت</span><span>وضعیت</span></div>{[
            ["چراغ عقب راست چانگان", "۳ عدد", "۱ رزرو", "انبار مرکزی", "دریافت · امروز ۰۹:۴۰", "آماده نصب"],
            ["فیلتر روغن تویوتا", "۱۲ عدد", "۲ نصب این هفته", "قفسه مصرفی", "نصب · دیروز", "عادی"],
            ["سپر جلو راو۴", "۱ عدد", "۱ نصب‌شده", "مرکز خدمات بدنه", "تحویل به پیمانکار", "خارج از انبار"],
            ["لنت جلو کی‌ام‌سی", "۲ دست", "بدون رزرو", "انبار مرکزی", "دریافت · ۲ روز پیش", "کمبود"],
            ["آینه جانبی تیگو ۷", "۴ عدد", "۱ رزرو", "انبار شماره دو", "برگشت · امروز", "بازبینی"],
          ].map((row) => <button type="button" key={row[0]} onClick={() => onGo("dossier")}><span className="part-cell"><i><Icon name="box" /></i><b>{row[0]}</b></span><span>{row[1]}</span><span>{row[2]}</span><span>{row[3]}</span><span>{row[4]}</span><span><StatusTag tone={row[5] === "کمبود" ? "danger" : row[5] === "آماده نصب" ? "good" : row[5] === "بازبینی" ? "warning" : "neutral"}>{row[5]}</StatusTag></span></button>)}</div>
          <div className="inventory-mobile-list">{[
            ["چراغ عقب راست چانگان", "۳ عدد", "انبار مرکزی", "آماده نصب"], ["فیلتر روغن تویوتا", "۱۲ عدد", "قفسه مصرفی", "عادی"], ["سپر جلو راو۴", "۱ عدد", "مرکز خدمات بدنه", "خارج از انبار"], ["لنت جلو کی‌ام‌سی", "۲ دست", "انبار مرکزی", "کمبود"],
          ].map((row) => <button type="button" key={row[0]}><div><span className="part-icon"><Icon name="box" /></span><span><b>{row[0]}</b><small>{row[2]}</small></span><StatusTag tone={row[3] === "کمبود" ? "danger" : row[3] === "آماده نصب" ? "good" : "neutral"}>{row[3]}</StatusTag></div><footer><span><small>موجودی</small><b>{row[1]}</b></span><span>مشاهده حرکت‌ها <Icon name="chevron" size={15} /></span></footer></button>)}</div>
        </Panel>
        <aside className="inventory-alerts"><header><span><Icon name="warning" /></span><div><h2>هشدارهای موجودی</h2><p>مواردی که حرکت خودرو را متوقف می‌کنند.</p></div></header><div><button type="button"><span><b>چراغ عقب چانگان</b><small>یک خودرو در انتظار نصب</small></span><StatusTag tone="danger">بحرانی</StatusTag></button><button type="button"><span><b>لنت جلو کی‌ام‌سی</b><small>موجودی کمتر از حد امن</small></span><StatusTag tone="warning">سفارش امروز</StatusTag></button><button type="button"><span><b>فیلتر هوای راو۴</b><small>دو عدد باقی مانده</small></span><StatusTag>پیگیری</StatusTag></button></div><button type="button" className="secondary-action full-width">ساخت درخواست تأمین</button></aside>
      </div>
    </div>
  );
}

export function BankScreen({ onGo, onConfirmReverse }: { onGo: GoTo; onConfirmReverse: () => void }) {
  const [tab, setTab] = useState("transactions");
  return (
    <div className="screen-stack">
      <SectionHeader eyebrow="مالی و بانک" title="حرکت پول، دلیل کسب‌وکار و تطبیق" description="هر پرداخت و دریافت با طرف‌ها و پرونده مرتبط می‌شود؛ انتقال داخلی اثر درآمد و هزینه ندارد." actions={<><button type="button" className="secondary-action"><Icon name="document" /> دریافت صورتحساب</button><PrimaryButton icon="plus">پرداخت یا دریافت جدید</PrimaryButton></>} />
      <section className="bank-account-strip compact-accounts"><button className="bank-account-card navy is-selected" type="button"><span className="bank-symbol"><Icon name="bank" /></span><span><small>دریافت‌های رسمی</small><b>بانک ملی ایران</b></span><strong>۱۲٫۸۴ میلیارد ریال</strong><em>به‌روز تا امروز</em><Icon name="check" /></button><button className="bank-account-card blue" type="button"><span className="bank-symbol"><Icon name="bank" /></span><span><small>هزینه‌های جاری</small><b>بلوبانک</b></span><strong>۲٫۷۴ میلیارد ریال</strong><em>به‌روز تا ۲ ساعت پیش</em><Icon name="chevron" /></button></section>
      <nav className="content-tabs"><button type="button" className={tab === "transactions" ? "is-active" : ""} onClick={() => setTab("transactions")}>پرداخت و دریافت</button><button type="button" className={tab === "transfer" ? "is-active" : ""} onClick={() => setTab("transfer")}>انتقال داخلی</button><button type="button" className={tab === "reconciliation" ? "is-active" : ""} onClick={() => setTab("reconciliation")}>تطبیق و مغایرت</button><button type="button" className={tab === "documents" ? "is-active" : ""} onClick={() => setTab("documents")}>اسناد ناقص</button></nav>
      {tab === "transfer" ? <InternalTransfer /> : tab === "reconciliation" ? <ReconciliationWorkbench onGo={onGo} /> : tab === "documents" ? <DocumentQueue /> : <TransactionWorkbench onGo={onGo} onConfirmReverse={onConfirmReverse} />}
    </div>
  );
}

function TransactionWorkbench({ onGo, onConfirmReverse }: { onGo: GoTo; onConfirmReverse: () => void }) {
  return <div className="bank-layout"><Panel title="گردش حساب" subtitle="تراکنش‌های اخیر با وضعیت تطبیق" action={<div className="panel-tools"><label><Icon name="search" /><input placeholder="جست‌وجوی مبلغ یا طرف‌حساب…" /></label><button type="button" className="icon-button"><Icon name="filter" /></button></div>}><div className="transaction-list">{[
    { direction: "in", title: "دریافت بابت فروش خودرو", party: "خریدار · پرداخت از حساب شخص ثالث", amount: "+ ۲٬۴۰۰٬۰۰۰٬۰۰۰ ریال", date: "امروز · ۱۰:۲۸", state: "نیازمند تکمیل طرف‌ها", tone: "warning" as const },
    { direction: "out", title: "پرداخت هزینه قطعات", party: "تأمین‌گستر البرز · سه قلم قطعه", amount: "− ۴۸۰٬۰۰۰٬۰۰۰ ریال", date: "امروز · ۰۹:۴۲", state: "تطبیق کامل", tone: "good" as const },
    { direction: "transfer", title: "انتقال به حساب عملیاتی", party: "طرف دوم انتقال داخلی یافت شده", amount: "− ۳۰۰٬۰۰۰٬۰۰۰ ریال", date: "دیروز · ۱۶:۱۰", state: "اثر خالص صفر", tone: "info" as const },
    { direction: "out", title: "پرداخت مرکز خدمات بدنه", party: "مرتبط با تویوتا راو۴ سفید", amount: "− ۱۸۵٬۰۰۰٬۰۰۰ ریال", date: "دیروز · ۱۳:۰۵", state: "سند ناقص", tone: "danger" as const },
  ].map((item, index) => <article key={item.title}><span className={`transaction-direction ${item.direction}`}><Icon name={item.direction === "in" ? "arrow" : item.direction === "transfer" ? "refresh" : "arrow"} /></span><span><b>{item.title}</b><small>{item.party}</small></span><strong className={item.direction === "in" ? "positive" : ""}>{item.amount}</strong><time>{item.date}</time><StatusTag tone={item.tone}>{item.state}</StatusTag><button type="button" className="icon-button transaction-menu" onClick={index === 3 ? onConfirmReverse : () => onGo("dossier")} aria-label={index === 3 ? "اصلاح یا برگشت" : "مشاهده جزئیات"}><Icon name={index === 3 ? "more" : "chevron"} /></button></article>)}</div></Panel><aside className="bank-side-panel"><header><span><Icon name="wallet" /></span><div><small>جمع‌بندی حساب</small><h2>بانک ملی ایران</h2></div></header><div className="balance-block"><small>مانده قابل مشاهده</small><b>۱۲٫۸۴ میلیارد ریال</b><em>به‌روز تا امروز · ۱۱:۲۰</em></div><div className="bank-breakdown"><span><small>دریافت امروز</small><b className="positive">۱٫۹ میلیارد</b></span><span><small>پرداخت امروز</small><b>۸۴۰ میلیون</b></span><span><small>بدون تطبیق</small><b>۲ تراکنش</b></span></div><button type="button" className="secondary-action full-width">مشاهده پوشش صورتحساب</button></aside></div>;
}

function InternalTransfer() {
  return <section className="transfer-workbench"><div className="transfer-info"><span><Icon name="refresh" size={27} /></span><div><h2>انتقال داخلی، درآمد یا هزینه نیست</h2><p>خروج و ورود متناظر به‌صورت یک جفت دیده می‌شوند تا گردش بانک دقیق بماند و اثر سود و زیان دوباره شمرده نشود.</p></div><StatusTag tone="info">اثر خالص صفر</StatusTag></div><div className="transfer-form"><header><span className="eyebrow">ثبت انتقال جدید</span><h2>انتقال بین دو حساب</h2></header><div className="transfer-accounts"><label><span>از حساب</span><button type="button"><span className="bank-symbol navy"><Icon name="bank" /></span><span><b>بانک ملی ایران</b><small>دریافت‌های رسمی</small></span><Icon name="chevron" /></button></label><span className="transfer-arrow"><Icon name="arrow" /></span><label><span>به حساب</span><button type="button"><span className="bank-symbol blue"><Icon name="bank" /></span><span><b>بلوبانک</b><small>هزینه‌های جاری</small></span><Icon name="chevron" /></button></label></div><div className="form-grid"><label><span>مبلغ</span><div className="input-shell"><input placeholder="۰" /><em>ریال</em></div></label><label><span>تاریخ انتقال</span><div className="input-shell"><Icon name="calendar" /><input value="امروز" readOnly /></div></label><label className="wide-field"><span>توضیح</span><div className="input-shell"><input placeholder="دلیل یا توضیح کوتاه انتقال" /></div></label></div><footer><button type="button" className="secondary-action">ذخیره پیش‌نویس</button><button type="button" className="primary-action"><Icon name="check" /> بررسی و ثبت انتقال</button></footer></div></section>;
}

function ReconciliationWorkbench({ onGo }: { onGo: GoTo }) {
  return <section className="queue-view"><header><span><b>۶ مورد نیازمند تطبیق</b><small>تراکنش بانکی به‌تنهایی دلیل کسب‌وکار را تعیین نمی‌کند.</small></span><button type="button" className="secondary-action"><Icon name="filter" /> فیلتر صف</button></header>{["دریافت فروش خودرو با پرداخت‌کننده ثالث", "انتقال داخلی بدون طرف دوم", "پرداخت قطعات برای دو خودرو", "واریز با شرح نامشخص"].map((title, index) => <button type="button" key={title} onClick={() => onGo(index === 0 ? "dossier" : "bank")}><span className="queue-index">{new Intl.NumberFormat("fa-IR").format(index + 1)}</span><span><b>{title}</b><small>{index === 0 ? "۲٫۴ میلیارد ریال · امروز" : index === 1 ? "۳۰۰ میلیون ریال · دیروز" : "نیازمند تخصیص و مدرک"}</small></span><StatusTag tone={index < 2 ? "warning" : "neutral"}>{index === 1 ? "یافتن طرف دوم" : "بررسی"}</StatusTag><Icon name="chevron" /></button>)}</section>;
}

function DocumentQueue() {
  return <section className="queue-view"><header><span><b>۴ سند ناقص</b><small>مدرک ناقص مانع پاک‌شدن یا حدس‌زدن واقعیت نمی‌شود؛ در صف تکمیل می‌ماند.</small></span></header>{["تصویر فاکتور مرکز خدمات بدنه", "رسید پرداخت تأمین‌کننده قطعه", "تأیید طرف پرداخت‌کننده", "سند فروش خودرو"].map((title, index) => <button type="button" key={title}><span className="queue-index"><Icon name="document" /></span><span><b>{title}</b><small>{index === 0 ? "مرتبط با تویوتا راو۴ سفید" : "مالک پیگیری و موعد مشخص شده"}</small></span><StatusTag tone={index === 0 ? "danger" : "warning"}>{index === 0 ? "موعد امروز" : "باز"}</StatusTag><Icon name="chevron" /></button>)}</section>;
}

export function NotificationsScreen({ role, onGo }: { role: WorkspaceRole; onGo: GoTo }) {
  const [query, setQuery] = useState("");
  const results = [{ title: "تویوتا راو۴ سفید", type: "خودرو", meta: "تعمیرات نهایی · چرخه دوم مالکیت", icon: "car" as const, view: "dossier" as const }, { title: "تأیید رنگ سپر جلو", type: "وظیفه", meta: "فوری · موعد امروز", icon: "clipboard" as const, view: "tasks" as const }, { title: "مرکز خدمات بدنه شرق", type: "طرف‌حساب", meta: "دو کار در جریان", icon: "users" as const, view: "tasks" as const }, { title: "تصویر فاکتور خدمات بدنه", type: "سند", meta: "نیازمند تکمیل", icon: "document" as const, view: role === "operations" ? "tasks" as const : "bank" as const }];
  return <div className="screen-stack"><SectionHeader eyebrow="اعلان و جست‌وجو" title="چیزی که می‌خواهید، با دسترسی مجاز" description="خودرو، وظیفه، طرف‌حساب و سند را پیدا کنید؛ نتیجه‌های حساس خارج از نقش نمایش داده نمی‌شوند." /><section className="global-search-panel"><div className="global-search-input"><Icon name="search" size={25} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="نام خودرو، پلاک، وظیفه، شخص یا سند…" autoFocus /><kbd>ESC</kbd></div>{query ? <div className="search-results"><header><span>نتیجه‌های مرتبط</span><small>۴ مورد در محدوده دسترسی شما</small></header>{results.map((result) => <button type="button" key={result.title} onClick={() => onGo(result.view)}><span className="result-icon"><Icon name={result.icon} /></span><span><b>{result.title}</b><small>{result.meta}</small></span><StatusTag>{result.type}</StatusTag><Icon name="chevron" /></button>)}</div> : <div className="search-empty"><span><Icon name="search" size={30} /></span><h2>جست‌وجو را شروع کنید</h2><p>برای رسیدن سریع به خودرو، وظیفه، طرف‌حساب یا سند، بخشی از نام یا پلاک را بنویسید.</p><div><button type="button" onClick={() => setQuery("تویوتا")}>تویوتا</button><button type="button" onClick={() => setQuery("وظیفه امروز")}>وظیفه امروز</button><button type="button" onClick={() => setQuery("سند ناقص")}>سند ناقص</button></div></div>}</section><div className="notifications-layout"><Panel title="اعلان‌های قابل اقدام" subtitle="هر اعلان مستقیماً به کار مرتبط می‌رسد" action={<button type="button" className="text-action">علامت‌گذاری همه به‌عنوان دیده‌شده</button>}><div className="notification-list">{[
    { title: "زمان بازبینی رنگ سپر رسیده است", meta: "تویوتا راو۴ سفید · ۱۸ دقیقه پیش", icon: "warning" as const, tone: "danger" as const, view: "tasks" as const }, { title: "چراغ عقب چانگان به انبار رسید", meta: "آماده تخصیص و نصب · ۴۵ دقیقه پیش", icon: "box" as const, tone: "good" as const, view: "inventory" as const }, { title: "یک مدرک مالی برای تسویه ناقص است", meta: role === "operations" ? "برای تکمیل به واحد مجاز ارجاع شد" : "پرونده فروش خودرو · ۱ ساعت پیش", icon: "document" as const, tone: "warning" as const, view: role === "operations" ? "tasks" as const : "bank" as const }, { title: "گزارش روزانه کار بیرون مجموعه ثبت شد", meta: "دو تصویر جدید · امروز ۰۹:۵۰", icon: "image" as const, tone: "info" as const, view: "dossier" as const }].map((item) => <button type="button" key={item.title} onClick={() => onGo(item.view)}><span className={`notification-icon ${item.tone}`}><Icon name={item.icon} /></span><span><b>{item.title}</b><small>{item.meta}</small></span><Icon name="chevron" /></button>)}</div></Panel><aside className="notification-filters"><h2>فیلتر اعلان‌ها</h2>{["همه اعلان‌ها", "وظایف و موعدها", "خودروها", "قطعات و انبار", ...(role !== "operations" ? ["مالی و اسناد"] : [])].map((item, index) => <button type="button" className={index === 0 ? "is-active" : ""} key={item}>{item}<span>{new Intl.NumberFormat("fa-IR").format(index === 0 ? 12 : 2 + index)}</span></button>)}</aside></div></div>;
}
