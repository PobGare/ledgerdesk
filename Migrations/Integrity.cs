using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
namespace Ledgerdesk.Migrations;

[DbContext(typeof(Desk))]
[Migration("20261213122000_Integrity")]
public sealed class Integrity : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("""
        ALTER TABLE "Projects" ADD CONSTRAINT "ProjectClient" UNIQUE ("Id","ClientId");
        ALTER TABLE "Invoices" ADD CONSTRAINT "MatchingClient" FOREIGN KEY ("ProjectId","ClientId")
            REFERENCES "Projects" ("Id","ClientId") ON DELETE RESTRICT;
        ALTER TABLE "Invoices" ADD CONSTRAINT "ValidAmounts" CHECK (
            "Subtotal" > "Discount" AND "Discount" >= 0 AND "Tax" BETWEEN 0 AND 100
            AND "Total" = round(("Subtotal" - "Discount") * (1 + "Tax" / 100), 2)
            AND "Total" > 0 AND "Paid" BETWEEN 0 AND "Total" AND "Due" >= "Issue"
            AND ("Status" = 'Sent' OR ("Status" IN ('Draft','Void') AND "Paid" = 0)));
        """);

    protected override void Down(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("""
        ALTER TABLE "Invoices" DROP CONSTRAINT "MatchingClient", DROP CONSTRAINT "ValidAmounts";
        ALTER TABLE "Projects" DROP CONSTRAINT "ProjectClient";
        """);
}
