global using Microsoft.EntityFrameworkCore;
global using System.ComponentModel.DataAnnotations;
global using System.Security.Claims;
global using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore.Design;
public class Factory : IDesignTimeDbContextFactory<Desk>
{
    public Desk CreateDbContext(string[] args) => new(new DbContextOptionsBuilder<Desk>().UseNpgsql("Host=localhost").Options);
}
public class Desk(DbContextOptions<Desk> options) : DbContext(options)
{
    public DbSet<Account> Accounts => Set<Account>();
    public DbSet<Audit> Logs => Set<Audit>();
    public DbSet<Client> Clients => Set<Client>();
    public DbSet<Project> Projects => Set<Project>();
    public DbSet<Job> Tasks => Set<Job>();
    public DbSet<Invoice> Invoices => Set<Invoice>();
    public DbSet<Payment> Payments => Set<Payment>();
    public DbSet<Business> Businesses => Set<Business>();
    protected override void OnModelCreating(ModelBuilder m)
    {
        m.Entity<Account>().HasIndex(x => x.Email).IsUnique();
        m.Entity<Invoice>().HasIndex(x => x.Name).IsUnique();
        m.Entity<Invoice>().HasIndex(x => x.Issue);
        m.Entity<Payment>().HasIndex(x => x.At);
        m.Entity<Job>().HasIndex(x => new { x.Status, x.Position });
        m.Entity<Audit>().HasIndex(x => new { x.Kind, x.RecordId });
        m.Entity<Project>().HasMany(x => x.Team).WithMany();
        m.Entity<Job>().HasMany(x => x.Labels).WithMany();
        m.Entity<Label>().HasIndex(x => x.Name).IsUnique();
        m.Entity<Payment>().ToTable(t => t.HasCheckConstraint("positive", "\"Amount\" > 0"));
        m.Entity<Item>().ToTable(t => t.HasCheckConstraint("valid_line", "\"Quantity\" > 0 AND \"Price\" >= 0"));
        foreach (var entity in m.Model.GetEntityTypes())
        {
            foreach (var f in entity.GetForeignKeys()) if (entity.ClrType != typeof(Item) && entity.ClrType != typeof(Dictionary<string, object>)) f.DeleteBehavior = DeleteBehavior.Restrict;
            foreach (var p in entity.GetProperties().Where(x => x.ClrType == typeof(decimal))) { p.SetPrecision(18); p.SetScale(2); }
        }
    }
    public override Task<int> SaveChangesAsync(CancellationToken ct = default)
    {
        foreach (var e in ChangeTracker.Entries<Record>().Where(e => e.State == EntityState.Modified)) { e.Entity.Version++; e.Entity.Updated = DateTime.UtcNow; }
        return base.SaveChangesAsync(ct);
    }
}
