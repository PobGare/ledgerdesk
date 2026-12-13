using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.RateLimiting;
using Npgsql;

var builder = WebApplication.CreateBuilder(args);
var services = builder.Services;
string Connection(bool demo) => new NpgsqlConnectionStringBuilder(builder.Configuration["DATABASE"] ?? throw new Exception("Set DATABASE")) { SearchPath = demo ? "showcase" : "public" }.ToString();
Desk Open(bool demo) => new(new DbContextOptionsBuilder<Desk>().UseNpgsql(Connection(demo)).Options);
services.AddHttpContextAccessor();
services.AddScoped(sp => Open(sp.GetRequiredService<IHttpContextAccessor>().HttpContext?.User.HasClaim("demo", "yes") == true));
services.AddScoped<Changes>();
services.AddAuthentication("desk").AddCookie("desk", o =>
{
    o.Cookie.Name = "ledgerdesk.v2";
    o.Cookie.SameSite = SameSiteMode.Strict;
    o.Cookie.SecurePolicy = builder.Environment.IsDevelopment() ? CookieSecurePolicy.SameAsRequest : CookieSecurePolicy.Always;
    o.ExpireTimeSpan = TimeSpan.FromHours(4);
    o.SlidingExpiration = false;
    o.Events.OnValidatePrincipal = async c =>
    {
        var u = c.Principal!;
        if (u.HasClaim("demo", "yes")) return;
        var id = u.Id(); var stamp = u.FindFirstValue("stamp");
        await using var db = Open(false);
        if (!await db.Accounts.AnyAsync(a => a.Id == id && a.Stamp.ToString() == stamp && a.Role == u.FindFirstValue(ClaimTypes.Role))) c.RejectPrincipal();
    };
    o.Events.OnRedirectToLogin = c => { c.Response.StatusCode = 401; return Task.CompletedTask; };
    o.Events.OnRedirectToAccessDenied = c => { c.Response.StatusCode = 403; return Task.CompletedTask; };
});
services.AddAuthorization();
services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = 429;
    o.AddFixedWindowLimiter("login", x => { x.Window = TimeSpan.FromMinutes(1); x.PermitLimit = 30; });
});
services.AddProblemDetails();
services.AddEndpointsApiExplorer();
services.AddSwaggerGen();
var app = builder.Build();
await using (var db = Open(false))
{
    await db.Database.ExecuteSqlRawAsync("CREATE SCHEMA IF NOT EXISTS showcase");
    await Seed.Initialize(db, builder.Configuration["ADMIN_PASSWORD"], false);
}
await using (var db = Open(true)) await Seed.Initialize(db, null, true);
app.UseExceptionHandler();
app.UseStatusCodePages();
app.Use(async (c, next) =>
{
    c.Response.Headers.ContentSecurityPolicy = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
    c.Response.Headers.XContentTypeOptions = "nosniff";
    c.Response.Headers["Referrer-Policy"] = "no-referrer";
    if (c.Request.Path.StartsWithSegments("/api"))
    {
        c.Response.Headers.CacheControl = "no-store";
        if (!HttpMethods.IsGet(c.Request.Method) && c.Request.Headers["X-Desk"] != "1") { c.Response.StatusCode = 400; return; }
    }
    try { await next(); }
    catch (DbUpdateException) { await Results.Problem(statusCode: 409, detail: "Duplicate, linked or stale record. Refresh and retry.").ExecuteAsync(c); }
    catch (ValidationException ex) { await Results.Problem(statusCode: 400, detail: ex.Message).ExecuteAsync(c); }
    catch (KeyNotFoundException) { await Results.NotFound().ExecuteAsync(c); }
});
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();
app.MapSwagger().RequireAuthorization(p => p.RequireRole("Admin"));
app.MapGet("/health", () => Results.Ok());
var api = app.MapGroup("/api").RequireAuthorization();
app.AuthRoutes(api);
api.ReadRoutes();
api.WriteRoutes();
app.MapFallbackToFile("index.html");
app.Run();
