using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;

public record Login(string Email, string Password);
public record Challenge(string? Token);
public record Register(string Name, string Business, string Email, string Password, string Confirm, string? Token);
public record Profile(string Name, string? Current, string? Password);
public record TeamUser(string Email, string Password, string Role, string Name, string Current);
public record RoleChange(string Role, string Current, bool Active = true);
public record Confirmation(string Current, string Confirm);
public record Sender(string Name, string Email, string Address);

public static class Auth
{
    static readonly PasswordHasher<Credential> Hasher = new();
    static readonly string Dummy = Hasher.HashPassword(new Credential(), Guid.NewGuid().ToString());
    public static int Id(this ClaimsPrincipal u) => int.Parse(u.FindFirstValue(ClaimTypes.NameIdentifier)!);
    static string Normalize(string? email) => email?.Trim().ToLowerInvariant() ?? "";
    static bool ValidName(string? s, int max = 80) => !string.IsNullOrWhiteSpace(s) && s.Length <= max;
    public static bool Strong(string? s) => s is { Length: >= 12 and <= 128 } && !string.IsNullOrWhiteSpace(s);
    internal static bool Verify(string? hash, string? password)
    {
        if (hash == "") hash = null;
        if (password is not { Length: > 0 and <= 128 }) return false;
        try { return Hasher.VerifyHashedPassword(new Credential(), hash ?? Dummy, password) != PasswordVerificationResult.Failed && hash != null; }
        catch (FormatException) { return false; }
    }
    public static WorkspaceMembership AddUser(Desk db, string email, string password, string role, string name)
    {
        email = Normalize(email);
        if (!Changes.Email(email) || !Strong(password) || !ValidName(name)) throw new ValidationException("Check your name, email and password (12–128 characters).");
        var identity = new Credential { Email = email };
        identity.Hash = Hasher.HashPassword(identity, password);
        db.Add(identity);
        var m = new WorkspaceMembership { IdentityId = identity.Id, Email = email, Name = name.Trim(), Role = role };
        db.Add(m);
        return m;
    }

    public static async Task Validate(CookieValidatePrincipalContext c)
    {
        var http = c.HttpContext;
        var u = c.Principal!;
        if (http.GetEndpoint()?.Metadata.GetMetadata<Microsoft.AspNetCore.Authorization.IAllowAnonymous>() != null) { c.RejectPrincipal(); return; }
        http.Items["guest"] = u.HasClaim("guest", "1"); var db = http.RequestServices.GetRequiredService<Desk>();
        try
        {
            var guest = u.HasClaim("guest", "1");
            var write = !HttpMethods.IsGet(http.Request.Method);
            await db.Bind(Guid.Parse(u.FindFirstValue("workspace")!), Guid.Parse(u.FindFirstValue("cap")!), write && !guest);
            var id = u.Id();
            db.Member = guest ? Guest() : await db.Accounts.SingleOrDefaultAsync(a => a.Id == id && a.Active) ?? throw new UnauthorizedAccessException();
            if (db.Member.Stamp.ToString() != u.FindFirstValue("stamp") || !u.IsInRole(db.Member.Role)
                || (!guest && db.Member.IdentityId == null && db.Current.Kind != "Demo")
                || db.Current.Expires <= DateTime.UtcNow) throw new UnauthorizedAccessException();
            if (http.Request.Headers.TryGetValue("X-Session", out var sid) && sid != u.FindFirstValue("sid")) throw new UnauthorizedAccessException();
        }
        catch (UnauthorizedAccessException) { c.RejectPrincipal(); }
    }
    static WorkspaceMembership Guest() => new() { Name = "Demo visitor", Role = "Viewer" };
    static async Task Sign(HttpContext c, Desk db, WorkspaceMembership a)
    {
        var w = db.Current;
        var expires = w.Expires ?? DateTime.UtcNow.AddHours(4);
        var principal = new ClaimsPrincipal(new ClaimsIdentity([
            new(ClaimTypes.NameIdentifier,a.Id.ToString()),new(ClaimTypes.Name,a.Name),new(ClaimTypes.Role,a.Role),
            new("permanent",a.IdentityId.HasValue?"yes":"no"),new("stamp",a.Stamp.ToString()),new("guest",a.Id==0?"1":"0"),new("sid",Guid.NewGuid().ToString()),
            new("workspace",w.Id.ToString()),new("cap",w.Capability.ToString())], "desk"));
        await c.SignInAsync("desk", principal, new AuthenticationProperties { IsPersistent = true, ExpiresUtc = expires, AllowRefresh = false });
    }
    static async Task<Credential> Reauth(Desk db, string? password, Protection limits)
    {
        if (db.Member.IdentityId == null) throw new UnauthorizedAccessException();
        var identity = await db.Identities.SingleAsync(x => x.Id == db.Member.IdentityId);
        await limits.Attempt("reauth", identity.Id.ToString(), 10, 900);
        if (!Verify(identity.Hash, password)) throw new ValidationException("Check your current password.");
        return identity;
    }
    static async Task<IResult> Create(HttpContext c, Desk db, Protection limits, Register? input, string? token)
    {
        bool demo = input == null;
        if (!limits.EnrollmentAllowed(input?.Email)) throw new CapacityException();
        await limits.Public(c, demo ? "trial" : "register", token);
        if (input != null && (!ValidName(input.Business, 100) || input.Password != input.Confirm))
            throw new ValidationException("Check the business name and matching passwords.");
        var w = new Workspace
        {
            Id = Guid.NewGuid(),
            Name = demo ? "Forma Studio" : input!.Business.Trim(),
            Kind = demo ? "Demo" : "Permanent",
            Expires = demo ? DateTime.UtcNow.AddHours(limits.Hours) : null
        };
        await db.Database.BeginTransactionAsync();
        var cap = limits.Cap(demo);
        if (!await db.Database.SqlQuery<bool>($"SELECT public.space_available({w.Kind},{cap}) AS \"Value\"").SingleAsync()) throw new CapacityException();
        await db.Bind(w.Id, w.Capability, true, w);
        var member = demo ? new WorkspaceMembership { Name = "Demo owner", Role = "Owner" }
            : AddUser(db, input!.Email, input.Password, "Owner", input.Name);
        if (demo) db.Add(member);
        db.Add(demo ? new Business() : new Business { Name = w.Name, Address = "", Email = member.Email });
        await db.SaveChangesAsync();
        if (demo) await Seed.Populate(db);
        await limits.Check(db);
        await db.Database.CommitTransactionAsync();
        await Sign(c, db, member);
        return Results.Ok();
    }
    public static void AuthRoutes(this WebApplication app, RouteGroupBuilder api)
    {
        var open = app.MapGroup("/api").AllowAnonymous();
        open.MapGet("/config", (Protection p, Mail mail) => p.Settings(mail.Enabled));
        open.MapPost("/register", (Register input, HttpContext c, Desk db, Protection p) => Create(c, db, p, input, input.Token));
        open.MapPost("/trial", (Challenge input, HttpContext c, Desk db, Protection p) => Create(c, db, p, null, input.Token));
        open.MapPost("/login", async Task<IResult> (Login input, Desk db, HttpContext c, Storage store, Protection limits) =>
        {
            var email = Normalize(input.Email);
            await limits.Attempt("login-ip", Protection.Ip(c), 30, 900);
            var key = await limits.Attempt("login", email, 5, 900);
            var login = await store.Lookup(email);
            if (!Verify(login?.Hash, input.Password) || login == null) return Results.Unauthorized();
            await db.Bind(login.Value.Id, login.Value.Key, true);
            var a = await db.Accounts.SingleOrDefaultAsync(x => x.Email == email && x.IdentityId != null && x.Active);
            if (a == null || !await db.Identities.AnyAsync(x => x.Id == a.IdentityId && x.Hash == login.Value.Hash)) return Results.Unauthorized();
            db.Add(new Audit { Actor = a.Name, Action = "Signed in", Kind = "accounts" });
            await db.SaveChangesAsync();
            await limits.Check(db);
            await db.Database.CommitTransactionAsync();
            await limits.Reset(key);
            await Sign(c, db, a);
            return Results.Ok();
        });
        open.MapPost("/demo", async (HttpContext c, Storage store, Protection limits) =>
        {
            await limits.Attempt("guest", Protection.Ip(c), 60, 3600);
            var key = await store.Lookup(null) ?? throw new InvalidOperationException();
            await using var db = store.Open(true);
            await db.Bind(key.Id, key.Key, false);
            await Sign(c, db, Guest());
        });
        open.MapPost("/logout", (HttpContext c) => c.SignOutAsync("desk"));
        static async Task<IResult> Session(Desk db, ClaimsPrincipal u)
        {
            if (u.Identity?.IsAuthenticated != true) return Results.NoContent();
            var a = db.Member;
            var verified = a.IdentityId.HasValue && await db.Identities.AnyAsync(x => x.Id == a.IdentityId && x.Verified);
            return Results.Ok(new
            {
                user = new { a.Id, a.Name, a.Email, a.Role, verified },
                business = await db.Businesses.SingleAsync(),
                workspace = new { db.Current.Id, db.Current.Kind, db.Current.Name, db.Current.Expires },
                session = u.FindFirstValue("sid")
            });
        }
        api.MapGet("/me", Session);
        app.MapGet("/api/session", Session);
        var admin = api.MapGroup("").RequireAuthorization(p => p.RequireRole("Admin", "Owner"));
        var team = admin.MapGroup("").RequireAuthorization("permanent");
        team.MapGet("/accounts", (Desk db) => db.Accounts.OrderBy(x => x.Name).Select(x => new { x.Id, x.Email, x.Name, x.Role, x.Active, login = x.IdentityId != null, pending = db.Identities.Any(i => i.Id == x.IdentityId && i.Hash == "") }).ToListAsync());
        team.MapPost("/accounts", async Task<IResult> (TeamUser input, Desk db, Changes changes, Protection limits, Mail mail) =>
        {
            if (!Allowed(db, input.Role)) return Results.Forbid();
            await limits.TeamCapacity(db);
            await Reauth(db, input.Current, limits);
            var a = AddUser(db, input.Email, mail.Enabled ? Guid.NewGuid().ToString() : input.Password, input.Role, input.Name);
            if (mail.Enabled)
            {
                var identity = db.Identities.Local.Single(i => i.Id == a.IdentityId);
                identity.Hash = "";
                await mail.Issue(db, identity, "invite");
            }
            await changes.Log("accounts", 0, "Registered " + a.Name);
            return Results.Ok();
        });
        team.MapPost("/accounts/{id:int}/invite", async Task<IResult> (int id, Confirmation input, Desk db, Mail mail, Protection limits) =>
        {
            var a = await db.Accounts.SingleOrDefaultAsync(x => x.Id == id && x.Active) ?? throw new KeyNotFoundException();
            if (!Allowed(db, a.Role)) return Results.Forbid();
            await Reauth(db, input.Current, limits);
            var identity = await db.Identities.SingleOrDefaultAsync(x => x.Id == a.IdentityId && x.Hash == "") ?? throw new KeyNotFoundException();
            await mail.Issue(db, identity, "invite");
            return Results.Ok();
        });
        team.MapPut("/accounts/{id:int}", async Task<IResult> (int id, RoleChange data, Desk db, Changes changes, Protection limits) =>
        {
            var a = await db.Accounts.SingleOrDefaultAsync(x => x.Id == id) ?? throw new KeyNotFoundException();
            if (id == db.Member.Id || !Allowed(db, data.Role) || !Allowed(db, a.Role) || a.IdentityId == null) return Results.Forbid();
            await Reauth(db, data.Current, limits);
            a.Role = data.Role; a.Active = data.Active; a.Stamp++;
            if (!a.Active) (await db.Identities.SingleAsync(x => x.Id == a.IdentityId)).Token = null;
            await changes.Log("accounts", id, (a.Active ? "Changed role to " + a.Role + " for " : "Revoked access for ") + a.Name);
            return Results.Ok();
        });
        var owner = team.MapGroup("/workspace").RequireAuthorization(p => p.RequireRole("Owner"));
        owner.MapPost("/transfer/{id:int}", async (int id, Confirmation input, Desk db, Changes changes, Protection limits, HttpContext c) =>
        {
            await Confirm(db, input, limits);
            var next = await db.Accounts.SingleOrDefaultAsync(x => x.Id == id && x.Active && x.IdentityId != null && x.Role != "Owner") ?? throw new KeyNotFoundException();
            if (!await db.Identities.AnyAsync(i => i.Id == next.IdentityId && i.Hash != "")) throw new ValidationException("Wait for the member to accept their invitation.");
            db.Member.Role = "Admin"; db.Member.Stamp++;
            await db.SaveChangesAsync();
            next.Role = "Owner"; next.Stamp++;
            await changes.Log("accounts", id, "Transferred ownership to " + next.Name);
            await c.SignOutAsync("desk");
        });
        owner.MapPost("/delete", async (Confirmation input, Desk db, Protection limits, HttpContext c) =>
        {
            await Confirm(db, input, limits);
            await db.Database.ExecuteSqlRawAsync("SELECT public.drop_own_workspace()");
            await c.SignOutAsync("desk");
        });
        admin.MapPut("/business", async (Sender input, Desk db, Changes changes) =>
        {
            if (!Changes.Email(input.Email) || !ValidName(input.Name, 100) || input.Address?.Length > 300) throw new ValidationException("Check business details.");
            var b = await db.Businesses.SingleAsync();
            db.Current.Name = b.Name = input.Name.Trim(); b.Address = input.Address ?? ""; b.Email = input.Email;
            await changes.Log("accounts", 0, "Updated business details");
        });
        api.MapPut("/profile", async (Profile input, Desk db, HttpContext c, Changes changes, Protection limits) =>
        {
            if (!ValidName(input.Name)) throw new ValidationException("Enter your name.");
            var a = db.Member;
            a.Name = input.Name.Trim();
            if (!string.IsNullOrEmpty(input.Password))
            {
                if (!Strong(input.Password)) throw new ValidationException("Use 12–128 characters.");
                var identity = await Reauth(db, input.Current, limits);
                identity.Hash = Hasher.HashPassword(identity, input.Password);
                identity.Token = null; a.Stamp++;
            }
            await changes.Log("accounts", a.Id, "Updated profile");
            await Sign(c, db, a);
        }).RequireAuthorization("permanent");
    }
    static bool Allowed(Desk db, string role) => role is "Member" or "Viewer" || role == "Admin" && db.Member.Role == "Owner";
    static async Task Confirm(Desk db, Confirmation input, Protection limits)
    {
        if (input.Confirm != db.Current.Name) throw new ValidationException("Type the workspace name to confirm.");
        await Reauth(db, input.Current, limits);
    }
}
