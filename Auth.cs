using Microsoft.AspNetCore.Authentication;
public record Login(string Email, string Password, string Role = "Member", string Name = "");
public record Profile(string Name, string? Current, string? Password);
public record RoleChange(string Role);
public static class Auth
{
    public static int Id(this ClaimsPrincipal u) => int.Parse(u.FindFirstValue(ClaimTypes.NameIdentifier)!);
    public static Account User(string email, string password, string role, string name)
    {
        var a = new Account { Email = email.ToLowerInvariant(), Name = string.IsNullOrWhiteSpace(name) ? email.Split('@')[0] : name, Role = role };
        a.Hash = new PasswordHasher<Account>().HashPassword(a, password); return a;
    }
    static Task Sign(HttpContext c, Account a, bool demo = false) => c.SignInAsync("desk", new ClaimsPrincipal(new ClaimsIdentity([new(ClaimTypes.NameIdentifier, a.Id.ToString()), new(ClaimTypes.Name, a.Name), new(ClaimTypes.Role, a.Role), new("stamp", a.Stamp.ToString()), new("demo", demo ? "yes" : "no")], "desk")));
    static bool Verify(Account a, string? password) => a.Hash.Length > 0 && password is { Length: > 0 and <= 128 } && new PasswordHasher<Account>().VerifyHashedPassword(a, a.Hash, password) != PasswordVerificationResult.Failed;
    public static void AuthRoutes(this WebApplication app, RouteGroupBuilder api)
    {
        app.MapPost("/api/login", async Task<IResult> (Login input, Desk db, HttpContext c) =>
        {
            if (c.User.HasClaim("demo", "yes")) return Results.Forbid();
            var email = input.Email?.Trim().ToLowerInvariant();
            var a = await db.Accounts.SingleOrDefaultAsync(x => x.Email == email);
            if (a == null || !Verify(a, input.Password)) return Results.Unauthorized();
            db.Add(new Audit { Actor = a.Name, Action = "Signed in", Kind = "accounts" }); await db.SaveChangesAsync();
            await Sign(c, a); return Results.Ok();
        }).RequireRateLimiting("login");
        app.MapPost("/api/demo", (HttpContext c) => Sign(c, new Account { Name = "Demo visitor", Role = "Viewer" }, true));
        api.MapPost("/logout", (HttpContext c) => c.SignOutAsync("desk"));
        static async Task<IResult> Session(Desk db, ClaimsPrincipal u)
        {
            if (u.Identity?.IsAuthenticated != true) return Results.NoContent();
            var user = u.Id() == 0 ? new Account { Name = "Demo visitor", Role = "Viewer" } : await db.Accounts.SingleAsync(x => x.Id == u.Id());
            return Results.Ok(new { user, business = await db.Businesses.SingleAsync() });
        }
        api.MapGet("/me", Session);
        app.MapGet("/api/session", Session);
        var admin = api.MapGroup("").RequireAuthorization(p => p.RequireRole("Admin"));
        admin.MapGet("/accounts", (Desk db) => db.Accounts.OrderBy(x => x.Name).ToListAsync());
        admin.MapPost("/accounts", async (Login input, Desk db, Changes changes) =>
        {
            if (!Changes.Email(input.Email) || input.Password is not { Length: >= 12 and <= 128 } || input.Role is not ("Member" or "Admin" or "Viewer") || input.Name?.Length > 80) throw new ValidationException("Check email, role and password (12–128 characters).");
            var a = User(input.Email.Trim(), input.Password, input.Role, input.Name ?? "");
            db.Add(a); await changes.Log("accounts", 0, "Registered " + a.Name);
        });
        admin.MapPut("/accounts/{id:int}", async (int id, RoleChange data, Desk db, ClaimsPrincipal u, Changes changes) =>
        {
            if (id == u.Id() || data.Role is not ("Member" or "Admin" or "Viewer"))
                throw new ValidationException("Choose another team member and a valid role.");
            var account = await db.Accounts.SingleOrDefaultAsync(x => x.Id == id) ?? throw new KeyNotFoundException();
            account.Role = data.Role;
            account.Stamp++;
            await changes.Log("accounts", id, $"Changed {account.Name} to {data.Role}");
        });
        admin.MapPut("/business", async (Business input, Desk db, Changes changes) =>
        {
            if (!Changes.Email(input.Email) || string.IsNullOrWhiteSpace(input.Name) || input.Name.Length > 100 || input.Address?.Length > 300) throw new ValidationException("Check business details.");
            var b = await db.Businesses.SingleAsync(); b.Name = input.Name; b.Address = input.Address ?? ""; b.Email = input.Email;
            await changes.Log("accounts", 0, "Updated business details");
        });
        api.MapPut("/profile", async (Profile input, Desk db, HttpContext c, Changes changes) =>
        {
            var a = await db.Accounts.SingleAsync(x => x.Id == c.User.Id());
            if (string.IsNullOrWhiteSpace(input.Name) || input.Name.Length > 80) throw new ValidationException("Enter your name.");
            a.Name = input.Name;
            if (!string.IsNullOrEmpty(input.Password))
            {
                if (!Verify(a, input.Current) || input.Password.Length is < 12 or > 128) throw new ValidationException("Check current password and use 12–128 characters.");
                a.Hash = new PasswordHasher<Account>().HashPassword(a, input.Password); a.Stamp++;
            }
            await changes.Log("accounts", a.Id, "Updated profile"); await Sign(c, a);
        }).RequireAuthorization(p => p.RequireRole("Member", "Admin")).RequireRateLimiting("login");
    }
}


