using Microsoft.EntityFrameworkCore.Infrastructure;
using System.Security.Cryptography;
using System.Xml.Linq;
using Microsoft.AspNetCore.DataProtection.Repositories;
using Npgsql;
using System.Data.Common;
using Microsoft.EntityFrameworkCore.Diagnostics;

// Managed proxies may ignore the startup search_path. Apply it on every
// logical open, including pooled connections and EF migration connections.
sealed class SchemaPath(bool guest) : DbConnectionInterceptor
{
    public static readonly SchemaPath Showcase = new(true), Private = new(false);
    DbCommand SelectSchema(DbConnection connection)
    {
        var command = connection.CreateCommand();
        command.CommandText = guest ? "SET search_path TO showcase,pg_temp" : "SET search_path TO public,pg_temp";
        return command;
    }
    public override void ConnectionOpened(DbConnection connection, ConnectionEndEventData eventData)
    {
        using var command = SelectSchema(connection);
        command.ExecuteNonQuery();
    }
    public override async Task ConnectionOpenedAsync(DbConnection connection, ConnectionEndEventData eventData, CancellationToken cancellationToken = default)
    {
        await using var command = SelectSchema(connection);
        await command.ExecuteNonQueryAsync(cancellationToken);
    }
}

public sealed class Storage(IConfiguration config, IHostEnvironment env) : IXmlRepository
{
    public string Connection(string key, bool guest = false)
    {
        var cs = new NpgsqlConnectionStringBuilder(config[key] ?? throw new InvalidOperationException("Set " + key))
        {
            SearchPath = guest ? "showcase,pg_temp" : "public,pg_temp",
            MaxPoolSize = key == "DATABASE" ? 8 : 4,
            MinPoolSize = 0,
            NoResetOnClose = false,
            Multiplexing = false,
            IncludeErrorDetail = false
        };
        if (!env.IsDevelopment()) cs.SslMode = SslMode.VerifyFull;
        return cs.ToString();
    }
    public Desk Open(bool guest = false, bool migration = false) =>
        new(new DbContextOptionsBuilder<Desk>().UseNpgsql(Connection(migration ? "MIGRATION_DATABASE" : "DATABASE", guest))
            .AddInterceptors(guest ? SchemaPath.Showcase : SchemaPath.Private).Options);

    public NpgsqlConnection AuthDb() => new(Connection("AUTH_DATABASE"));

    public async Task Validate()
    {
        foreach (var (key, role) in new[] { ("DATABASE", "ledger_app"), ("AUTH_DATABASE", "ledger_auth") })
        {
            await using var db = new NpgsqlConnection(Connection(key));
            await db.OpenAsync();
            await using var cmd = new NpgsqlCommand("""
                SELECT current_user=@role AND NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb)
                  AND NOT has_schema_privilege('public','CREATE')
                  AND NOT pg_has_role(current_user,(SELECT relowner FROM pg_class WHERE oid='public."Workspaces"'::regclass),'MEMBER')
                  AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member=pg_roles.oid)
                FROM pg_roles WHERE rolname=current_user
                """, db);
            cmd.Parameters.AddWithValue("role", role);
            if (await cmd.ExecuteScalarAsync() is not true) throw new InvalidOperationException("Unsafe database grants for " + role);
        }
        _ = Key();
    }

    public async Task<(Guid Id, Guid Key, string Hash)?> Lookup(string? email)
    {
        await using var db = AuthDb();
        await db.OpenAsync();
        await using var cmd = new NpgsqlCommand(email == null ? "SELECT wid,cap,'' FROM public.showcase_key()" : "SELECT * FROM public.lookup_login(@email)", db);
        if (email != null) cmd.Parameters.AddWithValue("email", email);
        await using var r = await cmd.ExecuteReaderAsync();
        return await r.ReadAsync() ? (r.GetGuid(0), r.GetGuid(1), r.GetString(2)) : null;
    }

    public async Task Cleanup()
    {
        await using var db = AuthDb();
        await db.OpenAsync();
        await new NpgsqlCommand("SELECT public.reap()", db).ExecuteNonQueryAsync();
    }

    // Encrypt the persisted data-protection XML with a separate deployment secret.
    byte[] Key()
    {
        var key = Convert.FromBase64String(config["KEY_ENCRYPTION"] ?? throw new InvalidOperationException("Set KEY_ENCRYPTION"));
        return key.Length == 32 ? key : throw new InvalidOperationException("Expected 32 key bytes");
    }
    public IReadOnlyCollection<XElement> GetAllElements()
    {
        using var db = AuthDb();
        db.Open();
        using var reader = new NpgsqlCommand("SELECT payload FROM keyring", db).ExecuteReader();
        var list = new List<XElement>();
        using var aes = new AesGcm(Key(), 16);
        while (reader.Read())
        {
            var bytes = Convert.FromBase64String(reader.GetString(0));
            var plain = new byte[bytes.Length - 28];
            aes.Decrypt(bytes[..12], bytes[28..], bytes[12..28], plain);
            list.Add(XElement.Parse(System.Text.Encoding.UTF8.GetString(plain)));
        }
        return list;
    }
    public void StoreElement(XElement element, string friendlyName)
    {
        var plain = System.Text.Encoding.UTF8.GetBytes(element.ToString());
        var data = new byte[28 + plain.Length];
        using var aes = new AesGcm(Key(), 16);
        RandomNumberGenerator.Fill(data.AsSpan(0, 12));
        aes.Encrypt(data.AsSpan(0, 12), plain, data.AsSpan(28), data.AsSpan(12, 16));
        using var db = AuthDb();
        db.Open();
        using var cmd = new NpgsqlCommand("INSERT INTO keyring VALUES (@p)", db);
        cmd.Parameters.AddWithValue("p", Convert.ToBase64String(data));
        cmd.ExecuteNonQuery();
    }

    public async Task Migrate()
    {
        if (config["DATABASE"] != null || config["AUTH_DATABASE"] != null) throw new InvalidOperationException("Run migrations separately");
        foreach (var guest in new[] { true, false })
        {
            await using var db = Open(guest, true);
            await db.Database.OpenConnectionAsync();
            if (guest) await db.Database.ExecuteSqlRawAsync("CREATE SCHEMA IF NOT EXISTS showcase");
            if (await db.Database.SqlQueryRaw<string>("SELECT current_schema()::text AS \"Value\"").SingleAsync() != (guest ? "showcase" : "public"))
                throw new InvalidOperationException("Unexpected migration schema");
            var owner = config["LEGACY_OWNER"] ?? "";
            await db.Database.ExecuteSqlInterpolatedAsync($"SELECT set_config('desk.owner',{owner},false)");
            if (env.IsDevelopment() && config["TEST_INTEGRITY"] == "1")
            {
                await db.GetService<Microsoft.EntityFrameworkCore.Migrations.IMigrator>().MigrateAsync("20261213122000_Integrity");
                continue;
            }
            await db.Database.MigrateAsync();
            if (await db.Database.SqlQueryRaw<int>("SELECT count(*)::int AS \"Value\" FROM \"Workspaces\"").SingleAsync() > 0) continue;
            if (!guest && (!env.IsDevelopment() || config["ADMIN_PASSWORD"] == null)) continue;
            var w = new Workspace { Id = Guid.NewGuid(), Name = "Forma Studio" };
            await db.Bind(w.Id, w.Capability, true, w);
            db.Businesses.Add(new Business());
            if (!guest) Auth.AddUser(db, "admin@example.test", config["ADMIN_PASSWORD"]!, "Owner", "Alex Morgan");
            await db.SaveChangesAsync();
            await Seed.Populate(db);
            await db.Database.CommitTransactionAsync();
        }
    }
}

public sealed class Reaper(Storage store, ILogger<Reaper> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(30));
        do
        {
            try { await store.Cleanup(); }
            catch (Exception e) { log.LogWarning("Deferred cleanup ({Type})", e.GetType().Name); }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }
}
