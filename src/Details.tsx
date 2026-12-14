import { Link, useNavigate } from "react-router-dom";
import { useState } from "react";
import { Download, Pencil, Trash2 } from "lucide-react";
import {
  Activity,
  Panel,
  Progress,
  State,
  Badge,
  type Detail,
  date,
  useDesk,
  useData,
  useSave,
  money,
  Modal,
} from "./core";
import { Listing } from "./Records";
export default function Details({ kind, id }: { kind: string; id: string }) {
  const { user, edit, business } = useDesk(),
    path = kind + "/" + id,
    go = useNavigate();
  const { data, error } = useData<Detail>(path),
    [action, set] = useState("");
  const save = useSave(() => {
    if (action === "Delete") go("/" + kind);
    set("");
  });
  if (!data) return <State error={error} />;
  const { record: r, row, totals } = data;
  const invoice = kind === "invoices",
    client = kind === "clients",
    project = kind === "projects",
    admin = ["Admin", "Owner"].includes(user.role),
    draft = row.status === "Draft",
    open = invoice && !draft && !["Void", "Paid"].includes(row.status);
  const balance = row.status === "Void" ? 0 : r.total - r.paid;
  return (
    <>
      <article>
        <div className="toolbar">
          <h2>{r.name}</h2>
          <Badge s={row.status} />
          <div className="spacer" />
          {invoice && (
            <button
              className="outline"
              onClick={async () => {
                await (await import("./pdf")).download(r, business, row.status);
              }}
            >
              <Download />
              PDF
            </button>
          )}
          {(admin || user.role === "Member") &&
            (!invoice || (admin && draft)) && (
              <button className="outline" onClick={() => edit(kind, r)}>
                <Pencil />
                Edit
              </button>
            )}
          {admin && (!invoice || draft) && (
            <button title="Delete" onClick={() => set("Delete")}>
              <Trash2 />
            </button>
          )}
        </div>
        {invoice ? (
          <>
            <div className="fields">
              <div>
                <h3>From</h3>
                {business.name}
                <small>{business.address}</small>
                <small>{business.email}</small>
              </div>
              <div>
                <h3>Bill to</h3>
                <Link to={"/clients/" + r.clientId}>{r.client.name}</Link>
                <small>{r.client.address}</small>
                <small>{r.client.email}</small>
              </div>
            </div>
            <p>
              Issued {date(r.issue)} · Due {date(r.due)}
            </p>
            {r.projectId && (
              <Link to={"/projects/" + r.projectId}>View project</Link>
            )}
            {r.items.map((l, i) => (
              <div className="row" key={i}>
                <span>
                  {l.description}
                  <small>
                    {l.quantity} × {money(l.price)}
                  </small>
                </span>
                {money(l.quantity * l.price)}
              </div>
            ))}
            <div className="totals">
              {Object.entries({
                Subtotal: r.subtotal,
                Discount: r.discount,
                ["Tax (" + r.tax + "%)"]: r.total - r.subtotal + r.discount,
                Total: r.total,
                Recorded: r.paid,
                Balance: balance,
              }).map(([k, n]) => (
                <div className="flex" key={k}>
                  {k}
                  <b>{money(Math.round(n * 100) / 100)}</b>
                </div>
              ))}
            </div>
            {r.payments.map((p) => (
              <div key={p.at} className="row">
                <span>Payment · {date(p.at)}</span>
                {money(p.amount)}
              </div>
            ))}
            {admin && open && (
              <footer>
                {!r.paid && <button onClick={() => set("Void")}>Void</button>}
                <button
                  className="primary"
                  onClick={() => set("Record payment")}
                >
                  Record payment
                </button>
              </footer>
            )}
          </>
        ) : client ? (
          <p>
            {[r.contact, r.email, r.phone, r.website, r.address]
              .filter(Boolean)
              .join(" · ")}
          </p>
        ) : (
          <>
            <Link
              to={"/" + (project ? "clients" : "projects") + "/" + row.parentId}
            >
              {row.parent}
            </Link>
            <p>
              {r.priority} priority · {r.start && date(r.start) + " – "}
              {date(r.due)}
            </p>
            {project ? (
              <>
                <Progress r={row} />
                <p>
                  {r.team.map((a) => a.name).join(", ") || "No team assigned"}
                </p>
              </>
            ) : (
              <p>
                {row.assignee || "Unassigned"} · {row.labels.join(", ")}
              </p>
            )}
          </>
        )}
        <p className="notes">{r.notes}</p>
        <small>Created {date(r.created)}</small>
      </article>
      {(client || project) && (
        <>
          <section className="metrics">
            {Object.entries({
              Invoiced: totals?.total || 0,
              Payments: totals?.paid || 0,
              Outstanding: (totals?.total || 0) - (totals?.paid || 0),
            }).map(([key, n]) => (
              <div key={key}>
                {key}
                <strong>{money(n)}</strong>
              </div>
            ))}
          </section>
          <Panel title={client ? "Projects" : "Tasks"}>
            <Listing
              kind={client ? "projects" : "tasks"}
              query={"&parent=" + id}
            />
          </Panel>
          <Panel title="Invoices">
            <Listing
              kind="invoices"
              query={(client ? "&parent=" : "&project=") + id}
            />
          </Panel>
        </>
      )}
      <Panel title="Activity">
        <Activity filter={"&kind=" + kind + "&id=" + id} />
      </Panel>
      {action && (
        <Modal title={action} close={() => set("")}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (action === "Delete")
                save.mutate([
                  path + "?version=" + r.version,
                  undefined,
                  "DELETE",
                ]);
              else if (action === "Void")
                save.mutate([path + "/void?version=" + r.version, {}]);
              else
                save.mutate([
                  path + "/payments",
                  {
                    id: crypto.randomUUID(),
                    amount: Number(new FormData(e.currentTarget).get("amount")),
                    version: r.version,
                  },
                ]);
            }}
          >
            {action === "Record payment" ? (
              <label>
                Amount (USD)
                <input
                  name="amount"
                  type="number"
                  step=".01"
                  required
                  min=".01"
                  max={balance.toFixed(2)}
                  defaultValue={balance.toFixed(2)}
                />
              </label>
            ) : (
              <p>
                {action} {r.name}? This cannot be undone.
              </p>
            )}
            {save.error && <p role="alert">{save.error.message}</p>}
            <button className="primary" disabled={save.isPending}>
              Confirm
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
