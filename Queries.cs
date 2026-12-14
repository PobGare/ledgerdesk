public class Row
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string Status { get; set; } = "";
    public string Parent { get; set; } = "";
    public int ParentId { get; set; }
    public int? ProjectId { get; set; }
    public DateOnly? Due { get; set; }
    public DateTime Created { get; set; }
    public int Version { get; set; }
    public int Done { get; set; }
    public int Count { get; set; }
    public string Priority { get; set; } = "";
    public decimal Total { get; set; }
    public decimal Paid { get; set; }
    public long Position { get; set; }
    public string? Assignee { get; set; }
    public string[] Labels { get; set; } = [];
}
public static class Queries
{
    public static DateOnly Today => DateOnly.FromDateTime(DateTime.UtcNow);
    static IQueryable<Row> Rows(this Desk db, string kind)
    {
        var today = Today;
        return kind switch
        {
            "clients" => db.Clients.Select(c => new Row { Id = c.Id, Name = c.Name, Status = c.Status, Parent = c.Email, Created = c.Created, Version = c.Version, Count = db.Projects.Count(x => x.ClientId == c.Id) }),
            "projects" => db.Projects.Select(p => new Row { Id = p.Id, Name = p.Name, Status = p.Status, Parent = p.Client.Name, ParentId = p.ClientId, Due = p.Due, Created = p.Created, Version = p.Version, Priority = p.Priority, Done = db.Tasks.Count(t => t.ProjectId == p.Id && t.Status == "Completed"), Count = db.Tasks.Count(t => t.ProjectId == p.Id) }),
            "tasks" => db.Tasks.Select(t => new Row { Id = t.Id, Name = t.Name, Status = t.Status, Parent = t.Project.Name, ParentId = t.ProjectId, Due = t.Due, Created = t.Created, Version = t.Version, Priority = t.Priority, Position = t.Position, Assignee = t.Assignee!.Name, Labels = t.Labels.Select(l => l.Name).ToArray() }),
            "invoices" => db.Invoices.Select(i => new Row { Id = i.Id, Name = i.Name, Status = i.Status != "Sent" ? i.Status : i.Paid == i.Total ? "Paid" : i.Due < today ? "Overdue" : i.Paid > 0 ? "Partially Paid" : "Sent", Parent = i.Client.Name, ParentId = i.ClientId, ProjectId = i.ProjectId, Due = i.Due, Created = i.Created, Version = i.Version, Total = i.Total, Paid = i.Paid }),
            _ => throw new KeyNotFoundException()
        };
    }
    public static void ReadRoutes(this RouteGroupBuilder api)
    {
        api.MapGet("/{kind}", async (Desk db, string kind, string? q, string? status, string? sort, int? parent, int? project, int page = 1, int size = 10) =>
        {
            Validate(q, page, size);
            if (status?.Length > 32 || sort?.Length > 20) throw new ValidationException("Invalid filters.");
            var rows = db.Rows(kind);
            if (!string.IsNullOrWhiteSpace(q)) { q = q.ToLower(); rows = rows.Where(x => x.Name.ToLower().Contains(q) || x.Parent.ToLower().Contains(q)); }
            if (!string.IsNullOrEmpty(status)) rows = rows.Where(x => x.Status == status);
            if (parent.HasValue && kind != "clients") rows = rows.Where(x => x.ParentId == parent);
            if (project.HasValue && kind == "invoices") rows = rows.Where(x => x.ProjectId == project);
            var ordered = sort switch { "name" => rows.OrderBy(x => x.Name), "status" => rows.OrderBy(x => x.Status), "due" when kind != "clients" => rows.OrderBy(x => x.Due), "board" when kind == "tasks" => rows.OrderBy(x => x.Position), _ => rows.OrderByDescending(x => x.Created) };
            return new { count = await rows.CountAsync(), items = await ordered.ThenBy(x => x.Id).Skip((page - 1) * size).Take(size).ToArrayAsync() };
        });
        api.MapGet("/{kind}/{id:int}", async (string kind, int id, Changes changes, Desk db) =>
        {
            var record = await changes.Load(kind, id);
            var row = await db.Rows(kind).SingleAsync(x => x.Id == id);
            var bills = db.Invoices.Where(x => x.Status == "Sent" && (kind == "clients" ? x.ClientId == id : x.ProjectId == id));
            var totals = kind is "clients" or "projects" ? await bills.GroupBy(x => 1).Select(g => new { total = g.Sum(i => i.Total), paid = g.Sum(i => i.Paid) }).SingleOrDefaultAsync() : null;
            object details = record switch
            {
                Project p => new
                {
                    p.Id,
                    p.Name,
                    p.ClientId,
                    p.Start,
                    p.Due,
                    p.Priority,
                    p.Status,
                    p.Created,
                    p.Notes,
                    p.Version,
                    team = p.Team.Select(a => new { a.Id, a.Name })
                },
                Job j => new
                {
                    j.Id,
                    j.Name,
                    j.ProjectId,
                    j.AssigneeId,
                    j.Labels,
                    j.Due,
                    j.Priority,
                    j.Status,
                    j.Created,
                    j.Notes,
                    j.Version
                },
                _ => record
            };
            return new { record = details, row, totals };
        });
        api.MapGet("/options", async (Desk db) => new
        {
            clients = await db.Clients.OrderBy(x => x.Name).Select(x => new { x.Id, x.Name }).ToArrayAsync(),
            projects = await db.Projects.OrderBy(x => x.Name).Select(x => new { x.Id, x.Name, x.ClientId }).ToArrayAsync(),
            accounts = await db.Accounts.Where(x => x.Active).OrderBy(x => x.Name).Select(x => new { x.Id, x.Name }).ToArrayAsync()
        }).RequireAuthorization(p => p.RequireRole("Member", "Admin", "Owner"));
        api.MapGet("/search", async (Desk db, string q) =>
        {
            Validate(q, 1, 1); q = q.ToLowerInvariant();
            var results = new Dictionary<string, object>();
            foreach (var k in new[] { "clients", "projects", "tasks", "invoices" }) results[k] = await db.Rows(k).Where(r => r.Name.ToLower().Contains(q) || r.Parent.ToLower().Contains(q)).OrderBy(r => r.Name).Select(x => new { x.Id, x.Name, x.Parent }).Take(4).ToListAsync();
            return results;
        });
        api.MapGet("/activity", async (Desk db, ClaimsPrincipal u, string? q, string? kind, int? id, int page = 1) =>
        {
            Validate(q, page, 10); if (kind?.Length > 32) throw new ValidationException("Invalid filter."); var logs = db.Logs.AsQueryable();
            if (!u.IsInRole("Admin") && !u.IsInRole("Owner")) logs = logs.Where(x => x.Kind != "" && x.Kind != "accounts");
            if (!string.IsNullOrEmpty(kind)) logs = logs.Where(x => x.Kind == kind);
            if (id != null) logs = logs.Where(x => x.RecordId == id);
            if (!string.IsNullOrEmpty(q)) { q = q.ToLower(); logs = logs.Where(x => x.Action.ToLower().Contains(q) || x.Actor.ToLower().Contains(q)); }
            return new { count = await logs.CountAsync(), items = await logs.OrderByDescending(x => x.At).Skip((page - 1) * 10).Take(10).ToArrayAsync() };
        });
        api.MapGet("/notifications", async (Desk db, ClaimsPrincipal u) =>
        {
            var end = Today.AddDays(7); var uid = u.Id();
            return new
            {
                invoices = await db.Rows("invoices").Where(x => x.Status == "Overdue").OrderBy(x => x.Due).Take(6).ToArrayAsync(),
                tasks = await db.Tasks.Where(x => x.Status != "Completed" && (x.Due <= end || x.AssigneeId == uid)).OrderBy(x => x.Due).Select(x => new { x.Id, x.Name, x.Due, assigned = x.AssigneeId == uid }).Take(12).ToArrayAsync(),
                projects = await db.Rows("projects").Where(x => x.Status != "Completed" && x.Status != "Cancelled" && x.Due <= end).OrderBy(x => x.Due).Take(6).ToArrayAsync()
            };
        });
        api.MapGet("/overview", Overview);
    }
    static void Validate(string? q, int page, int size) { if (q?.Length > 100 || page is < 1 or > 100000 || size is < 1 or > 200) throw new ValidationException("Invalid search or page."); }
    static async Task<object> Overview(Desk db, int months = 6)
    {
        if (months is < 1 or > 24) throw new ValidationException("Choose 1–24 months.");
        var start = new DateOnly(Today.Year, Today.Month, 1).AddMonths(1 - months);
        var utc = start.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        var bills = db.Invoices.Where(x => x.Status == "Sent");
        var range = bills.Where(x => x.Issue >= start);
        var payments = db.Payments.Where(x => x.At >= utc);
        var issued = await range.GroupBy(x => new { x.Issue.Year, x.Issue.Month }).Select(g => new { g.Key.Year, g.Key.Month, value = g.Sum(x => x.Total) }).ToListAsync();
        var paid = await payments.GroupBy(x => new { x.At.Year, x.At.Month }).Select(g => new { g.Key.Year, g.Key.Month, value = g.Sum(x => x.Amount) }).ToListAsync();
        var jobs = await db.Tasks.Where(x => x.Completed >= utc).GroupBy(x => new { x.Completed!.Value.Year, x.Completed.Value.Month }).Select(g => new { g.Key.Year, g.Key.Month, value = g.Count() }).ToListAsync();
        var growth = await db.Clients.Where(x => x.Created >= utc).GroupBy(x => new { x.Created.Year, x.Created.Month }).Select(g => new { g.Key.Year, g.Key.Month, value = g.Count() }).ToListAsync();
        var today = Today;
        return new
        {
            hasClients = await db.Clients.AnyAsync(),
            hasTasks = await db.Tasks.AnyAsync(),
            trend = Enumerable.Range(0, months).Select(i => start.AddMonths(i)).Select(d => new { month = d.ToString("MMM yy", System.Globalization.CultureInfo.InvariantCulture), invoiced = issued.Find(x => x.Year == d.Year && x.Month == d.Month)?.value ?? 0, paid = paid.Find(x => x.Year == d.Year && x.Month == d.Month)?.value ?? 0, completed = jobs.Find(x => x.Year == d.Year && x.Month == d.Month)?.value ?? 0, clients = growth.Find(x => x.Year == d.Year && x.Month == d.Month)?.value ?? 0 }),
            revenue = await payments.SumAsync(x => x.Amount),
            invoiced = await range.SumAsync(x => x.Total),
            outstanding = await bills.SumAsync(x => x.Total - x.Paid),
            overdue = await bills.Where(x => x.Due < today).SumAsync(x => x.Total - x.Paid),
            clients = await db.Clients.CountAsync(x => x.Status == "Active"),
            projects = await db.Projects.CountAsync(x => x.Status == "In Progress"),
            tasks = await db.Tasks.CountAsync(x => x.Status != "Completed"),
            distribution = await db.Rows("invoices").Where(x => x.Created >= utc).GroupBy(x => x.Status).Select(g => new { name = g.Key, value = g.Count() }).ToListAsync(),
            byClient = await range.GroupBy(x => new { x.ClientId, x.Client.Name }).Select(g => new { name = g.Key.Name, value = g.Sum(x => x.Total) }).OrderByDescending(x => x.value).ToListAsync(),
            progress = await db.Rows("projects").OrderByDescending(x => x.Status == "In Progress").ThenBy(x => x.Due).Take(8).ToArrayAsync(),
            deadlines = await db.Rows("tasks").Where(x => x.Status != "Completed" && x.Due >= today).OrderBy(x => x.Due).Take(5).ToArrayAsync(),
            recent = await db.Rows("invoices").OrderByDescending(x => x.Created).Take(5).ToArrayAsync()
        };
    }
}
