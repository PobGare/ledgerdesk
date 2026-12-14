using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Npgsql;

public sealed class CapacityException : Exception;
public sealed class Limited(int retry) : Exception { public int Retry => retry; }
public sealed class Protection(Storage store, IConfiguration config, IHostEnvironment env, IHttpClientFactory clients)
{
    int Limit(string key, int fallback) => Math.Max(0, config.GetValue("Limits:" + key, fallback));
    public int Hours => Math.Clamp(config.GetValue("DemoHours", 24), 1, 168);
    public int Cap(bool demo) => demo ? Limit("Demos", 50) : Limit("Permanent", 100);
    public static string Ip(HttpContext c) => c.Connection.RemoteIpAddress?.MapToIPv6().ToString() ?? "unknown";
    bool Skip => env.IsDevelopment() && config["LOCAL_TEST"] == "1" && string.IsNullOrEmpty(config["TURNSTILE_SECRET"]);
    public bool EnrollmentAllowed(string? email)
    {
        if (env.IsDevelopment() || config["PUBLIC_REGISTRATION"] == "1") return true;
        return !string.IsNullOrWhiteSpace(email) &&
            (config["STAGING_EMAILS"] ?? "").Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)
                .Contains(email.Trim(), StringComparer.OrdinalIgnoreCase);
    }
    public bool EnrollmentAllowed(string? email)
    {
        if (env.IsDevelopment() || config["PUBLIC_REGISTRATION"] == "1") return true;
        return !string.IsNullOrWhiteSpace(email) &&
            (config["STAGING_EMAILS"] ?? "").Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)
                .Contains(email.Trim(), StringComparer.OrdinalIgnoreCase);
    }
    public object Settings(bool mail) => new { mail, hours = Hours, siteKey = Skip ? null : config["TURNSTILE_SITE"], enabled = Skip || (Ready && !string.IsNullOrEmpty(config["TURNSTILE_SITE"])) };
    bool Ready => !string.IsNullOrWhiteSpace(config["TURNSTILE_SECRET"]) && !string.IsNullOrWhiteSpace(config["TURNSTILE_HOST"]);

    public async Task<string> Attempt(string kind, string value, int max, int seconds)
    {
        string key = kind + "-" + Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
        await using var conn = store.AuthDb();
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO attempts(bucket,hits,until_at) VALUES (@key,1,now()+@ttl)
            ON CONFLICT(bucket) DO UPDATE SET
             hits=CASE WHEN attempts.until_at<=now() THEN 1 ELSE least(attempts.hits+1,1000000) END,
             until_at=CASE WHEN attempts.until_at<=now() THEN excluded.until_at ELSE attempts.until_at END
            RETURNING hits,ceil(extract(epoch FROM until_at-now()))::int
            """, conn);
        cmd.Parameters.AddWithValue("key", key);
        cmd.Parameters.AddWithValue("ttl", TimeSpan.FromSeconds(seconds));
        await using var r = await cmd.ExecuteReaderAsync();
        await r.ReadAsync();
        if (r.GetInt32(0) > (kind == "token" ? 1 : Limit(kind, max))) throw new Limited(Math.Max(1, r.GetInt32(1)));
        return key;
    }
    public async Task Reset(string key)
    {
        await using var conn = store.AuthDb();
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand("DELETE FROM attempts WHERE bucket=@key", conn);
        cmd.Parameters.AddWithValue("key", key);
        await cmd.ExecuteNonQueryAsync();
    }
    public async Task Public(HttpContext c, string action, string? token)
    {
        await Attempt(action, Ip(c), action == "trial" ? 3 : 5, 3600);
        if (!Skip)
        {
            if (!Ready || string.IsNullOrWhiteSpace(config["TURNSTILE_SITE"])) throw new CapacityException();
            if (token is not { Length: > 0 and <= 2048 }) throw new ValidationException("Complete the security check.");
            await Attempt("token", token, 1, 310);
            var url = env.IsDevelopment() && config["TEST_VERIFY"] != null ? config["TEST_VERIFY"] : "https://challenges.cloudflare.com/turnstile/v0/siteverify";
            try
            {
                using var response = await clients.CreateClient("external").PostAsync(url, new FormUrlEncodedContent(
                    new Dictionary<string, string> { { "secret", config["TURNSTILE_SECRET"]! }, { "response", token } }));
                response.EnsureSuccessStatusCode();
                var data = await response.Content.ReadFromJsonAsync<JsonElement>();
                if (!data.TryGetProperty("success", out var ok) || ok.ValueKind != JsonValueKind.True ||
                    !data.TryGetProperty("action", out var a) || a.GetString() != action ||
                    !data.TryGetProperty("hostname", out var h) || h.GetString() != config["TURNSTILE_HOST"])
                    throw new ValidationException("Security check failed. Please retry.");
            }
            catch (Exception e) when (e is HttpRequestException or TaskCanceledException or JsonException or InvalidOperationException)
            { throw new ValidationException("Security check unavailable. Please retry."); }
        }
        await store.Cleanup();
    }
    public async Task TeamCapacity(Desk db)
    {
        if (await db.Accounts.CountAsync() >= Limit("Workspace:Members", 50)) throw new CapacityException();
    }
    public async Task Check(Desk db)
    {
        bool demo = db.Current.Kind == "Demo";
        int Max(string name, int trial, int regular) => Limit((demo ? "Demo:" : "Workspace:") + name, demo ? trial : regular);
        // One round trip under the same workspace lock as the writes. RLS applies to every subquery.
        var counts = await db.Database.SqlQueryRaw<int[]>("""
            SELECT ARRAY[(SELECT count(*) FROM "Clients"),(SELECT count(*) FROM "Projects"),
             (SELECT count(*) FROM "Tasks"),(SELECT count(*) FROM "Invoices"),(SELECT count(*) FROM "Item"),
             (SELECT count(*) FROM "Payments"),(SELECT count(*) FROM "Label"),(SELECT count(*) FROM "Accounts")]::int[] AS "Value"
            """).SingleAsync();
        int[] caps = [Max("Clients",30,300),Max("Projects",50,500),Max("Tasks",250,2500),Max("Invoices",100,1000),
            Max("Items",1000,5000),Max("Payments",500,4000),Max("Labels",100,500),Max("Members",10,50)];
        Type[] kinds = [typeof(Client), typeof(Project), typeof(Job), typeof(Invoice), typeof(Item), typeof(Payment), typeof(Label), typeof(WorkspaceMembership)];
        if (counts.Where((count, i) => count > caps[i] && db.Added.Contains(kinds[i])).Any()) throw new CapacityException();
        var keep = Max("Logs", 1000, 5000);
        await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM \"Logs\" WHERE \"Id\" IN (SELECT \"Id\" FROM \"Logs\" ORDER BY \"At\" DESC,\"Id\" DESC OFFSET {keep} LIMIT 100)");
    }
}
