global using Microsoft.EntityFrameworkCore;
global using System.ComponentModel.DataAnnotations;
global using System.Security.Claims;
global using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore.Design;

public class Factory : IDesignTimeDbContextFactory<Desk>
{
    public Desk CreateDbContext(string[] args) => new(new DbContextOptionsBuilder<Desk>().UseNpgsql("Host=localhost").Options);
}

public class ProjectMember { public int ProjectId { get; set; } public int TeamId { get; set; } }
public class JobLabel { public int JobId { get; set; } public int LabelsId { get; set; } }

public class Desk(DbContextOptions<Desk> options) : DbContext(options)
{
    internal HashSet<Type> Added { get; } = [];
    public Guid Tenant { get; private set; }
    public Workspace Current { get; private set; } = null!;
    public WorkspaceMembership Member { get; set; } = null!;
    public DbSet<Workspace> Workspaces => Set<Workspace>();
    public DbSet<Credential> Identities => Set<Credential>();
    public DbSet<WorkspaceMembership> Accounts => Set<WorkspaceMembership>();
    public DbSet<Audit> Logs => Set<Audit>();
    public DbSet<Client> Clients => Set<Client>();
    public DbSet<Project> Projects => Set<Project>();
    public DbSet<Job> Tasks => Set<Job>();
    public DbSet<Invoice> Invoices => Set<Invoice>();
    public DbSet<Payment> Payments => Set<Payment>();
    public DbSet<Business> Businesses => Set<Business>();

    public async Task Bind(Guid id, Guid capability, bool write, Workspace? creating = null)
    {
        if (id == Guid.Empty || capability == Guid.Empty || Tenant != Guid.Empty) throw new UnauthorizedAccessException();
        if (Database.CurrentTransaction == null) await Database.BeginTransactionAsync();
        Tenant = id;
        await Database.ExecuteSqlInterpolatedAsync($"SELECT set_config('desk.cap', {capability.ToString()}, true)");
        // All writers take this lock before loading versions, assignments or quotas.
        if (write) await Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({id.ToString()}, 0))");
        else await Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock_shared(hashtextextended({id.ToString()}, 0))");
        if (creating != null)
        {
            Current = creating;
            Workspaces.Add(creating);
            await SaveChangesAsync();
        }
        else Current = await Workspaces.SingleOrDefaultAsync(x => x.Active && (x.Expires == null || x.Expires > DateTime.UtcNow)) ?? throw new UnauthorizedAccessException();
    }

    void Scope<T>(ModelBuilder m) where T : class
    {
        m.Entity<T>().Property<Guid>("WorkspaceId").IsConcurrencyToken();
        m.Entity<T>().HasQueryFilter(x => Tenant != Guid.Empty && EF.Property<Guid>(x, "WorkspaceId") == Tenant);
    }
    protected override void OnModelCreating(ModelBuilder m)
    {
        m.Entity<Workspace>().HasQueryFilter(w => Tenant != Guid.Empty && w.Id == Tenant);
        Scope<Credential>(m); Scope<WorkspaceMembership>(m); Scope<Audit>(m); Scope<Business>(m);
        Scope<Client>(m); Scope<Project>(m); Scope<Job>(m); Scope<Invoice>(m); Scope<Item>(m);
        Scope<Payment>(m); Scope<Label>(m); Scope<ProjectMember>(m); Scope<JobLabel>(m);
        m.Entity<WorkspaceMembership>().HasOne<Credential>().WithMany().HasForeignKey(a => a.IdentityId); m.Entity<Credential>().HasIndex(x => x.Email).IsUnique();
        m.Entity<Invoice>().HasIndex("WorkspaceId", "Name").IsUnique();
        m.Entity<Label>().HasIndex("WorkspaceId", "Name").IsUnique();
        m.Entity<Project>().HasMany(x => x.Team).WithMany().UsingEntity<ProjectMember>(
            a => a.HasOne<WorkspaceMembership>().WithMany().HasForeignKey(x => x.TeamId),
            p => p.HasOne<Project>().WithMany().HasForeignKey(x => x.ProjectId),
            j => j.ToTable("AccountProject").HasKey(x => new { x.ProjectId, x.TeamId }));
        m.Entity<Job>().HasMany(x => x.Labels).WithMany().UsingEntity<JobLabel>(
            l => l.HasOne<Label>().WithMany().HasForeignKey(x => x.LabelsId),
            t => t.HasOne<Job>().WithMany().HasForeignKey(x => x.JobId),
            j => j.ToTable("JobLabel").HasKey(x => new { x.JobId, x.LabelsId }));
        m.Entity<Payment>().HasKey("WorkspaceId", "Id");
        m.Entity<Payment>().ToTable(t => t.HasCheckConstraint("positive", "\"Amount\" > 0"));
        m.Entity<Item>().ToTable(t => t.HasCheckConstraint("valid_line", "\"Quantity\" > 0 AND \"Price\" >= 0"));
        foreach (var entity in m.Model.GetEntityTypes())
        {
            foreach (var f in entity.GetForeignKeys())
                if (entity.ClrType != typeof(Item) && entity.ClrType != typeof(ProjectMember) && entity.ClrType != typeof(JobLabel)) f.DeleteBehavior = DeleteBehavior.Restrict;
            foreach (var p in entity.GetProperties().Where(x => x.ClrType == typeof(decimal))) { p.SetPrecision(18); p.SetScale(2); }
        }
    }

    public override int SaveChanges(bool accept) => throw new NotSupportedException("Use transactional async writes");
    public override Task<int> SaveChangesAsync(bool accept, CancellationToken ct = default)
    {
        if (Tenant == Guid.Empty || Database.CurrentTransaction == null) throw new UnauthorizedAccessException();
        foreach (var e in ChangeTracker.Entries().Where(e => e.State is EntityState.Added or EntityState.Modified or EntityState.Deleted))
        {
            if (e.Entity is Workspace w)
            {
                if (w.Id != Tenant) throw new UnauthorizedAccessException();
                continue;
            }
            var owner = e.Property("WorkspaceId");
            if (e.State == EntityState.Added) { owner.CurrentValue = Tenant; Added.Add(e.Metadata.ClrType); }
            else if (owner.IsModified || !Tenant.Equals(owner.OriginalValue) || !Tenant.Equals(owner.CurrentValue)) throw new UnauthorizedAccessException();
            if (e.Entity is Record r && e.State == EntityState.Modified) { r.Version++; r.Updated = DateTime.UtcNow; }
        }
        return base.SaveChangesAsync(accept, ct);
    }
}
