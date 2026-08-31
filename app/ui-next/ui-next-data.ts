export type WorkspaceRole = "management" | "operations" | "finance";

export type ViewKey =
  | "review"
  | "login"
  | "management"
  | "operations"
  | "finance"
  | "vehicles"
  | "dossier"
  | "tasks"
  | "inventory"
  | "bank"
  | "notifications";

export type IconName =
  | "home"
  | "car"
  | "clipboard"
  | "box"
  | "bank"
  | "bell"
  | "search"
  | "chevron"
  | "menu"
  | "close"
  | "plus"
  | "arrow"
  | "clock"
  | "warning"
  | "check"
  | "document"
  | "image"
  | "users"
  | "wrench"
  | "wallet"
  | "filter"
  | "calendar"
  | "more"
  | "logout"
  | "eye"
  | "lock"
  | "refresh"
  | "chart";

export interface NavigationItem {
  view: ViewKey;
  label: string;
  shortLabel: string;
  icon: IconName;
}

export const workspaceLabels: Record<WorkspaceRole, string> = {
  management: "مدیریت",
  operations: "فروش و عملیات",
  finance: "مالی",
};

export const dashboardView: Record<WorkspaceRole, ViewKey> = {
  management: "management",
  operations: "operations",
  finance: "finance",
};

export const navigationByRole: Record<WorkspaceRole, NavigationItem[]> = {
  management: [
    { view: "management", label: "نمای مدیریتی", shortLabel: "خانه", icon: "home" },
    { view: "vehicles", label: "خودروها", shortLabel: "خودرو", icon: "car" },
    { view: "tasks", label: "وظایف و دستورکار", shortLabel: "وظایف", icon: "clipboard" },
    { view: "inventory", label: "قطعات و انبار", shortLabel: "انبار", icon: "box" },
    { view: "bank", label: "مالی و بانک", shortLabel: "مالی", icon: "bank" },
  ],
  operations: [
    { view: "operations", label: "میز کار عملیات", shortLabel: "خانه", icon: "home" },
    { view: "vehicles", label: "خودروها", shortLabel: "خودرو", icon: "car" },
    { view: "tasks", label: "وظایف و دستورکار", shortLabel: "وظایف", icon: "clipboard" },
    { view: "inventory", label: "قطعات و انبار", shortLabel: "انبار", icon: "box" },
  ],
  finance: [
    { view: "finance", label: "میز کار مالی", shortLabel: "خانه", icon: "home" },
    { view: "bank", label: "مالی و بانک", shortLabel: "بانک", icon: "bank" },
    { view: "vehicles", label: "هزینه‌های خودرو", shortLabel: "خودرو", icon: "car" },
    { view: "notifications", label: "مغایرت‌ها", shortLabel: "بررسی", icon: "warning" },
  ],
};

export const vehicles = [
  {
    key: "vehicle-a",
    name: "تویوتا راو۴ سفید",
    model: "راو۴ دو دیفرانسیل ۲۰۲۱",
    plate: "ایران ۱۱ · ۳۲۱ ب ۵۵",
    vin: "JTMFBREV4MJ012345",
    cycle: "چرخه دوم مالکیت",
    status: "تعمیرات نهایی",
    owner: "گروه پذیرش و فنی",
    due: "تحویل تا ۲ روز دیگر",
    progress: 72,
    attention: "تأیید رنگ سپر",
  },
  {
    key: "vehicle-b",
    name: "کی‌ام‌سی تی۸ مشکی",
    model: "تی۸ اتوماتیک ۱۴۰۲",
    plate: "ایران ۶۶ · ۷۴۵ و ۳۳",
    vin: "NADDBA3E5P0126482",
    cycle: "چرخه نخست مالکیت",
    status: "آماده فروش",
    owner: "گروه فروش و تحویل",
    due: "بازبینی نهایی امروز",
    progress: 94,
    attention: "تکمیل تصویر سند",
  },
  {
    key: "vehicle-c",
    name: "فونیکس تیگو ۷ خاکستری",
    model: "تیگو ۷ پرو ۱۴۰۱",
    plate: "ایران ۲۲ · ۱۹۲ د ۴۴",
    vin: "LVVDB21B8ND038451",
    cycle: "چرخه نخست مالکیت",
    status: "بررسی اولیه",
    owner: "گروه ارزیابی خودرو",
    due: "برآورد تا فردا",
    progress: 28,
    attention: "برآورد قطعات جلو",
  },
  {
    key: "vehicle-d",
    name: "چانگان سی‌اس۳۵ نقره‌ای",
    model: "سی‌اس۳۵ پلاس ۱۴۰۲",
    plate: "ایران ۴۴ · ۵۶۸ س ۷۷",
    vin: "LS5A3DKE7PA104772",
    cycle: "چرخه نخست مالکیت",
    status: "در انتظار قطعه",
    owner: "گروه تأمین قطعه",
    due: "پیگیری امروز ساعت ۱۵",
    progress: 48,
    attention: "رسیدن چراغ عقب",
  },
  {
    key: "vehicle-e",
    name: "دایون وای۵ آبی",
    model: "وای۵ توربو ۱۴۰۰",
    plate: "ایران ۷۷ · ۸۸۲ م ۲۲",
    vin: "LZEAD2E44MA084913",
    cycle: "چرخه سوم مالکیت",
    status: "تحویل‌شده",
    owner: "گروه فروش و تحویل",
    due: "تسویه پرونده",
    progress: 100,
    attention: "دو سند مالی ناقص",
  },
];

export const reviewViews: Array<{
  view: ViewKey;
  role: WorkspaceRole;
  title: string;
  eyebrow: string;
  description: string;
  icon: IconName;
}> = [
  { view: "login", role: "management", title: "ورود امن", eyebrow: "شروع مسیر", description: "ورود، خطا و بازیابی وضعیت", icon: "lock" },
  { view: "management", role: "management", title: "میز کار مدیریت", eyebrow: "دید تصمیم‌محور", description: "خودرو، هشدار، عملکرد و گردش مجاز", icon: "chart" },
  { view: "operations", role: "operations", title: "میز کار عملیات", eyebrow: "اجرای روزانه", description: "ورود خودرو، ارجاع، قطعه و کار امروز", icon: "wrench" },
  { view: "finance", role: "finance", title: "میز کار مالی", eyebrow: "کنترل و تطبیق", description: "بانک، جریان وجه و مغایرت‌ها", icon: "wallet" },
  { view: "vehicles", role: "management", title: "فهرست خودروها", eyebrow: "جست‌وجو و فیلتر", description: "فهرست فشرده در دسکتاپ و کارت در موبایل", icon: "car" },
  { view: "dossier", role: "management", title: "پرونده خودرو", eyebrow: "یک نمای یکپارچه", description: "چرخه، خط زمانی، وظیفه، سند و وضعیت مالی", icon: "document" },
  { view: "tasks", role: "operations", title: "وظایف و دستورکار", eyebrow: "مالکیت روشن", description: "ارجاع، موعد، گزارش روزانه و تاریخچه", icon: "clipboard" },
  { view: "inventory", role: "operations", title: "قطعات و انبار", eyebrow: "حرکت قابل‌ردیابی", description: "دریافت، نصب، برگشت و هشدار کمبود", icon: "box" },
  { view: "bank", role: "finance", title: "مالی و بانک", eyebrow: "بدون دوباره‌شماری", description: "پرداخت، دریافت، انتقال و اصلاح", icon: "bank" },
  { view: "notifications", role: "management", title: "اعلان و جست‌وجو", eyebrow: "اقدام از همان‌جا", description: "نتیجه‌های مجاز و اعلان‌های قابل اقدام", icon: "search" },
];

export const rial = (value: number) => `${new Intl.NumberFormat("fa-IR").format(value)} ریال`;
