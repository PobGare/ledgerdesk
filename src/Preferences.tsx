import { useState } from "react";
import {
  Panel,
  Modal,
  switchSession,
  api,
  Avatar,
  useDesk,
  useSave,
  useData,
  State,
  type Person,
} from "./core";
export default function Preferences() {
  const { user, workspace, business, theme, change } = useDesk(),
    owner = user.role === "Owner",
    admin = owner || user.role === "Admin",
    permanent = !!user.id && workspace.kind === "Permanent",
    save = useSave();

  const delivery = useData<{ mail: boolean }>("config", permanent);
  const [verification, message] = useState("");
  function submit(path: string) {
    return (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const form = e.currentTarget;
      save.mutate([path, Object.fromEntries(new FormData(form)), "PUT"], {
        onSuccess: () => {
          form
            .querySelectorAll<HTMLInputElement>("input[type=password]")
            .forEach((i) => (i.value = ""));
        },
      });
    };
  }
  const button = (
    <button className="primary" disabled={save.isPending}>
      Save
    </button>
  );
  return (
    <>
      {save.error && <p role="alert">{save.error.message}</p>}
      <section className="split equal">
        <Panel title="Profile">
          <small>{workspace.name}</small>
          <div className="row">
            <Avatar name={user.name} />
            <span>
              {user.name}
              <small>
                {user.email && user.email + " · "}
                {user.role}
              </small>
            </span>
          </div>
          {permanent && (
            <p>
              {user.verified ? (
                "Email verified"
              ) : delivery.data?.mail ? (
                <button
                  className="text"
                  disabled={!!verification}
                  onClick={async () => {
                    try {
                      await api("verify", {});
                      message("Check your inbox for the verification link.");
                    } catch (e) {
                      message((e as Error).message);
                    }
                  }}
                >
                  {verification || "Send verification email"}
                </button>
              ) : (
                "Email unverified · Password recovery unavailable"
              )}
            </p>
          )}
          {permanent && (
            <form onSubmit={submit("profile")}>
              <label>
                Display name
                <input name="name" required defaultValue={user.name} />
              </label>
              <label>
                Current password
                <input
                  type="password"
                  name="current"
                  autoComplete="current-password"
                />
              </label>
              <label>
                New password
                <input
                  type="password"
                  name="password"
                  minLength={12}
                  autoComplete="new-password"
                  placeholder="Leave blank to keep password"
                />
              </label>
              {button}
            </form>
          )}
        </Panel>
        <Panel title="Appearance">
          <form>
            <label>
              Theme
              <select value={theme} onChange={(e) => change(e.target.value)}>
                <option value="dark">Dark</option>
                <option value="light">Light</option>
                <option value="system">System</option>
              </select>
            </label>
            <label>
              Date format
              <select
                defaultValue={localStorage.dateFormat || "en-US"}
                onChange={(e) => {
                  localStorage.dateFormat = e.target.value;
                  location.reload();
                }}
              >
                <option value="en-US">Dec 13, 2026</option>
                <option value="en-GB">13 Dec 2026</option>
              </select>
            </label>
          </form>
        </Panel>
        {admin && (
          <>
            <Panel title="Invoice business details">
              <form onSubmit={submit("business")}>
                {(["name", "address", "email"] as const).map((k) => (
                  <label key={k}>
                    {k}
                    <input
                      name={k}
                      type={k === "email" ? "email" : "text"}
                      required
                      defaultValue={business[k]}
                    />
                  </label>
                ))}
                {button}
              </form>
            </Panel>
            {permanent && <Team owner={owner} mail={!!delivery.data?.mail} />}
          </>
        )}
      </section>
    </>
  );
}

function Team({ owner, mail }: { owner: boolean; mail: boolean }) {
  const { user, workspace } = useDesk();
  const team = useData<Person[]>("accounts");
  const [target, set] = useState<Person>();
  const [action, choose] = useState("");
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  function open(name: string, person?: Person) {
    choose(name);
    set(person);
    fail("");
  }
  const create = action === "Register account",
    role = action === "Change role",
    transfer = action === "Transfer ownership",
    deletion = action === "Delete workspace";
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = Object.fromEntries(new FormData(e.currentTarget));
    wait(true);
    fail("");
    try {
      if (action === "Resend invitation") {
        await api("accounts/" + target!.id + "/invite", data);
        open("");
        return;
      }
      if (transfer || deletion) {
        await api(
          deletion ? "workspace/delete" : "workspace/transfer/" + target!.id,
          data,
        );
        switchSession();
        return;
      }
      await api(
        create ? "accounts" : "accounts/" + target!.id,
        create
          ? data
          : {
              role: target!.role,
              ...data,
              active: role ? target!.active : !target!.active,
            },
        create ? "POST" : "PUT",
      );
      await team.refetch();
      open("");
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <Panel title="Team">
        {team.data ? (
          team.data.map((a) => (
            <div key={a.id} className="row team">
              <Avatar name={a.name} />
              <span>
                {a.name}
                <small>
                  {a.login ? a.email : "Fictional assignee"} ·{" "}
                  {a.active ? a.role : "Revoked"}
                </small>
              </span>
              {a.id !== user.id &&
                a.login &&
                a.role !== "Owner" &&
                (owner || a.role !== "Admin") && (
                  <details>
                    <summary>Manage</summary>
                    <button onClick={() => open("Change role", a)}>
                      Change role
                    </button>
                    <button
                      onClick={() =>
                        open(a.active ? "Revoke access" : "Restore access", a)
                      }
                    >
                      {a.active ? "Revoke access" : "Restore access"}
                    </button>
                    {a.pending && mail && a.active && (
                      <button onClick={() => open("Resend invitation", a)}>
                        Resend invitation
                      </button>
                    )}
                    {owner && !a.pending && a.active && (
                      <button onClick={() => open("Transfer ownership", a)}>
                        Transfer ownership
                      </button>
                    )}
                  </details>
                )}
            </div>
          ))
        ) : (
          <State error={team.error} />
        )}
        <footer>
          <button className="outline" onClick={() => open("Register account")}>
            Register account
          </button>
        </footer>
      </Panel>
      {owner && (
        <Panel title="Workspace ownership">
          <p>
            Transfer ownership from a team member’s Manage menu. Deleting this
            workspace permanently removes all records and team logins.
          </p>
          <button
            className="outline danger"
            onClick={() => open("Delete workspace")}
          >
            Delete workspace
          </button>
        </Panel>
      )}
      {action && (
        <Modal
          title={action}
          close={() => {
            if (!busy) open("");
          }}
        >
          <form onSubmit={submit}>
            {target && (
              <p>
                {target.name} · {target.email}
              </p>
            )}
            {create && (
              <>
                <small>
                  {mail
                    ? "The recipient must verify this email address and set their own password within 30 minutes."
                    : "Create a separate login for this workspace. Share the initial password privately and ask the member to change it. No email is sent."}
                </small>
                <label>
                  Full name
                  <input name="name" required maxLength={80} />
                </label>
                <label>
                  Login email
                  <input name="email" type="email" required maxLength={160} />
                </label>
                {!mail && (
                  <label>
                    Initial password
                    <input
                      name="password"
                      type="password"
                      minLength={12}
                      maxLength={128}
                      autoComplete="new-password"
                      required
                    />
                  </label>
                )}
              </>
            )}
            {(role || create) && (
              <label>
                Role
                <select name="role" defaultValue={target?.role || "Member"}>
                  <option>Member</option>
                  <option>Viewer</option>
                  {owner && <option>Admin</option>}
                </select>
              </label>
            )}
            {(transfer || deletion) && (
              <>
                <p>
                  {transfer
                    ? "You will become an Admin and both accounts will be signed out."
                    : "All records and accounts will be permanently deleted. This cannot be undone."}
                </p>
                <label>
                  Type {workspace.name} to confirm
                  <input name="confirm" required autoComplete="off" />
                </label>
              </>
            )}
            <label>
              Your current password
              <input
                name="current"
                type="password"
                required
                autoComplete="current-password"
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <button className="primary" disabled={busy}>
              Confirm {action.toLowerCase()}
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
