import { VisitorError } from "./src/visitor";
import { lazy, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Link,
  NavLink,
  useLocation,
  useNavigate,
  Navigate,
} from "react-router-dom";
import { QueryClientProvider, useMutation } from "@tanstack/react-query";
import {
  PanelsTopLeft,
  Users,
  Folder,
  SquareCheck,
  Receipt,
  History,
  ChartNoAxesCombined,
  Settings,
  PanelLeft,
  ChevronRight,
  Search,
  Bell,
  Sun,
  Moon,
  LogOut,
  ArrowRight,
  Plus,
  ChevronsUpDown,
  Layers2,
} from "lucide-react";
import {
  cache,
  switchSession,
  api,
  useData,
  State,
  Modal,
  Desk,
  Avatar,
  cap,
  states,
  type Session,
  type Entity,
  date,
  useDelay,
} from "./src/core";
import Editor from "./src/Editor";
import "@fontsource-variable/inter";
import "./app.css";
const Dashboard = lazy(() => import("./src/Dashboard")),
  Records = lazy(() => import("./src/Records")),
  Details = lazy(() => import("./src/Details")),
  Preferences = lazy(() => import("./src/Preferences"));
const nav = {
  overview: PanelsTopLeft,
  clients: Users,
  projects: Folder,
  tasks: SquareCheck,
  invoices: Receipt,
  analytics: ChartNoAxesCombined,
  activity: History,
  settings: Settings,
};
const brand = (
  <div className="brand">
    <i>
      <Layers2 />
    </i>
    <span>Ledgerdesk</span>
  </div>
);
type Widget = {
  render: (target: HTMLElement, options: Record<string, unknown>) => string;
  remove: (id: string) => void;
};
function SecurityCheck({ site, action }: { site: string; action: string }) {
  const [failed, fail] = useState(false);
  useEffect(() => {
    const target = document.getElementById("challenge")!;
    const script = document.createElement("script");
    let id: string | undefined,
      disposed = false;
    const widget = () => (window as Window & { turnstile?: Widget }).turnstile;
    function render() {
      if (!disposed)
        id = widget()?.render(target, {
          sitekey: site,
          action,
          size: "flexible",
          "error-callback": () => fail(true),
        });
    }
    if (widget()) render();
    else {
      script.src =
        "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.onload = render;
      script.onerror = () => fail(true);
      document.head.append(script);
    }
    return () => {
      disposed = true;
      if (id) widget()?.remove(id);
      script.remove();
    };
  }, [site, action]);
  return (
    <div id="challenge">
      {failed && (
        <p role="alert">Security check unavailable. Reload to try again.</p>
      )}
    </div>
  );
}
const mailLink = new URLSearchParams(location.hash.slice(1));
if (mailLink.has("token")) history.replaceState(null, "", location.pathname);
function EmailAction({ recover = false }: { recover?: boolean }) {
  const purpose = mailLink.get("purpose");
  const send = useMutation({
    mutationFn: (data: Record<string, FormDataEntryValue>) =>
      api(recover ? "recover" : "redeem", {
        ...Object.fromEntries(mailLink),
        ...data,
      }),
  });
  return (
    <div className="login">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send.mutate(Object.fromEntries(new FormData(e.currentTarget)));
        }}
      >
        {brand}
        <h1>
          {recover
            ? "Forgot password?"
            : purpose === "invite"
              ? "Accept invitation"
              : purpose === "verify"
                ? "Verify email"
                : "Reset password"}
        </h1>
        {send.isSuccess ? (
          <p>
            {recover
              ? "If the address is verified, check your inbox for a reset link."
              : "Confirmed. You can return to Ledgerdesk."}
          </p>
        ) : (
          <>
            {recover ? (
              <label>
                Verified email
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                />
              </label>
            ) : (
              <>
                <small>
                  {mailLink.get("email")} · Only continue if you requested this
                  message.
                </small>
                {purpose === "verify" ? (
                  <label>
                    Current password
                    <input
                      type="password"
                      name="password"
                      autoComplete="current-password"
                      required
                    />
                  </label>
                ) : (
                  <>
                    <label>
                      New password
                      <input
                        name="password"
                        type="password"
                        minLength={12}
                        maxLength={128}
                        required
                        autoComplete="new-password"
                      />
                    </label>
                    <label>
                      Confirm password
                      <input
                        name="confirm"
                        type="password"
                        minLength={12}
                        maxLength={128}
                        required
                        autoComplete="new-password"
                      />
                    </label>
                  </>
                )}
              </>
            )}
            {send.error && <p role="alert">{send.error.message}</p>}
            <button className="primary" disabled={send.isPending}>
              {recover ? "Request reset link" : "Confirm"}
            </button>
          </>
        )}
        <a href="/">Return to Ledgerdesk</a>
      </form>
    </div>
  );
}
function Login({ pending }: { pending: boolean }) {
  const [mode, set] = useState(
    location.search.includes("register") ? "register" : "login",
  );
  const [waiting, wait] = useState(false);
  const { data: config, error } = useData<{
    siteKey: string;
    hours: number;
    enabled: boolean;
    trials: boolean;
    mail: boolean;
  }>("config", !pending);
  const [challengeId, refreshChallenge] = useState(0);
  const login = useMutation({
    onError: (err) => {
      if (!(err instanceof VisitorError)) refreshChallenge((id) => id + 1);
    },
    mutationFn: ([path, data]: [string, unknown]) => api(path, data),
    onSuccess: () => switchSession("/overview"),
  });
  const busy = pending || login.isPending,
    register = mode === "register",
    trial = mode === "trial";
  useEffect(() => {
    if (!busy) {
      wait(false);
      return;
    }
    const id = setTimeout(() => wait(true), 1500);
    return () => clearTimeout(id);
  }, [busy]);
  function change(next: string) {
    login.reset();
    set(next);
  }
  return (
    <div className="login">
      <form
        key={mode}
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          const data = Object.fromEntries(new FormData(e.currentTarget));
          login.mutate([
            mode,
            { ...data, token: data["cf-turnstile-response"] },
          ]);
        }}
      >
        {brand}
        <h1>
          {register
            ? "Create an account"
            : trial
              ? "Create demo account"
              : "Welcome back"}
        </h1>
        <small>
          {register
            ? config?.mail
              ? "Start with an empty workspace. Verify your email in Settings to enable recovery. Use fictional data only."
              : "Start with a private, empty workspace. Use fictional data only. Email is unverified and recovery is unavailable until verification is configured."
            : trial
              ? "Edit fictional records in a private workspace. All data deletes automatically after " +
                config?.hours +
                " hours."
              : "Sign in to your workspace"}
        </small>
        {register && (
          <>
            <label>
              Full name
              <input
                name="name"
                required
                maxLength={80}
                autoComplete="name"
                autoFocus
              />
            </label>
            <label>
              Business name
              <input
                name="business"
                required
                maxLength={100}
                autoComplete="organization"
              />
            </label>
          </>
        )}
        {!trial && (
          <>
            <label>
              Email
              <input
                name="email"
                type="email"
                required
                maxLength={160}
                autoComplete="username"
              />
            </label>
            <label>
              {register ? "Password · 12–128 characters" : "Password"}
              <input
                name="password"
                type="password"
                minLength={register ? 12 : 1}
                maxLength={128}
                required
                autoComplete={register ? "new-password" : "current-password"}
              />
            </label>
            {register && (
              <label>
                Confirm password
                <input
                  name="confirm"
                  type="password"
                  minLength={12}
                  maxLength={128}
                  required
                  autoComplete="new-password"
                />
              </label>
            )}
          </>
        )}
        {mode !== "login" && config?.siteKey && (
          <SecurityCheck
            key={challengeId}
            site={config.siteKey}
            action={mode}
          />
        )}
        {waiting && (
          <p role="status">
            Starting the workspace. This can take about a minute.
          </p>
        )}
        {login.error && <p role="alert">{login.error.message}</p>}
        <button
          className="primary"
          disabled={busy || (mode !== "login" && !config?.enabled)}
        >
          {register ? "Create account" : trial ? "Start demo" : "Sign in"}{" "}
          <ArrowRight />
        </button>
        {mode === "login" && config?.mail && (
          <a className="text" href="/?recover">
            Forgot password?
          </a>
        )}
        {mode === "login" ? (
          <>
            <button
              type="button"
              className="text"
              disabled={busy || !config?.enabled}
              onClick={() => change("register")}
            >
              Create an account
            </button>
            <hr />
            <button
              className="outline"
              type="button"
              disabled={busy || !config?.trials}
              onClick={() =>
                config?.siteKey ? change("trial") : login.mutate(["trial", {}])
              }
            >
              Create demo account <ArrowRight />
            </button>
            <small>
              Editable · Automatically deleted after {config?.hours ?? 24} hours
            </small>
            <button
              className="outline"
              type="button"
              disabled={busy}
              onClick={() => login.mutate(["demo", {}])}
            >
              Explore demo <ArrowRight />
            </button>
            <small>Read-only access · Fictional business data</small>
          </>
        ) : (
          <button type="button" disabled={busy} onClick={() => change("login")}>
            Back to sign in
          </button>
        )}
        {config && !config.enabled && (
          <p role="alert">
            New accounts are temporarily unavailable. You can still sign in or
            explore the read-only demo.
          </p>
        )}
        {error && <State error={error} />}
      </form>
    </div>
  );
}
type Hits = Record<
  string,
  { id: number; name: string; parent: string; due: string; assigned: boolean }[]
>;
function Palette({
  close,
  create,
  add,
  toggle,
}: {
  close: () => void;
  create: boolean;
  add: (k: string) => void;
  toggle: () => void;
}) {
  const [q, set] = useState(""),
    [index, select] = useState(0),
    navigate = useNavigate(),
    query = useDelay(q);
  const result = useData<Hits>(
    "search?q=" + encodeURIComponent(query),
    !!query && !create,
  );
  const { data } = useData<Session>("me");
  const actions = Object.keys(states)
    .filter(
      (k) =>
        data?.user.role !== "Viewer" &&
        (k !== "invoices" ||
          ["Owner", "Admin"].includes(data?.user.role || "")),
    )
    .map((k) => ({
      group: "Create",
      name: "New " + k.slice(0, -1),
      run: () => add(k),
    }));
  const options = [
    ...(create
      ? []
      : Object.keys(nav).map((k) => ({
          group: "Navigate",
          name: cap(k),
          run: () => navigate("/" + k),
        }))),
    ...actions,
    ...(create
      ? []
      : [{ group: "Appearance", name: "Switch theme", run: toggle }]),
  ].filter((x) => x.name.toLowerCase().includes(q.toLowerCase()));
  if (query === q && query)
    for (const [k, list] of Object.entries(result.data ?? {}))
      for (const r of list)
        options.push({
          group: cap(k),
          name: r.name + " · " + r.parent,
          run: () => navigate("/" + k + "/" + r.id),
        });
  function run(i: number) {
    if (options[i]) {
      close();
      options[i].run();
    }
  }
  const active = Math.min(index, options.length - 1);
  useEffect(() => {
    document
      .getElementById("hit" + active)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return (
    <div
      onKeyDown={(e) => {
        if (["ArrowDown", "ArrowUp", "Enter"].includes(e.key)) {
          e.preventDefault();
          if (e.key === "Enter") run(active);
          else
            select(
              (active + (e.key === "ArrowDown" ? 1 : -1) + options.length) %
                (options.length || 1),
            );
        }
      }}
    >
      {!create && (
        <input
          autoFocus
          aria-label="Global search"
          placeholder="Search records or type a command…"
          maxLength={100}
          onChange={(e) => {
            set(e.target.value);
            select(0);
          }}
        />
      )}
      {options.map((x, i) => {
        const n = x.name.toLowerCase().indexOf(q.toLowerCase());
        return (
          <div key={i}>
            {options[i - 1]?.group !== x.group && <h3>{x.group}</h3>}
            <button
              className="command"
              id={"hit" + i}
              aria-current={active === i}
              onFocus={() => select(i)}
              onClick={() => run(i)}
            >
              <span>
                {n < 0 ? (
                  x.name
                ) : (
                  <>
                    {x.name.slice(0, n)}
                    <mark>{x.name.slice(n, n + q.length)}</mark>
                    {x.name.slice(n + q.length)}
                  </>
                )}
              </span>
              <ChevronRight />
            </button>
          </div>
        );
      })}
      {(result.isFetching || q !== query) && <State />}
      {!options.length && query === q && !result.isFetching && (
        <State empty error={result.error} />
      )}
    </div>
  );
}
function Shell({ session }: { session: Session }) {
  const { user } = session,
    location = useLocation(),
    [kind, id] = location.pathname.slice(1).split("/");
  const [popup, open] = useState(""),
    [editing, edit] = useState<{ kind: string; data?: Entity }>(),
    [collapsed, fold] = useState(localStorage.fold === "yes"),
    [mobile, show] = useState(false),
    [message, toast] = useState(""),
    [theme, change] = useState(localStorage.theme || "dark");
  useEffect(() => {
    if (!session.workspace.expires) return;
    const timer = setTimeout(
      () => switchSession("/", false),
      Math.max(0, Date.parse(session.workspace.expires) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [session.workspace.expires]);
  const alerts = useData<Hits>("notifications");
  const toggle = () =>
    change(
      getComputedStyle(document.body).colorScheme === "dark" ? "light" : "dark",
    );
  useEffect(() => {
    localStorage.theme = theme;
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => {
    if (message) {
      const t = setTimeout(() => toast(""), 2600);
      return () => clearTimeout(t);
    }
  }, [message]);
  useEffect(() => {
    show(false);
    open("");
    window.scrollTo(0, 0);
  }, [location]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") show(false);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!editing) open((p) => (p === "Search" ? "" : "Search"));
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [editing]);
  if (!Object.hasOwn(nav, kind)) return <Navigate to="/overview" replace />;
  const can =
    user.role !== "Viewer" &&
    (kind !== "invoices" || ["Owner", "Admin"].includes(user.role));
  const add = (kind: string, data?: Entity) => edit({ kind, data });
  const action =
    can && !id && (states[kind] || kind === "overview") ? (
      <button
        className="primary"
        onClick={() => (kind === "overview" ? open("Quick create") : add(kind))}
      >
        <Plus />
        {kind === "overview" ? "Create" : "New " + kind.slice(0, -1)}
      </button>
    ) : null;
  const account = (
    <button className="profile" title="Account" onClick={() => open("Account")}>
      <Avatar name={user.name} />
      <span>
        {user.name}
        <small>{user.id ? user.role : "Read only"}</small>
      </span>
      <ChevronsUpDown />
    </button>
  );
  return (
    <Desk.Provider value={{ ...session, edit: add, toast, theme, change }}>
      <div className={(collapsed ? "fold " : "") + (mobile ? "mobile" : "")}>
        {mobile && (
          <button
            aria-label="Dismiss navigation"
            className="scrim"
            onClick={() => show(false)}
          />
        )}
        <aside>
          {brand}
          <nav>
            {Object.entries(nav).map(([k, Icon], i) => (
              <div key={k}>
                {[0, 4, 7].includes(i) && (
                  <h3>
                    {i === 0 ? "Workspace" : i === 4 ? "Business" : "Account"}
                  </h3>
                )}
                <NavLink title={cap(k)} to={"/" + k}>
                  <Icon />
                  <span>{cap(k)}</span>
                </NavLink>
              </div>
            ))}
          </nav>
          <div className="bottom">
            <button title="Switch theme" onClick={toggle}>
              {theme === "light" ? <Moon /> : <Sun />}
              <span>Switch theme</span>
            </button>
            {account}
          </div>
        </aside>
        <main>
          <header>
            <button
              title="Toggle navigation"
              onClick={() => {
                if (innerWidth <= 800) show(!mobile);
                else {
                  localStorage.fold = collapsed ? "no" : "yes";
                  fold(!collapsed);
                }
              }}
            >
              <PanelLeft />
            </button>
            <span className="crumb">{session.workspace.name}</span>
            <ChevronRight className="crumb" />
            <Link to={"/" + kind}>{cap(kind)}</Link>
            {id && (
              <>
                <ChevronRight />#{id}
              </>
            )}
            <div className="spacer" />
            <button
              className="search"
              title="Search"
              onClick={() => open("Search")}
            >
              <Search />
              <span>Search…</span>
              <kbd>Ctrl K</kbd>
            </button>
            <button
              className="bell"
              title="Notifications"
              onClick={() => open("Notifications")}
            >
              <Bell />
              {Object.values(alerts.data ?? {}).some((x) => x.length > 0) && (
                <i />
              )}
            </button>
            {account}
          </header>
          <div className="content">
            {session.workspace.expires && (
              <section className="notice">
                <span>
                  Temporary demo · Data deletes automatically on{" "}
                  {new Date(session.workspace.expires).toLocaleString()}.
                </span>
                <button onClick={() => open("Create an account")}>
                  Create an account <ArrowRight />
                </button>
              </section>
            )}
            <div className="flex heading">
              <div>
                <h1>{id ? cap(kind.slice(0, -1)) + " details" : cap(kind)}</h1>
                <small>
                  {session.business.name} ·{" "}
                  {user.id ? "USD" : "Fictional data · Read only"}
                </small>
              </div>
              {action}
            </div>
            <Suspense fallback={<State />}>
              {id ? (
                <Details key={location.pathname} kind={kind} id={id} />
              ) : kind === "overview" || kind === "analytics" ? (
                <Dashboard analytics={kind === "analytics"} />
              ) : kind === "settings" ? (
                <Preferences />
              ) : (
                <Records key={location.pathname} kind={kind} />
              )}
            </Suspense>
          </div>
        </main>
        {popup && (
          <Modal title={popup} close={() => open("")}>
            {popup === "Create an account" ? (
              <>
                <p>
                  Signing out ends access to this demo. Your permanent workspace
                  starts empty.
                </p>
                <button
                  className="primary"
                  onClick={async () => {
                    try {
                      await api("logout", {});
                      switchSession("/?register");
                    } catch {
                      toast("Could not sign out. Please retry.");
                    }
                  }}
                >
                  Sign out and register
                </button>
              </>
            ) : popup === "Account" ? (
              <>
                <p>
                  {user.email ||
                    (user.id
                      ? "Temporary workspace"
                      : "Read-only demonstration")}
                </p>
                <Link className="row" to="/settings">
                  <Settings />
                  Settings
                </Link>
                <button
                  className="row"
                  onClick={async () => {
                    try {
                      await api("logout", {});
                      switchSession();
                    } catch {
                      toast("Could not sign out. Please retry.");
                    }
                  }}
                >
                  <LogOut />
                  Sign out
                </button>
              </>
            ) : popup === "Notifications" ? (
              <>
                {Object.entries(alerts.data ?? {}).flatMap(([k, items]) =>
                  items.map((r) => (
                    <Link
                      key={k + r.id}
                      className="row"
                      to={"/" + k + "/" + r.id}
                    >
                      <span>
                        {r.name}
                        <small>
                          {k === "invoices"
                            ? "Overdue"
                            : r.assigned
                              ? "Assigned to you"
                              : cap(k)}{" "}
                          · {date(r.due)}
                        </small>
                      </span>
                    </Link>
                  )),
                )}
                {!Object.values(alerts.data ?? {}).some((a) => a.length) && (
                  <State empty error={alerts.error} />
                )}
              </>
            ) : (
              <Palette
                close={() => open("")}
                create={popup === "Quick create"}
                add={add}
                toggle={toggle}
              />
            )}
          </Modal>
        )}
        {editing && <Editor {...editing} close={() => edit(undefined)} />}
        {message && <div role="status">{message}</div>}
      </div>
    </Desk.Provider>
  );
}
function App() {
  const { data, error } = useData<Session | null>("me");
  return data ? (
    <Shell key={data.session} session={data} />
  ) : !error ? (
    <Login pending={data === undefined} />
  ) : (
    <div className="login">
      <button className="primary" onClick={() => location.reload()}>
        Workspace unavailable · Retry
      </button>
    </div>
  );
}
document.documentElement.dataset.theme = localStorage.theme || "dark";
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={cache}>
    <BrowserRouter>
      {mailLink.has("token") ? (
        <EmailAction />
      ) : location.search === "?recover" ? (
        <EmailAction recover />
      ) : (
        <App />
      )}
    </BrowserRouter>
  </QueryClientProvider>,
);
