"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

import { Icon } from "./ui-next-icons";
import {
  dashboardView,
  navigationByRole,
  reviewViews,
  type ViewKey,
  type WorkspaceRole,
  vehicles,
  workspaceLabels,
} from "./ui-next-data";
import {
  BankScreen,
  FinanceDashboard,
  InventoryScreen,
  LoginScreen,
  ManagementDashboard,
  NotificationsScreen,
  OperationsDashboard,
  ReviewScreen,
  TasksScreen,
  VehicleDossierScreen,
  VehicleListScreen,
} from "./ui-next-screens";

type ConfirmationKind = "close-cycle" | "reverse-payment" | null;

function readLocation(): { view: ViewKey; role: WorkspaceRole } {
  if (typeof window === "undefined") return { view: "review", role: "management" };
  const params = new URLSearchParams(window.location.search);
  const requestedView = params.get("view") as ViewKey | null;
  const requestedRole = params.get("role") as WorkspaceRole | null;
  const validViews = new Set<ViewKey>(reviewViews.map((item) => item.view).concat("review"));
  const validRoles = new Set<WorkspaceRole>(["management", "operations", "finance"]);
  return {
    view: requestedView && validViews.has(requestedView) ? requestedView : "review",
    role: requestedRole && validRoles.has(requestedRole) ? requestedRole : "management",
  };
}

export function UiNextPrototype() {
  const [location, setLocation] = useState<{ view: ViewKey; role: WorkspaceRole }>({
    view: "review",
    role: "management",
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [confirmation, setConfirmation] = useState<ConfirmationKind>(null);
  const [selectedVehicle, setSelectedVehicle] = useState(vehicles[0]);

  useEffect(() => {
    const syncLocation = () => setLocation(readLocation());
    syncLocation();
    window.addEventListener("popstate", syncLocation);
    return () => window.removeEventListener("popstate", syncLocation);
  }, []);

  const go = (view: ViewKey, role = location.role) => {
    const params = new URLSearchParams({ view, role });
    window.history.pushState({}, "", `${window.location.pathname}?${params.toString()}`);
    setLocation({ view, role });
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const changeRole = (role: WorkspaceRole) => go(dashboardView[role], role);

  if (location.view === "login") {
    return <LoginScreen onEnter={(role) => changeRole(role)} onReview={() => go("review", "management")} />;
  }

  if (location.view === "review") {
    return <ReviewScreen onOpen={go} />;
  }

  return (
    <div className={`app-shell ${sidebarCollapsed ? "sidebar-is-collapsed" : ""}`}>
      <aside className="desktop-sidebar" aria-label="ناوبری اصلی">
        <div className="brand-lockup">
          <Image src="/parsacar-logo.jpg" alt="نشان پارساکار" width={44} height={44} unoptimized />
          <div className="brand-words">
            <strong>پارساکار</strong>
            <span>{workspaceLabels[location.role]}</span>
          </div>
        </div>

        <nav className="sidebar-navigation">
          {navigationByRole[location.role].map((item) => (
            <button
              type="button"
              key={item.view}
              className={location.view === item.view ? "is-active" : ""}
              onClick={() => go(item.view)}
              aria-current={location.view === item.view ? "page" : undefined}
              title={sidebarCollapsed ? item.label : undefined}
            >
              <Icon name={item.icon} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-foot">
          <button type="button" onClick={() => go("review", location.role)}>
            <Icon name="eye" />
            <span>مرور همهٔ نماها</span>
          </button>
          <button type="button" onClick={() => go("login", location.role)}>
            <Icon name="logout" />
            <span>خروج امن</span>
          </button>
          <button
            type="button"
            className="sidebar-collapse"
            onClick={() => setSidebarCollapsed((value) => !value)}
            aria-label={sidebarCollapsed ? "باز کردن منو" : "جمع کردن منو"}
          >
            <Icon name="arrow" />
            <span>جمع کردن منو</span>
          </button>
        </div>
      </aside>

      <div className="shell-content">
        <header className="app-topbar">
          <div className="mobile-brand">
            <Image src="/parsacar-logo.jpg" alt="" width={32} height={32} unoptimized />
            <strong>پارساکار</strong>
          </div>
          <button type="button" className="global-search" onClick={() => go("notifications")}>
            <Icon name="search" />
            <span>جست‌وجوی خودرو، وظیفه، شخص یا سند…</span>
            <kbd>⌘ K</kbd>
          </button>
          <div className="topbar-actions">
            <button type="button" className="icon-button notification-button" onClick={() => go("notifications")} aria-label="اعلان‌ها">
              <Icon name="bell" />
              <span className="notification-dot">۴</span>
            </button>
            <button type="button" className="workspace-switch" onClick={() => setMobileMenuOpen(true)}>
              <span className="avatar-mark">پ</span>
              <span><b>فضای {workspaceLabels[location.role]}</b><small>دسترسی کنترل‌شده</small></span>
              <Icon name="chevron" size={16} />
            </button>
          </div>
        </header>

        <VehicleContextBar
          selectedVehicle={selectedVehicle}
          onChange={(key) => {
            const nextVehicle = vehicles.find((item) => item.key === key);
            if (nextVehicle) setSelectedVehicle(nextVehicle);
          }}
          onOpen={() => go("dossier")}
        />

        <main className="workspace-main">
          <ScreenRouter
            view={location.view}
            role={location.role}
            onGo={go}
            onConfirm={setConfirmation}
          />
        </main>
      </div>

      <MobileNavigation
        activeView={location.view}
        role={location.role}
        onGo={go}
        onMore={() => setMobileMenuOpen(true)}
      />

      {mobileMenuOpen ? (
        <RoleDrawer
          role={location.role}
          onClose={() => setMobileMenuOpen(false)}
          onChangeRole={changeRole}
          onGo={go}
        />
      ) : null}

      {confirmation ? (
        <ConfirmationDialog kind={confirmation} onClose={() => setConfirmation(null)} />
      ) : null}
    </div>
  );
}

function ScreenRouter({
  view,
  role,
  onGo,
  onConfirm,
}: {
  view: ViewKey;
  role: WorkspaceRole;
  onGo: (view: ViewKey, role?: WorkspaceRole) => void;
  onConfirm: (kind: ConfirmationKind) => void;
}) {
  switch (view) {
    case "management":
      return <ManagementDashboard onGo={onGo} />;
    case "operations":
      return <OperationsDashboard onGo={onGo} />;
    case "finance":
      return <FinanceDashboard onGo={onGo} />;
    case "vehicles":
      return <VehicleListScreen role={role} onGo={onGo} />;
    case "dossier":
      return <VehicleDossierScreen role={role} onGo={onGo} onConfirmClose={() => onConfirm("close-cycle")} />;
    case "tasks":
      return <TasksScreen onGo={onGo} />;
    case "inventory":
      return <InventoryScreen onGo={onGo} />;
    case "bank":
      return <BankScreen onGo={onGo} onConfirmReverse={() => onConfirm("reverse-payment")} />;
    case "notifications":
      return <NotificationsScreen role={role} onGo={onGo} />;
    default:
      return <ManagementDashboard onGo={onGo} />;
  }
}

function VehicleContextBar({
  selectedVehicle,
  onChange,
  onOpen,
}: {
  selectedVehicle: (typeof vehicles)[number];
  onChange: (key: string) => void;
  onOpen: () => void;
}) {
  return (
    <section className="vehicle-context" aria-label="خودرو و چرخه انتخاب‌شده">
      <div className="context-heading">
        <span className="context-icon"><Icon name="car" /></span>
        <span><small>خودروی انتخاب‌شده</small><b>{selectedVehicle.name}</b></span>
      </div>
      <label>
        <span>انتخاب خودرو</span>
        <select value={selectedVehicle.key} onChange={(event) => onChange(event.target.value)}>
          {vehicles.map((vehicle) => <option value={vehicle.key} key={vehicle.key}>{vehicle.name} — {vehicle.plate}</option>)}
        </select>
      </label>
      <div className="cycle-context">
        <small>چرخه فعال</small>
        <b>{selectedVehicle.cycle}</b>
        <span className="status-dot success" />
      </div>
      <button type="button" className="context-open" onClick={onOpen}>
        باز کردن پرونده
        <Icon name="chevron" size={16} />
      </button>
    </section>
  );
}

function MobileNavigation({
  activeView,
  role,
  onGo,
  onMore,
}: {
  activeView: ViewKey;
  role: WorkspaceRole;
  onGo: (view: ViewKey) => void;
  onMore: () => void;
}) {
  const items = navigationByRole[role].slice(0, 4);
  return (
    <nav className="mobile-navigation" aria-label="ناوبری موبایل">
      {items.map((item) => (
        <button type="button" key={item.view} className={activeView === item.view ? "is-active" : ""} onClick={() => onGo(item.view)}>
          <Icon name={item.icon} />
          <span>{item.shortLabel}</span>
        </button>
      ))}
      <button type="button" onClick={onMore}>
        <Icon name="more" />
        <span>بیشتر</span>
      </button>
    </nav>
  );
}

function RoleDrawer({
  role,
  onClose,
  onChangeRole,
  onGo,
}: {
  role: WorkspaceRole;
  onClose: () => void;
  onChangeRole: (role: WorkspaceRole) => void;
  onGo: (view: ViewKey) => void;
}) {
  return (
    <div className="overlay-layer" role="presentation" onMouseDown={onClose}>
      <aside className="role-drawer" role="dialog" aria-modal="true" aria-label="انتخاب فضای نمایشی" onMouseDown={(event) => event.stopPropagation()}>
        <div className="drawer-handle" />
        <div className="drawer-heading"><div><small>مرور طرح بر اساس نقش</small><h2>فضای کاری</h2></div><button type="button" className="icon-button" onClick={onClose}><Icon name="close" /></button></div>
        <p>در محصول نهایی، هر کاربر فقط فضای مجاز خود را می‌بیند. این انتخاب‌گر صرفاً برای مرور طرح است.</p>
        <div className="role-options">
          {(Object.keys(workspaceLabels) as WorkspaceRole[]).map((item) => (
            <button type="button" key={item} className={role === item ? "is-active" : ""} onClick={() => onChangeRole(item)}>
              <span className="role-icon"><Icon name={item === "management" ? "chart" : item === "operations" ? "wrench" : "wallet"} /></span>
              <span><b>{workspaceLabels[item]}</b><small>{item === "management" ? "دید کامل مدیریتی" : item === "operations" ? "بدون مبالغ مالی" : "بانک و تطبیق مالی"}</small></span>
              {role === item ? <Icon name="check" /> : <Icon name="chevron" />}
            </button>
          ))}
        </div>
        <button type="button" className="secondary-action full-width" onClick={() => onGo("review")}><Icon name="eye" /> مرور همهٔ نماها</button>
      </aside>
    </div>
  );
}

function ConfirmationDialog({ kind, onClose }: { kind: Exclude<ConfirmationKind, null>; onClose: () => void }) {
  const closeCycle = kind === "close-cycle";
  return (
    <div className="overlay-layer centered" role="presentation" onMouseDown={onClose}>
      <section className="confirmation-dialog" role="alertdialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
        <span className="dialog-icon"><Icon name="warning" size={26} /></span>
        <h2>{closeCycle ? "بستن مالی این چرخه؟" : "ثبت برگشت این پرداخت؟"}</h2>
        <p>{closeCycle ? "پس از بستن، تغییر مستقیم مجاز نیست و هر اصلاح باید به‌عنوان تعدیل جدید ثبت شود." : "تراکنش اصلی حذف نمی‌شود؛ یک اثر معکوس با پیوند روشن و تاریخچه کامل ساخته خواهد شد."}</p>
        <label className="confirmation-check"><input type="checkbox" /> <span>پیامد این اقدام را بررسی کردم و می‌خواهم ادامه بدهم.</span></label>
        <div className="dialog-actions">
          <button type="button" className="secondary-action" onClick={onClose}>انصراف و بازگشت</button>
          <button type="button" className="danger-action" onClick={onClose}>{closeCycle ? "تأیید بستن چرخه" : "تأیید ثبت برگشت"}</button>
        </div>
      </section>
    </div>
  );
}
