using Microsoft.EntityFrameworkCore.Migrations;

namespace Ledgerdesk.Migrations;

public partial class Tenants : Migration
{
    static string Script(string name)
    {
        using var stream = typeof(Tenants).Assembly.GetManifestResourceStream($"Ledgerdesk.Migrations.{name}.sql")!;
        using var reader = new StreamReader(stream);
        return reader.ReadToEnd();
    }
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql(Script("Tenants"));
        migrationBuilder.Sql("DO $platform$ BEGIN IF current_schema()='public' THEN\n" + Script("Platform") + "\nEND IF; END $platform$;");
    }
    protected override void Down(MigrationBuilder migrationBuilder) => throw new NotSupportedException("Restore a verified backup.");
}
