using System.Threading.RateLimiting;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.DataProtection.KeyManagement;
using Npgsql;

var builder = WebApplication.CreateBuilder(args);
var services = builder.Services;
var config = builder.Configuration;
var dev = builder.Environment.IsDevelopment();
var store = new Storage(config, builder.Environment);
if (args.Contains("--migrate")) { await store.Migrate(); return; }
if (!dev && (config.GetValue("ASPNETCORE_FORWARDEDHEADERS_ENABLED", false) || config["MIGRATION_DATABASE"] != null || !Uri.TryCreate(config["PUBLIC_ORIGIN"], UriKind.Absolute, out var origin) || origin.Scheme != "https"))
    throw new InvalidOperationException("Configure HTTPS PUBLIC_ORIGIN and remove migration credentials.");
await store.Validate();
services.AddSingleton(store);
services.AddSingleton<Protection>();
services.AddSingleton<Mail>();
services.AddHttpClient("external", c => c.Timeout = TimeSpan.FromSeconds(8));
services.AddHostedService<Reaper>();
services.AddHttpContextAccessor();
services.AddScoped(sp => store.Open(sp.GetRequiredService<IHttpContextAccessor>().HttpContext?.Items["guest"] is true));
services.AddScoped<Changes>();
services.AddDataProtection().SetApplicationName("Ledgerdesk.Workspaces");
services.Configure<KeyManagementOptions>(o => o.XmlRepository = store);
builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = 65536);
services.AddAuthentication("desk").AddCookie("desk", o =>
{
    o.Cookie.Name = dev ? "ledgerdesk.v3" : "__Host-ledgerdesk.v3";
    o.Cookie.HttpOnly = true;
    o.Cookie.SameSite = SameSiteMode.Strict;
    o.Cookie.SecurePolicy = dev ? CookieSecurePolicy.SameAsRequest : CookieSecurePolicy.Always;
    o.ExpireTimeSpan = TimeSpan.FromHours(4);
    o.SlidingExpiration = false;
    o.Events.OnValidatePrincipal = Auth.Validate;
    o.Events.OnRedirectToLogin = c => { c.Response.StatusCode = 401; return Task.CompletedTask; };
    o.Events.OnRedirectToAccessDenied = c => { c.Response.StatusCode = 403; return Task.CompletedTask; };
});
services.AddAuthorization(o => o.AddPolicy("permanent", p => p.RequireClaim("permanent", "yes")));
services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = 429;
    o.OnRejected = (ctx, ct) =>
    {
        ctx.HttpContext.Response.Headers.RetryAfter = ctx.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retry) ? Math.Ceiling(retry.TotalSeconds).ToString() : "5";
        return ValueTask.CompletedTask;
    };
    o.GlobalLimiter = PartitionedRateLimiter.CreateChained(
        PartitionedRateLimiter.Create<HttpContext, string>(_ => RateLimitPartition.GetConcurrencyLimiter("all", _ => new() { PermitLimit = config.GetValue("Limits:Concurrent", 24) })),
        PartitionedRateLimiter.Create<HttpContext, string>(c =>
        {
            var read = HttpMethods.IsGet(c.Request.Method);
            var expensive = c.Request.Path.StartsWithSegments("/api/overview");
            var key = expensive ? "Reports" : read ? "Reads" : "Writes";
            var partition = c.User.FindFirstValue("workspace") ?? Protection.Ip(c);
            return RateLimitPartition.GetFixedWindowLimiter(key + partition, _ => new() { PermitLimit = config.GetValue("Limits:" + key, expensive ? 60 : read ? 360 : 100), Window = TimeSpan.FromMinutes(1) });
        }));
});
var app = builder.Build();
var visitorKey = config["VISITOR_KEY"];
if ((!dev || visitorKey != null) && (visitorKey is not { Length: 64 } || !visitorKey.All(char.IsAsciiHexDigit)))
    throw new InvalidOperationException("Configure the visitor verification key.");
app.Use(async (c, next) =>
{
    c.Response.Headers.ContentSecurityPolicy = "default-src 'self'; connect-src 'self' https://ledgerdesk-visitor.9poblox.workers.dev https://challenges.cloudflare.com; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
    c.Response.Headers.XContentTypeOptions = "nosniff";
    c.Response.Headers["Referrer-Policy"] = "no-referrer";
    if (!c.Request.Path.StartsWithSegments("/api")) { await next(); return; }
    c.Response.Headers.CacheControl = "no-store";
    if (!HttpMethods.IsGet(c.Request.Method))
    {
        var expected = dev ? $"{c.Request.Scheme}://{c.Request.Host}" : config["PUBLIC_ORIGIN"];
        var headers = c.Request.Headers;
        if (headers["X-Desk"] != "1" || (c.Request.Method != "DELETE" && !c.Request.HasJsonContentType())) { c.Response.StatusCode = 400; return; }
        if ((headers.ContainsKey("Origin") && headers.Origin != expected) || headers["Sec-Fetch-Site"] == "cross-site") { c.Response.StatusCode = 403; return; }
        if (visitorKey != null && c.Request.Path.Value!.TrimEnd('/').ToLowerInvariant() is
            "/api/register" or "/api/trial" or "/api/demo" or "/api/login" or "/api/recover" or "/api/redeem")
        {
            var visitor = Visitor.Verify(headers["X-Visitor"].ToString(), visitorKey, DateTimeOffset.UtcNow.ToUnixTimeSeconds());
            if (visitor == null) { c.Response.StatusCode = 403; return; }
            c.Items["visitor"] = visitor;
        }
    }
    try { await next(); }
    catch (Exception ex) when (!c.Response.HasStarted)
    {
        c.Response.Headers.Remove("Set-Cookie");
        if (ex is PostgresException { SqlState: "P0429" }) c.Response.Headers.RetryAfter = "60";
        if (ex is Limited l) c.Response.Headers.RetryAfter = l.Retry.ToString();
        var (code, detail) = ex switch
        {
            Limited or PostgresException { SqlState: "P0429" } => (429, "Too many requests. Please wait and retry."),
            CapacityException => (409, "Capacity reached. Existing accounts and the read-only demo remain available."),
            DbUpdateException or PostgresException { SqlState: "23514" or "23503" or "23505" or "40001" or "42501" } => (409, "Unable to save. Check for duplicate, linked or stale records."),
            ValidationException => (400, ex.Message),
            BadHttpRequestException b => (b.StatusCode, "Check your request."),
            KeyNotFoundException => (404, "Record not found."),
            UnauthorizedAccessException => (401, "Session expired."),
            NpgsqlException => (503, "Workspace unavailable. Please retry."),
            _ => (500, "Unable to process your request.")
        };
        if (code >= 500) app.Logger.LogError("Request failed {Type} {State} {Stack}", ex.GetType().Name, (ex as PostgresException)?.SqlState, ex.StackTrace);
        await Results.Problem(statusCode: code, detail: detail).ExecuteAsync(c);
    }
});
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseRouting();
app.UseAuthentication();
app.UseRateLimiter();
app.UseAuthorization();
app.MapGet("/health", () => Results.Ok());
app.MapGet("/swagger/{**path}", () => Results.NotFound());
var api = app.MapGroup("/api").RequireAuthorization();
api.AddEndpointFilter(async (context, next) =>
{
    var c = context.HttpContext;
    var db = c.RequestServices.GetRequiredService<Desk>();
    var result = await next(context);
    if (result is IStatusCodeHttpResult { StatusCode: >= 400 } or Microsoft.AspNetCore.Http.HttpResults.ForbidHttpResult) return result;
    if (!HttpMethods.IsGet(c.Request.Method) && c.Request.Path != "/api/workspace/delete")
        await c.RequestServices.GetRequiredService<Protection>().Check(db);
    if (db.Current.Expires <= DateTime.UtcNow) throw new UnauthorizedAccessException();
    await db.Database.CommitTransactionAsync();
    return result;
});
app.AuthRoutes(api);
Mail.Routes(app, api);
api.ReadRoutes();
api.WriteRoutes();
app.MapFallbackToFile("index.html");
app.Run();
