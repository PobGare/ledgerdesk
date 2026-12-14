using System.Security.Cryptography;
using System.Text;
using System.Net.Http.Headers;

public record Recovery(string Email);
public record Redeem(string Email, string Purpose, string Token, string? Password, string? Confirm);

public sealed class Mail(IConfiguration config, IHttpClientFactory clients, Protection limits, IHostEnvironment env)
{
    public bool Enabled => !string.IsNullOrWhiteSpace(config["RESEND_KEY"]) && Changes.Email(config["MAIL_FROM"])
        && Uri.TryCreate(config["PUBLIC_ORIGIN"], UriKind.Absolute, out var origin) && origin.Scheme == "https";

    static string Digest(string purpose, string token) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(purpose + "." + token)));

    public async Task Issue(Desk db, Credential identity, string purpose)
    {
        if (!Enabled) throw new ValidationException("Email delivery is unavailable.");
        await limits.Attempt("mail-address", identity.Email, 3, 3600);
        await limits.Attempt("mail-day", "all", 90, 86400);
        var raw = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        identity.Token = Digest(purpose, raw);
        identity.Until = DateTime.UtcNow.AddMinutes(30);
        await db.SaveChangesAsync();
        var link = config["PUBLIC_ORIGIN"] + "/#purpose=" + purpose + "&email=" + Uri.EscapeDataString(identity.Email) + "&token=" + raw;
        var title = purpose switch { "invite" => "Join a Ledgerdesk workspace", "recover" => "Reset your Ledgerdesk password", _ => "Verify your Ledgerdesk address" };
        var url = env.IsDevelopment() && config["TEST_MAIL"] != null ? config["TEST_MAIL"] : "https://api.resend.com/emails";
        using var request = new HttpRequestMessage(HttpMethod.Post, url);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", config["RESEND_KEY"]);
        request.Content = JsonContent.Create(new
        {
            from = config["MAIL_FROM"],
            to = new[] { identity.Email },
            subject = title,
            text = title + " using this single-use link within 30 minutes. Only continue if you expected this message.\n\n" + link
        });
        try
        {
            using var result = await clients.CreateClient("external").SendAsync(request);
            result.EnsureSuccessStatusCode();
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException)
        { throw new ValidationException("Email delivery was unavailable. Please retry later."); }
    }

    public static void Routes(WebApplication app, RouteGroupBuilder api)
    {
        api.MapPost("/verify", async (Mail mail, Desk db) =>
        {
            var identity = await db.Identities.SingleAsync(i => i.Id == db.Member.IdentityId);
            if (!identity.Verified) await mail.Issue(db, identity, "verify");
        }).RequireAuthorization("permanent");

        // An anonymous request never learns whether the address is registered or verified.
        app.MapPost("/api/recover", async Task<IResult> (Recovery input, HttpContext c, Storage store, Protection p, Mail mail) =>
        {
            if (!mail.Enabled || c.User.Identity?.IsAuthenticated == true) return Results.Forbid();
            await p.Attempt("recovery", Protection.Ip(c), 5, 3600);
            var email = input.Email?.Trim().ToLowerInvariant() ?? "";
            var login = await store.Lookup(email);
            if (login != null)
            {
                await using var db = store.Open();
                await db.Bind(login.Value.Id, login.Value.Key, true);
                var identity = await db.Identities.SingleOrDefaultAsync(i => i.Email == email && i.Verified);
                if (identity != null)
                {
                    try { await mail.Issue(db, identity, "recover"); await db.Database.CommitTransactionAsync(); }
                    catch (Exception e) when (e is ValidationException or Limited) { return Results.Ok(); }
                }
            }
            return Results.Ok();
        });
        app.MapPost("/api/redeem", async (Redeem input, Desk db, Storage store, Mail mail, HttpContext c, Protection p) =>
        {
            await p.Attempt("redeem", Protection.Ip(c), 12, 900);
            var error = new ValidationException("Invalid or expired link. Request a new one.");
            if (!mail.Enabled || input.Token?.Length != 64 || input.Purpose is not ("verify" or "recover" or "invite")) throw error;
            var email = input.Email?.Trim().ToLowerInvariant() ?? "";
            var login = await store.Lookup(email) ?? throw error;
            await db.Bind(login.Id, login.Key, true);
            var identity = await db.Identities.SingleOrDefaultAsync(i => i.Email == email) ?? throw error;
            if (identity.Until is null || identity.Until <= DateTime.UtcNow || identity.Token != Digest(input.Purpose, input.Token)) throw error;
            var member = await db.Accounts.SingleOrDefaultAsync(a => a.IdentityId == identity.Id && a.Active) ?? throw error;
            if (input.Purpose == "verify" && !Auth.Verify(identity.Hash, input.Password)) throw new ValidationException("Confirm your current password.");
            if (input.Purpose != "verify")
            {
                if (input.Purpose == "recover" && !identity.Verified) throw error;
                if (!Auth.Strong(input.Password) || input.Password != input.Confirm) throw new ValidationException("Choose matching passwords of 12–128 characters.");
                identity.Hash = new PasswordHasher<Credential>().HashPassword(identity, input.Password!);
                member.Stamp++;
            }
            identity.Verified = true;
            identity.Token = null;
            identity.Until = null;
            await db.SaveChangesAsync();
            await db.Database.CommitTransactionAsync();
        }).AllowAnonymous();
    }
}
