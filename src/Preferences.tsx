import {
  Panel,
  Avatar,
  useDesk,
  useSave,
  useData,
  State,
  type Person,
} from "./core";
export default function Preferences() {
  const { user, business, theme, change } = useDesk(),
    admin = user.role === "Admin",
    save = useSave();
  const team = useData<Person[]>("accounts", admin);
  function submit(path: string) {
    return (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const form = e.currentTarget;
      save.mutate(
        [
          path,
          Object.fromEntries(new FormData(form)),
          path === "accounts" ? "POST" : "PUT",
        ],
        {
          onSuccess: () => {
            if (path === "accounts") form.reset();
            form
              .querySelectorAll<HTMLInputElement>("input[type=password]")
              .forEach((i) => (i.value = ""));
          },
        },
      );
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
          <div className="row">
            <Avatar name={user.name} />
            <span>
              {user.name}
              <small>
                {user.email && user.email + " · "}{user.role}
              </small>
            </span>
          </div>
          {user.role !== "Viewer" && (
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
            <Panel title="Team">
              {team.data ? (
                team.data.map((a) => (
                  <div className="row" key={a.id}>
                    <Avatar name={a.name} />
                    <span>
                      {a.name}
                      <small>{a.email}</small>
                    </span>
                    {a.id === user.id ? (
                      a.role
                    ) : (
                      <select
                        aria-label={"Role for " + a.name}
                        value={a.role}
                        disabled={save.isPending}
                        onChange={(e) =>
                          save.mutate([
                            "accounts/" + a.id,
                            { role: e.target.value },
                            "PUT",
                          ])
                        }
                      >
                        <option>Admin</option>
                        <option>Member</option>
                        <option>Viewer</option>
                      </select>
                    )}
                  </div>
                ))
              ) : (
                <State error={team.error} />
              )}
              <h3>Register account</h3>
              <form onSubmit={submit("accounts")}>
                <label>
                  Name
                  <input name="name" required />
                </label>
                <label>
                  Email
                  <input type="email" name="email" required />
                </label>
                <label>
                  Password
                  <input
                    type="password"
                    name="password"
                    minLength={12}
                    required
                    autoComplete="new-password"
                  />
                </label>
                <label>
                  Role
                  <select name="role">
                    <option>Member</option>
                    <option>Viewer</option>
                    <option>Admin</option>
                  </select>
                </label>
                {button}
              </form>
            </Panel>
          </>
        )}
      </section>
    </>
  );
}
