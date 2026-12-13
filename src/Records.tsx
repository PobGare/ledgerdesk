import { lazy, Suspense, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { List, Columns3, LayoutGrid, Search } from "lucide-react";
import {
  useData,
  useDelay,
  Activity,
  Avatar,
  Pager,
  Progress,
  Badge,
  type Row,
  type Page,
  State,
  states,
  money,
  date,
  today,
  cap,
} from "./core";
const Board = lazy(() => import("./Board"));
export function Listing({
  kind,
  query = "",
  grid = false,
  board = false,
}: {
  kind: string;
  query?: string;
  grid?: boolean;
  board?: boolean;
}) {
  const [page, set] = useState(1);
  const path =
    kind + "?page=" + page + query + (board ? "&size=200&sort=board" : "");
  const { data, error } = useData<Page<Row>>(path);
  if (!data) return <State error={error} />;
  if (board && data.count <= 200)
    return (
      <Suspense fallback={<State />}>
        <Board rows={data.items} path={path} />
      </Suspense>
    );
  const project = kind === "projects",
    client = kind === "clients",
    invoice = kind === "invoices";
  return (
    <>
      {board && <p>Filter to 200 tasks or fewer to use the board.</p>}
      <div className={grid ? "cards" : "table"}>
        {!grid && (
          <div className="tr th">
            <span>{client ? "Company" : cap(kind.slice(0, -1))}</span>
            <span>{client ? "Created" : "Due date"}</span>
            <span>
              {client
                ? "Projects"
                : project
                  ? "Progress"
                  : invoice
                    ? "Total"
                    : "Priority"}
            </span>
            <span>Status</span>
          </div>
        )}
        {data.items.map((r) => (
          <Link className="tr" key={r.id} to={"/" + kind + "/" + r.id}>
            <div>
              {(client || project) && (
                <Avatar name={client ? r.name : r.parent} />
              )}
              <span>
                {r.name}
                <small>
                  {r.parent}
                  {r.assignee && " · " + r.assignee}
                </small>
              </span>
            </div>
            <span
              className={
                kind === "tasks" &&
                r.due &&
                r.due < today() &&
                r.status !== "Completed"
                  ? "danger"
                  : ""
              }
            >
              {date(client ? r.created : r.due)}
            </span>
            {project ? (
              <Progress r={r} />
            ) : (
              <span>
                {client
                  ? r.count + (r.count === 1 ? " project" : " projects")
                  : invoice
                    ? money(r.total)
                    : r.priority}
              </span>
            )}
            <Badge s={r.status} />
          </Link>
        ))}
        {!data.items.length && <State empty />}
      </div>
      <Pager {...{ page, set, count: data.count }} />
    </>
  );
}
export default function Records({ kind }: { kind: string }) {
  const [params, update] = useSearchParams();
  const [q, set] = useState(params.get("q") || "");
  const status = params.get("status") || "",
    sort = params.get("sort") || "",
    view = params.get("view"),
    board = view === "board" && kind === "tasks",
    grid = view === "grid" && kind === "projects",
    query = useDelay(q);
  function change(key: string, v: string) {
    params.set(key, v);
    params.set("q", q);
    update(params, { replace: true });
  }
  const filter =
    "&q=" +
    encodeURIComponent(query) +
    (kind === "activity" ? "&kind=" : "&status=") +
    encodeURIComponent(status) +
    (board ? "" : "&sort=" + sort);
  const alt = kind === "tasks" ? "board" : "grid";
  return (
    <>
      <div className="toolbar">
        <label className="range">
          <Search />
          <input
            aria-label="Filter records"
            type="search"
            maxLength={100}
            value={q}
            onChange={(e) => set(e.target.value)}
            placeholder={"Search " + kind + "…"}
          />
        </label>
        <select
          aria-label="Filter by status"
          value={status}
          onChange={(e) => change("status", e.target.value)}
        >
          <option value="">
            All {kind === "activity" ? "events" : "statuses"}
          </option>
          {(states[kind] || Object.keys(states)).map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        {kind !== "activity" && !board && (
          <select
            aria-label="Sort"
            value={sort}
            onChange={(e) => change("sort", e.target.value)}
          >
            <option value="">Newest</option>
            <option value="name">Name A–Z</option>
            <option value="status">Status</option>
            {kind !== "clients" && <option value="due">Due date</option>}
          </select>
        )}
        {["tasks", "projects"].includes(kind) && (
          <div className="group">
            <button
              title="List"
              aria-pressed={!grid && !board}
              onClick={() => change("view", "list")}
            >
              <List />
            </button>
            <button
              title={cap(alt)}
              aria-pressed={grid || board}
              onClick={() => change("view", alt)}
            >
              {kind === "tasks" ? <Columns3 /> : <LayoutGrid />}
            </button>
          </div>
        )}
      </div>
      {kind === "activity" ? (
        <Activity full filter={filter} key={filter} />
      ) : (
        <Listing
          key={filter + view}
          {...{ kind, query: filter, grid, board }}
        />
      )}
    </>
  );
}
