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
function Login({ pending }: { pending: boolean }) {
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!pending) return;
    const id = setTimeout(() => setWaiting(true), 1500);
    return () => clearTimeout(id);
  }, [pending]);
  const login = useMutation({
    mutationFn: ([path, data]: [string, unknown]) => api(path, data),
    onSuccess: () => cache.invalidateQueries(),
  });
  return (
    <div className="login">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          login.mutate([
            "login",
            Object.fromEntries(new FormData(e.currentTarget)),
          ]);
        }}
      >
        {brand}
        <h1>Welcome back</h1>
        <small>Sign in to your workspace</small>
        <label>
          Email
          <input name="email" type="email" required autoComplete="username" />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            required
            autoComplete="current-password"
          />
        </label>
        {pending && waiting && (
          <p role="status">
            Starting the workspace. This can take about a minute.
          </p>
        )}
        {login.error && <p role="alert">{login.error.message}</p>}
        <button className="primary" disabled={pending || login.isPending}>
          Sign in <ArrowRight />
        </button>
        <hr />
        <button
          className="outline"
          type="button"
          disabled={pending || login.isPending}
          onClick={() => login.mutate(["demo", {}])}
        >
          Explore demo <ArrowRight />
        </button>
        <small>Read-only access · Fictional business data</small>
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
        (k !== "invoices" || data?.user.role === "Admin"),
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
    user.role !== "Viewer" && (kind !== "invoices" || user.role === "Admin");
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
            <span className="crumb">Workspace</span>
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
            {popup === "Account" ? (
              <>
                <p>{user.email || "Read-only demonstration"}</p>
                <Link className="row" to="/settings">
                  <Settings />
                  Settings
                </Link>
                <button
                  className="row"
                  onClick={async () => {
                    await api("logout", {});
                    window.location.replace("/");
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
    <Shell session={data} />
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
      <App />
    </BrowserRouter>
  </QueryClientProvider>,
);
