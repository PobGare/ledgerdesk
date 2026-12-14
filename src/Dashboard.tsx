import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import {
  Wallet,
  Clock3,
  TriangleAlert,
  Users,
  Folder,
  SquareCheck,
  CalendarDays,
  Download,
} from "lucide-react";
import {
  type Row,
  money,
  date,
  Activity,
  Panel,
  State,
  Progress,
  Badge,
  useData,
  useDesk,
  Avatar,
} from "./core";
type Metric = { name: string; value: number };
type Trend = {
  month: string;
  invoiced: number;
  paid: number;
  clients: number;
  completed: number;
};
type Report = {
  hasClients: boolean;
  hasTasks: boolean;
  trend: Trend[];
  distribution: Metric[];
  byClient: Metric[];
  progress: Row[];
  deadlines: Row[];
  recent: Row[];
  revenue: number;
  invoiced: number;
  outstanding: number;
  overdue: number;
  projects: number;
  clients: number;
  tasks: number;
};
const colors: Record<string, string> = {
  Paid: "#818cf8",
  Sent: "#55c9bc",
  Overdue: "#fa8181",
  "Partially Paid": "#fbbf24",
  Void: "#727583",
  Draft: "#a1a1aa",
};
function csv(data: Trend[]) {
  let url = URL.createObjectURL(
    new Blob(
      [
        [Object.keys(data[0]), ...data.map((x) => Object.values(x))]
          .map((a) => a.join(","))
          .join("\n"),
      ],
      { type: "text/csv" },
    ),
  );
  let a = document.createElement("a");
  a.href = url;
  a.download = "ledgerdesk-monthly.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const axes = {
  axisLine: false,
  tickLine: false,
  tick: { fontSize: 11, fill: "var(--sub)" },
  tickMargin: 10,
};
const tip = {
  contentStyle: {
    background: "var(--raised)",
    border: "1px solid var(--line)",
    borderRadius: 8,
    color: "var(--text)",
  },
  cursor: { stroke: "var(--line)", fill: "var(--raised)" },
};
function TrendChart({ data, work = false }: { data: Trend[]; work?: boolean }) {
  const A = work ? BarChart : AreaChart;
  return (
    <>
      <div className="legend">
        <span>{work ? "Tasks completed" : "Payments"}</span>
        <span>{work ? "New clients" : "Invoiced"}</span>
      </div>
      <div className="chart">
        <ResponsiveContainer width="100%" height="100%">
          <A data={data} margin={{ left: -4, right: 20, top: 12, bottom: 6 }}>
            <defs>
              <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#818cf8" stopOpacity=".26" />
                <stop offset="100%" stopColor="#818cf8" stopOpacity=".01" />
              </linearGradient>
            </defs>
            <CartesianGrid
              stroke="var(--line)"
              vertical={false}
              strokeDasharray="3 4"
            />
            <XAxis dataKey="month" {...axes} />
            <YAxis
              {...axes}
              width={52}
              tickFormatter={(v) =>
                work ? v : "$" + (v >= 1000 ? v / 1000 + "k" : v)
              }
            />
            <Tooltip
              {...tip}
              formatter={(v) => (work ? String(v) : money(Number(v)))}
            />
            {work ? (
              <>
                <Bar
                  isAnimationActive={false}
                  dataKey="completed"
                  name="Tasks completed"
                  fill="#818cf8"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  isAnimationActive={false}
                  dataKey="clients"
                  name="New clients"
                  fill="#55c9bc"
                  radius={[4, 4, 0, 0]}
                />
              </>
            ) : (
              <>
                <Area
                  isAnimationActive={false}
                  type="monotone"
                  dataKey="invoiced"
                  name="Invoiced"
                  stroke="#55c9bc"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  fill="none"
                />
                <Area
                  isAnimationActive={false}
                  type="monotone"
                  dataKey="paid"
                  name="Payments"
                  stroke="#909bff"
                  strokeWidth={2.5}
                  fill="url(#fill)"
                  dot={{ r: 3, fill: "var(--panel)", strokeWidth: 2 }}
                />
              </>
            )}
          </A>
        </ResponsiveContainer>
      </div>
    </>
  );
}
export default function Dashboard({ analytics }: { analytics: boolean }) {
  const { user, edit, workspace } = useDesk();
  const [months, set] = useState("6"),
    { data: d, error } = useData<Report>("overview?months=" + months);
  if (!d) return <State error={error} />;
  const metrics = [
    ["Recorded revenue", d.revenue, Wallet, "Payments in range", ""],
    ["Outstanding", d.outstanding, Clock3, "All open balances", ""],
    [
      "Overdue",
      d.overdue,
      TriangleAlert,
      "Past due balance",
      "?status=Overdue",
    ],
  ] as const;
  return (
    <>
      {!analytics &&
        workspace.kind === "Permanent" &&
        user.role !== "Viewer" &&
        (!d.hasClients ||
          !d.progress.length ||
          !d.hasTasks ||
          (!d.recent.length && user.role !== "Member")) && (
          <article className="first">
            <h2>Set up your workspace</h2>
            <p>
              Start with a client. Link projects and invoices to that client,
              then add tasks to a project.
            </p>
            <div className="toolbar">
              {!d.hasClients && (
                <button className="primary" onClick={() => edit("clients")}>
                  Add your first client
                </button>
              )}
              {!d.progress.length && (
                <button
                  className="outline"
                  disabled={!d.hasClients}
                  onClick={() => edit("projects")}
                >
                  Create your first project
                </button>
              )}
              {!d.hasTasks && (
                <button
                  className="outline"
                  disabled={!d.progress.length}
                  onClick={() => edit("tasks")}
                >
                  Organize your first task
                </button>
              )}
              {!d.recent.length && user.role !== "Member" && (
                <button
                  className="outline"
                  disabled={!d.hasClients}
                  onClick={() => edit("invoices")}
                >
                  Create your first invoice
                </button>
              )}
            </div>
          </article>
        )}
      <div className="toolbar">
        <h2>{analytics ? "Financial performance" : "Financial overview"}</h2>
        <div className="spacer" />
        {analytics && (
          <button className="outline" onClick={() => csv(d.trend)}>
            <Download />
            CSV
          </button>
        )}
        <label className="range">
          <CalendarDays />
          <select
            aria-label="Date range"
            value={months}
            onChange={(e) => set(e.target.value)}
          >
            {[3, 6, 12].map((m) => (
              <option key={m} value={m}>
                Last {m} months
              </option>
            ))}
          </select>
        </label>
      </div>
      <section className="metrics">
        {metrics.map(([name, value, Icon, desc, path]) => (
          <Link to={"/invoices" + path} key={name}>
            <span>
              <Icon />
              {name}
            </span>
            <strong>{money(value)}</strong>
            <small>{desc}</small>
          </Link>
        ))}
      </section>
      <section className="split">
        <Panel
          title="Revenue trend"
          path={analytics ? "invoices" : "analytics"}
        >
          <TrendChart data={d.trend} />
        </Panel>
        <Panel title="Invoice status" path="invoices">
          {d.distribution.length ? (
            <>
              <div className="ring">
                <PieChart width={170} height={170}>
                  <Pie
                    isAnimationActive={false}
                    data={d.distribution}
                    dataKey="value"
                    innerRadius={59}
                    outerRadius={76}
                    stroke="var(--panel)"
                    strokeWidth={3}
                    startAngle={90}
                    endAngle={-270}
                  >
                    {d.distribution.map((x) => (
                      <Cell key={x.name} fill={colors[x.name]} />
                    ))}
                  </Pie>
                  <Tooltip {...tip} />
                </PieChart>
                <div>
                  {d.distribution.reduce((n, x) => n + x.value, 0)}
                  <small>Invoices</small>
                </div>
              </div>
              <div className="distribution">
                {d.distribution.map((x) => (
                  <Link key={x.name} to={"/invoices?status=" + x.name}>
                    <b style={{ background: colors[x.name] }} />
                    {x.name}
                    <em>{x.value}</em>
                  </Link>
                ))}
              </div>
            </>
          ) : (
            <State empty />
          )}
        </Panel>
      </section>
      <section className="strip">
        {(
          [
            ["Active clients", d.clients, Users, "clients"],
            ["Active projects", d.projects, Folder, "projects"],
            ["Open tasks", d.tasks, SquareCheck, "tasks"],
          ] as const
        ).map(([title, n, I, path]) => (
          <Link key={title} to={"/" + path}>
            <I />
            {title}
            <b>{n}</b>
          </Link>
        ))}
      </section>
      {analytics && (
        <section className="split">
          <Panel title="Team output & growth">
            <TrendChart data={d.trend} work />
          </Panel>
          <Panel title="Invoiced by client">
            <strong>{money(d.invoiced)}</strong>
            {d.byClient.map((x) => (
              <Link
                className="row"
                key={x.name}
                to={"/invoices?q=" + encodeURIComponent(x.name)}
              >
                <span>{x.name}</span>
                {money(x.value)}
              </Link>
            ))}
          </Panel>
        </section>
      )}
      <section className="split">
        <Panel title="Project progress" path="projects">
          {d.progress.slice(0, analytics ? 8 : 5).map((r) => (
            <Link className="row" key={r.id} to={"/projects/" + r.id}>
              <Avatar name={r.parent} />
              <span>
                {r.name}
                <small>{r.parent}</small>
              </span>
              <Progress r={r} />
            </Link>
          ))}
          {!d.progress.length && <State empty />}
        </Panel>
        <Panel
          title={analytics ? "Overdue invoices" : "Upcoming deadlines"}
          path={analytics ? "invoices?status=Overdue" : "tasks"}
        >
          {analytics ? (
            <Overdue />
          ) : d.deadlines.length ? (
            d.deadlines.map((r) => (
              <Link className="row" key={r.id} to={"/tasks/" + r.id}>
                <SquareCheck />
                <span>
                  {r.name}
                  <small>{date(r.due)}</small>
                </span>
              </Link>
            ))
          ) : (
            <State empty />
          )}
        </Panel>
      </section>
      {!analytics && (
        <section className="split">
          <Panel title="Recent invoices" path="invoices">
            {d.recent.map((r) => (
              <Link key={r.id} className="row" to={"/invoices/" + r.id}>
                <span>
                  {r.parent}
                  <small>{r.name}</small>
                </span>
                <Badge s={r.status} />
                {money(r.total)}
              </Link>
            ))}
            {!d.recent.length && <State empty />}
          </Panel>
          <Panel title="Recent activity" path="activity">
            <Activity />
          </Panel>
        </section>
      )}
    </>
  );
}
function Overdue() {
  const { data, error } = useData<{ items: Row[] }>("invoices?status=Overdue");
  return data?.items.length ? (
    data.items.map((r) => (
      <Link className="row" key={r.id} to={"/invoices/" + r.id}>
        <span>
          {r.name}
          <small>{r.parent}</small>
        </span>
        {money(r.total - r.paid)}
      </Link>
    ))
  ) : (
    <State empty={!!data} error={error} />
  );
}
