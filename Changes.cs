public record Edit(string Name, string Status, int Version, string? Notes, string? Email, string? Contact, string? Phone, string? Website, string? Address, int ClientId, int? ProjectId, DateOnly? Start, DateOnly? Due, string Priority, int[]? Team, int? AssigneeId, string? Labels, DateOnly Issue, decimal Discount, decimal Tax, Line[]? Items);
public record Line(string Description, int Quantity, decimal Price);
public record Receipt(Guid Id, decimal Amount, int Version);
public record Move(string Status, int Version, int? Before);
public class Changes(Desk db, IHttpContextAccessor context)
{
    public static readonly string[] Columns = ["Backlog", "To Do", "In Progress", "In Review", "Completed"];
    public static bool Email(string? value) => value is { Length: <= 160 } && new EmailAddressAttribute().IsValid(value);
    public async Task Log(string kind, int id, string action)
    {
        db.Logs.Add(new Audit { Actor = context.HttpContext!.User.Identity!.Name!, Action = action, Kind = kind, RecordId = id });
        await db.SaveChangesAsync();
    }
    static void Check(bool ok, string msg = "Check the required fields and dates.") { if (!ok) throw new ValidationException(msg); }
    public async Task<Record> Load(string kind, int id) => (Record?)(kind switch
    {
        "clients" => await db.Clients.SingleOrDefaultAsync(x => x.Id == id),
        "projects" => await db.Projects.Include(x => x.Team).SingleOrDefaultAsync(x => x.Id == id),
        "tasks" => await db.Tasks.Include(x => x.Labels).Include(x => x.Assignee).SingleOrDefaultAsync(x => x.Id == id),
        "invoices" => await db.Invoices.Include(x => x.Items.OrderBy(i => i.Id)).Include(x => x.Payments).Include(x => x.Client).Include(x => x.Project).AsSplitQuery().SingleOrDefaultAsync(x => x.Id == id),
        _ => null
    }) ?? throw new KeyNotFoundException();
    static void Version(Record row, int version) { if (row.Version != version) throw new DbUpdateConcurrencyException(); }
    public async Task<IResult> Save(string kind, int? id, Edit input)
    {
        Record row = id.HasValue ? await Load(kind, id.Value) : kind switch { "clients" => new Client(), "projects" => new Project(), "tasks" => new Job(), "invoices" => new Invoice(), _ => throw new KeyNotFoundException() };
        Version(row, input.Version);
        var old = row.Status;
        if (row is not Invoice) { Check(!string.IsNullOrWhiteSpace(input.Name) && input.Name.Length <= 100); row.Name = input.Name.Trim(); }
        Check(input.Notes?.Length is null or <= 4000);
        row.Notes = input.Notes ?? "";
        if (row is Project or Job) Check(input.Priority is "Low" or "Medium" or "High" or "Urgent");
        if (row is Project or Invoice) Check(await db.Clients.AnyAsync(x => x.Id == input.ClientId), "Choose a client.");
        string assignment = "";
        switch (row)
        {
            case Client c:
                Check(Email(input.Email) && input.Status is "Active" or "Inactive" or "Archived" && input.Contact?.Length is null or <= 100 && input.Phone?.Length is null or <= 40 && input.Address?.Length is null or <= 300 && input.Website?.Length is null or <= 250);
                c.Email = input.Email!; c.Phone = input.Phone ?? ""; c.Contact = input.Contact ?? ""; c.Website = input.Website ?? ""; c.Address = input.Address ?? ""; break;
            case Project p:
                Check(input.Status is "Planned" or "In Progress" or "On Hold" or "Completed" or "Cancelled" && !(input.Start > input.Due));
                if (id != null && p.ClientId != input.ClientId) Check(!await db.Invoices.AnyAsync(x => x.ProjectId == id), "This project has linked invoices.");
                p.ClientId = input.ClientId; p.Start = input.Start; p.Due = input.Due; p.Priority = input.Priority;
                var ids = input.Team ?? []; Check(ids.Length <= 50);
                p.Team = await db.Accounts.Where(x => x.Active && ids.Contains(x.Id)).ToListAsync(); Check(p.Team.Count == ids.Length); break;
            case Job j:
                Check(Columns.Contains(input.Status) && await db.Projects.AnyAsync(x => x.Id == input.ProjectId), "Choose a project and status.");
                j.ProjectId = input.ProjectId!.Value; j.Due = input.Due; j.Priority = input.Priority;
                if (input.AssigneeId != j.AssigneeId)
                {
                    j.Assignee = input.AssigneeId == null ? null : await db.Accounts.SingleOrDefaultAsync(a => a.Active && a.Id == input.AssigneeId) ?? throw new ValidationException("Unknown assignee.");
                    assignment = j.Assignee == null ? " · unassigned" : " · assigned to " + j.Assignee.Name;
                }
                if (old != input.Status) { j.Completed = input.Status == "Completed" ? DateTime.UtcNow : null; j.Position = await EndPosition(input.Status); }
                var labels = (input.Labels ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Distinct().ToList();
                Check(labels.Count <= 8 && labels.All(x => x.Length <= 30), "Use up to eight short labels.");
                var existing = await db.Set<Label>().Where(x => labels.Contains(x.Name)).ToListAsync();
                j.Labels = labels.Select(n => existing.Find(x => x.Name == n) ?? new Label { Name = n }).ToList(); break;
            case Invoice b:
                Check(old is "" or "Draft" && input.Status is "Draft" or "Sent", "Only drafts can be edited.");
                Check(input.Issue != default && input.Issue <= input.Due && input.Due != null && input.Issue <= DateOnly.FromDateTime(DateTime.UtcNow));
                Check(input.ProjectId == null || await db.Projects.AnyAsync(x => x.Id == input.ProjectId && x.ClientId == input.ClientId), "Project must belong to this client.");
                Check(input.Items is { Length: > 0 and <= 50 } && input.Items.All(x => x != null && !string.IsNullOrWhiteSpace(x.Description) && x.Description.Length <= 180 && x.Quantity is > 0 and <= 10000 && Money(x.Price) && x.Price <= 10000000) && input.Discount <= 5000000000000m && Money(input.Discount) && Money(input.Tax) && input.Tax <= 100, "Check line items, discount and tax.");
                if (id == null)
                {
                    do { b.Name = "INV-" + db.Current.NextInvoice++; } while (await db.Invoices.AnyAsync(x => x.Name == b.Name));
                }
                b.ClientId = input.ClientId; b.ProjectId = input.ProjectId; b.Issue = input.Issue; b.Due = input.Due!.Value; b.Tax = input.Tax; b.Discount = input.Discount;
                b.Items = input.Items!.Select(i => new Item { Description = i.Description, Quantity = i.Quantity, Price = i.Price }).ToList();
                b.Calculate(); Check(b.Total > 0, "Total must be positive."); break;
        }
        row.Status = input.Status;
        if (id == null) db.Add(row); else db.Entry(row).Property(x => x.Updated).IsModified = true;
        await db.SaveChangesAsync();
        await Log(kind, row.Id, (id == null ? "Created " : "Updated ") + row.Name + (old == row.Status ? "" : " · " + row.Status) + assignment);
        return Results.Ok(new { row.Id });
    }
    static bool Money(decimal value) => value >= 0 && decimal.Round(value, 2) == value;
    public async Task Pay(int id, Receipt data)
    {
        var bill = (Invoice)await Load("invoices", id);
        Version(bill, data.Version);
        Check(data.Id != Guid.Empty && Money(data.Amount) && data.Amount > 0 && bill.Status == "Sent" && data.Amount <= bill.Total - bill.Paid, "Check payment amount and remaining balance.");
        if (bill.Payments.Any(x => x.Id == data.Id)) throw new DbUpdateConcurrencyException();
        bill.Paid += data.Amount; bill.Payments.Add(new Payment { WorkspaceId = db.Tenant, Id = data.Id, Amount = data.Amount });
        db.Entry(bill.Payments.Last()).State = EntityState.Added;
        await Log("invoices", id, $"Recorded ${data.Amount:F2} on {bill.Name}");
    }
    public async Task Void(int id, int version)
    {
        var b = (Invoice)await Load("invoices", id); Version(b, version);
        Check(b.Paid == 0 && b.Status != "Void", "Paid or void invoices cannot be voided."); b.Status = "Void"; await Log("invoices", id, "Voided " + b.Name);
    }
    public async Task Delete(string kind, int id, int version)
    {
        var row = await Load(kind, id); Version(row, version);
        Check(row is not Invoice || row.Status == "Draft", "Only draft invoices can be deleted.");
        db.Remove(row); await Log(kind, id, "Deleted " + row.Name);
    }
    async Task<long> EndPosition(string status) => (await db.Tasks.Where(t => t.Status == status).MaxAsync(t => (long?)t.Position) ?? 0) + 1024;
    public async Task Reorder(int id, Move move)
    {
        Check(Columns.Contains(move.Status));
        var job = (Job)await Load("tasks", id); Version(job, move.Version);
        var list = await db.Tasks.Where(x => x.Status == move.Status && x.Id != id).OrderBy(x => x.Position).ThenBy(x => x.Id).ToListAsync();
        var at = move.Before == null ? list.Count : list.FindIndex(x => x.Id == move.Before); Check(at >= 0);
        if (job.Status != move.Status) job.Completed = move.Status == "Completed" ? DateTime.UtcNow : null;
        job.Status = move.Status; list.Insert(at, job);
        for (int i = 0; i < list.Count; i++) list[i].Position = (i + 1) * 1024;
        db.Entry(job).Property(x => x.Updated).IsModified = true;
        await Log("tasks", id, "Moved " + job.Name + " · " + job.Status);
    }
}
public static class WriteApi
{
    public static void WriteRoutes(this RouteGroupBuilder api)
    {
        var write = api.MapGroup("").RequireAuthorization(p => p.RequireRole("Member", "Admin", "Owner"));
        foreach (var kind in new[] { "clients", "projects", "tasks", "invoices" })
        {
            var routes = write.MapGroup("/" + kind);
            if (kind == "invoices") routes.RequireAuthorization(p => p.RequireRole("Admin", "Owner"));
            routes.MapPost("", (Edit data, Changes changes) => changes.Save(kind, null, data));
            routes.MapPut("/{id:int}", (int id, Edit data, Changes changes) => changes.Save(kind, id, data));
            routes.MapDelete("/{id:int}", (int id, int version, Changes changes) => changes.Delete(kind, id, version)).RequireAuthorization(p => p.RequireRole("Admin", "Owner"));
        }
        write.MapPut("/tasks/{id:int}/move", (int id, Move data, Changes changes) => changes.Reorder(id, data));
        var billing = write.MapGroup("/invoices/{id:int}").RequireAuthorization(p => p.RequireRole("Admin", "Owner"));
        billing.MapPost("/payments", (int id, Receipt data, Changes changes) => changes.Pay(id, data));
        billing.MapPost("/void", (int id, int version, Changes changes) => changes.Void(id, version));
    }
}

