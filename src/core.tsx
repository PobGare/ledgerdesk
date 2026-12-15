import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useQuery, QueryClient, useMutation } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { X, ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
export const cache = new QueryClient({
  defaultOptions: { queries: { staleTime: 30000, retry: false } },
});
let sid = "";
let leaving = false;
const channel =
  typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("ledgerdesk-session")
    : null;
export function switchSession(path = "/", announce = true) {
  if (leaving) return;
  leaving = true;
  document.documentElement.style.visibility = "hidden";
  void cache.cancelQueries();
  cache.clear();
  if (announce) channel?.postMessage("changed");
  location.replace(path);
}
if (channel) channel.onmessage = () => switchSession("/", false);
window.addEventListener("pageshow", (e) => {
  if (e.persisted) switchSession("/", false);
});
window.addEventListener("pagehide", () => {
  document.documentElement.style.visibility = "hidden";
});
export const queryKey = (path: string) =>
  path === "me" ? ["session"] : [sid, path];
export async function api<T>(
  path: string,
  body?: unknown,
  method = body ? "POST" : "GET",
  signal?: AbortSignal,
): Promise<T> {
  const visitor: Record<string, string> = {};
  if (
    location.hostname === "ledgerdesk-workspace.onrender.com" &&
    ["login", "register", "trial", "demo", "recover", "redeem"].includes(path)
  ) {
    try {
      const response = await fetch(
        "https://ledgerdesk-visitor.9poblox.workers.dev/proof",
        {
          credentials: "omit",
          cache: "no-store",
          referrerPolicy: "no-referrer",
          redirect: "error",
          signal: AbortSignal.timeout(10000),
        },
      );
      if (!response.ok) throw Error();
      visitor["X-Visitor"] = await response.text();
    } catch {
      throw Error("Visitor verification unavailable. Please retry.");
    }
  }
  const send = () =>
    fetch("/api/" + (path === "me" ? "session" : path), {
      method,
      signal,
      cache: "no-store",
      credentials: "same-origin",
      headers: {
        ...visitor,
        ...(sid ? { "X-Session": sid } : {}),
        "X-Desk": "1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    }).catch(() => {
      throw Error("The workspace is unavailable. Please retry.");
    });
  // A sleeping origin may send the provider's HTML instead of a session.
  let r = await send();
  for (
    let attempt = 0;
    path === "me" && [502, 503, 504].includes(r.status) && attempt < 12;
    attempt++
  ) {
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(6000, 1000 * 2 ** attempt)),
    );
    r = await send();
  }
  if (
    method === "GET" &&
    r.ok &&
    r.status !== 204 &&
    !r.headers.get("content-type")?.includes("json")
  ) {
    throw Error("The workspace is unavailable. Try again.");
  }
  const data = await r.json().catch(() => null);
  if (signal?.aborted || leaving)
    throw new DOMException("Session closed", "AbortError");
  if (path === "me" && r.ok) {
    if (sid && sid !== data?.session) {
      switchSession("/", false);
      throw Error("Session ended.");
    }
    sid = data?.session ?? "";
  }
  if (r.status === 401 && path !== "login") {
    switchSession("/", false);
  }
  if (!r.ok)
    throw Error(
      r.status === 401
        ? "Check your email and password."
        : r.status === 429
          ? "Too many requests. Retry in " +
            (r.headers.get("Retry-After") || 60) +
            " seconds."
          : data?.detail || "Request failed. Check the fields and retry.",
    );
  return data;
}
export function useData<T>(path: string, enabled = true) {
  return useQuery({
    queryKey: queryKey(path),
    queryFn: ({ signal }) => api<T>(path, undefined, "GET", signal),
    enabled,
  });
}
export function useSave(done?: (result: { id?: number }) => void) {
  const { toast } = useDesk();
  return useMutation({
    mutationFn: ([path, data, method]: [string, unknown, string?]) =>
      api<{ id?: number }>(path, data, method),
    onSuccess: async (result, [path]) => {
      if (path === "profile") {
        switchSession("/settings");
        return;
      }
      if (leaving) return;
      await cache.invalidateQueries();
      done?.(result ?? {});
      toast("Changes saved");
    },
    onError: () => {
      void cache.invalidateQueries();
    },
  });
}
export function useDelay(q: string) {
  const [value, set] = useState(q);
  useEffect(() => {
    const t = setTimeout(() => set(q), 220);
    return () => clearTimeout(t);
  }, [q]);
  return value;
}
export type Person = {
  id: number;
  name: string;
  email: string;
  role: string;
  active: boolean;
  login: boolean;
  verified: boolean;
  pending: boolean;
};
export type Business = { name: string; address: string; email: string };
export type Session = {
  user: Person;
  business: Business;
  session: string;
  workspace: { id: string; kind: string; name: string; expires: string | null };
};
export type Line = { description: string; quantity: number; price: number };
export type Row = {
  id: number;
  name: string;
  status: string;
  parent: string;
  parentId: number;
  projectId: number;
  due: string;
  created: string;
  version: number;
  priority: string;
  done: number;
  count: number;
  total: number;
  paid: number;
  assignee: string;
  labels: string[];
};
export type Entity = Omit<Row, "labels"> &
  Business & {
    contact: string;
    phone: string;
    website: string;
    notes: string;
    clientId: number;
    client: Business;
    start: string;
    team: Person[];
    assigneeId: number;
    labels: { name: string }[];
    issue: string;
    items: Line[];
    payments: { at: string; amount: number }[];
    tax: number;
    discount: number;
    subtotal: number;
  };
export type Detail = {
  record: Entity;
  row: Row;
  totals: { total: number; paid: number } | null;
};
export type Page<T> = { items: T[]; count: number };
export type Log = {
  id: number;
  actor: string;
  action: string;
  at: string;
  kind: string;
  recordId: number;
};
export const states: Record<string, string[]> = {
  clients: ["Active", "Inactive", "Archived"],
  projects: ["Planned", "In Progress", "On Hold", "Completed", "Cancelled"],
  tasks: ["Backlog", "To Do", "In Progress", "In Review", "Completed"],
  invoices: ["Draft", "Sent", "Partially Paid", "Paid", "Overdue", "Void"],
};
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const money = (v: number) =>
  v.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: Number.isInteger(v) ? 0 : 2,
  });
export const today = () => new Date().toISOString().slice(0, 10);
export const date = (s: string) =>
  s
    ? new Date(s).toLocaleDateString(localStorage.dateFormat || "en-US", {
        timeZone: "UTC",
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "No date";
export const Desk = createContext<
  Session & {
    edit: (kind: string, data?: Entity) => void;
    toast: (message: string) => void;
    theme: string;
    change: (theme: string) => void;
  }
>(null!);
export const useDesk = () => useContext(Desk);
export function State({
  error,
  empty = false,
}: {
  error?: Error | null;
  empty?: boolean;
}) {
  return error ? (
    <p role="alert">
      {error.message}{" "}
      <button onClick={() => cache.invalidateQueries()}>Retry</button>
    </p>
  ) : empty ? (
    <p className="empty">No records to show</p>
  ) : (
    <div className="skeleton" aria-label="Loading" />
  );
}
export function Modal({
  children,
  close,
  title,
}: {
  children: ReactNode;
  close: () => void;
  title: string;
}) {
  return (
    <dialog
      aria-label={title}
      ref={(x) => {
        if (x && !x.open) x.showModal();
      }}
      onCancel={close}
      onClick={(e) => {
        if (e.currentTarget === e.target) close();
      }}
    >
      <div className="dialog">
        <div className="flex">
          <h2>{title}</h2>
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function Avatar({ name }: { name: string }) {
  return (
    <span className={"avatar tone" + (name.charCodeAt(0) % 5)}>
      {name
        .split(" ")
        .slice(0, 2)
        .map((a) => a[0])
        .join("")}
    </span>
  );
}
export function Badge({ s }: { s: string }) {
  return (
    <span className="badge" data-s={s}>
      {s}
    </span>
  );
}
export function Progress({ r }: { r: Row }) {
  let value = Math.round((100 * r.done) / (r.count || 1));
  return (
    <span className="progress">
      <progress aria-label="Task completion" value={value} max="100" />
      {value}%
    </span>
  );
}
export function Panel({
  title,
  path,
  children,
}: {
  title: string;
  path?: string;
  children: ReactNode;
}) {
  return (
    <article>
      <div className="flex">
        <h2>{title}</h2>
        {path && (
          <Link className="sub" to={"/" + path}>
            View all <ArrowUpRight />
          </Link>
        )}
      </div>
      {children}
    </article>
  );
}
export function Pager({
  page,
  count,
  set,
}: {
  page: number;
  count: number;
  set: (n: number) => void;
}) {
  return (
    <footer>
      <small>
        {count} records · Page {page}
      </small>
      <button
        disabled={page === 1}
        onClick={() => set(page - 1)}
        aria-label="Previous"
      >
        <ChevronLeft />
      </button>
      <button
        disabled={page * 10 >= count}
        onClick={() => set(page + 1)}
        aria-label="Next"
      >
        <ChevronRight />
      </button>
    </footer>
  );
}
export function Activity({
  filter = "",
  full = false,
}: {
  filter?: string;
  full?: boolean;
}) {
  const [page, set] = useState(1);
  const { data, error } = useData<Page<Log>>("activity?page=" + page + filter);
  if (!data) return <State error={error} />;
  return (
    <>
      {!data.items.length && <State empty />}
      {data.items.slice(0, full ? 10 : 5).map((l) => (
        <Link
          className="row"
          key={l.id}
          to={
            states[l.kind] && l.recordId
              ? "/" + l.kind + "/" + l.recordId
              : "/activity"
          }
        >
          <Avatar name={l.actor} />
          <span>
            {l.action}
            <small>
              {l.actor} · {date(l.at)} ·{" "}
              {new Date(l.at).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </small>
          </span>
        </Link>
      ))}
      {full && <Pager {...{ page, set, count: data.count }} />}
    </>
  );
}
