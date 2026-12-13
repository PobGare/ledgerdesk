import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Trash2, Plus } from "lucide-react";
import {
  State,
  Modal,
  useData,
  useSave,
  states,
  today,
  cap,
  type Entity,
  type Person,
  type Line,
} from "./core";
export default function Editor({
  kind,
  data: r,
  close,
}: {
  kind: string;
  data?: Entity;
  close: () => void;
}) {
  const client = kind === "clients",
    project = kind === "projects",
    task = kind === "tasks",
    invoice = kind === "invoices";
  const [clientId, select] = useState(r?.clientId || 0),
    [items, lines] = useState<Line[]>(
      r?.items ?? [{ description: "", quantity: 1, price: 0 }],
    );
  const options = useData<{
    accounts: Person[];
    clients: Person[];
    projects: (Person & { clientId: number })[];
  }>("options", !client);
  const go = useNavigate(),
    save = useSave(({ id }) => {
      close();
      if (id) go("/" + kind + "/" + id);
    });
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget),
      v = Object.fromEntries(f);
    save.mutate([
      kind + (r ? "/" + r.id : ""),
      {
        ...v,
        version: r?.version || 0,
        clientId,
        projectId: Number(v.projectId) || null,
        assigneeId: Number(v.assigneeId) || null,
        team: f.getAll("team").map(Number),
        start: v.start || null,
        due: v.due || null,
        tax: Number(v.tax || 0),
        discount: Number(v.discount || 0),
        items: invoice ? items : undefined,
      },
      r ? "PUT" : "POST",
    ]);
  }
  return (
    <Modal close={close} title={(r ? "Edit " : "New ") + kind.slice(0, -1)}>
      {!client && !options.data ? (
        <State error={options.error} />
      ) : (
        <form onSubmit={submit}>
          {!invoice && (
            <label>
              {client ? "Company name" : "Name"}
              <input
                name="name"
                required
                maxLength={100}
                defaultValue={r?.name}
              />
            </label>
          )}
          {client && (
            <div className="fields">
              {(
                ["contact", "email", "phone", "website", "address"] as const
              ).map((key) => (
                <label key={key}>
                  {cap(key)}
                  <input
                    type={key === "email" ? "email" : "text"}
                    name={key}
                    required={key === "email"}
                    defaultValue={r?.[key]}
                  />
                </label>
              ))}
            </div>
          )}
          {(invoice || project) && (
            <label>
              Client
              <select
                name="clientId"
                value={clientId || ""}
                required
                onChange={(e) => select(Number(e.target.value))}
              >
                <option value="">Choose client</option>
                {options.data?.clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(task || invoice) && (
            <label>
              Project
              <select
                name="projectId"
                key={clientId}
                required={task}
                defaultValue={r?.projectId || ""}
              >
                <option value="">
                  {task ? "Choose project" : "No project"}
                </option>
                {options.data?.projects
                  .filter((x) => task || x.clientId === clientId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <div className="fields">
            <label>
              Status
              <select name="status" defaultValue={r?.status}>
                {(invoice ? ["Draft", "Sent"] : states[kind]).map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            {(project || task) && (
              <label>
                Priority
                <select name="priority" defaultValue={r?.priority || "Medium"}>
                  {["Low", "Medium", "High", "Urgent"].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
            )}
            {project && (
              <label>
                Start date
                <input type="date" name="start" defaultValue={r?.start || ""} />
              </label>
            )}
            {invoice && (
              <label>
                Issue date
                <input
                  type="date"
                  name="issue"
                  required
                  max={today()}
                  defaultValue={r?.issue || today()}
                />
              </label>
            )}
            {!client && (
              <label>
                Due date
                <input
                  name="due"
                  type="date"
                  required={invoice}
                  defaultValue={r?.due || ""}
                />
              </label>
            )}
            {task && (
              <label>
                Assignee
                <select name="assigneeId" defaultValue={r?.assigneeId || ""}>
                  <option value="">Unassigned</option>
                  {options.data?.accounts.map((a) => (
                    <option value={a.id} key={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {project && (
            <fieldset>
              <legend>Project team</legend>
              {options.data?.accounts.map((a) => (
                <label key={a.id}>
                  <input
                    type="checkbox"
                    name="team"
                    value={a.id}
                    defaultChecked={r?.team.some((x) => x.id === a.id)}
                  />
                  {a.name}
                </label>
              ))}
            </fieldset>
          )}
          {task && (
            <label>
              Labels, separated by commas
              <input
                name="labels"
                defaultValue={r?.labels.map((l) => l.name).join(", ")}
              />
            </label>
          )}
          {invoice && (
            <>
              {items.map((line, i) => (
                <div className="line" key={i}>
                  {(["description", "quantity", "price"] as const).map((k) => (
                    <label key={k}>
                      {cap(k)}
                      <input
                        type={k === "description" ? "text" : "number"}
                        min={k === "quantity" ? 1 : 0}
                        step={k === "price" ? ".01" : "1"}
                        value={line[k]}
                        required
                        onChange={(e) =>
                          lines(
                            items.map((l, j) =>
                              i === j
                                ? {
                                    ...l,
                                    [k]:
                                      k === "description"
                                        ? e.target.value
                                        : Number(e.target.value),
                                  }
                                : l,
                            ),
                          )
                        }
                      />
                    </label>
                  ))}
                  <button
                    title="Remove line"
                    type="button"
                    disabled={items.length === 1}
                    onClick={() => lines(items.filter((_, j) => j !== i))}
                  >
                    <Trash2 />
                  </button>
                </div>
              ))}
              <button
                type="button"
                disabled={items.length >= 50}
                onClick={() =>
                  lines([...items, { description: "", quantity: 1, price: 0 }])
                }
              >
                <Plus />
                Add line
              </button>
              <div className="fields">
                <label>
                  Discount ($)
                  <input
                    type="number"
                    min="0"
                    step=".01"
                    name="discount"
                    defaultValue={r?.discount || 0}
                  />
                </label>
                <label>
                  Tax (%)
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step=".01"
                    name="tax"
                    defaultValue={r?.tax || 0}
                  />
                </label>
              </div>
            </>
          )}
          <label>
            {client ? "Internal notes" : invoice ? "Notes" : "Description"}
            <textarea
              rows={3}
              name="notes"
              defaultValue={r?.notes}
              maxLength={4000}
            />
          </label>
          {save.error && <p role="alert">{save.error.message}</p>}
          <footer>
            <button type="button" onClick={close}>
              Cancel
            </button>
            <button className="primary" disabled={save.isPending}>
              Save
            </button>
          </footer>
        </form>
      )}
    </Modal>
  );
}
