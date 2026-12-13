public static class Seed
{
    public static async Task Initialize(Desk db, string? secret, bool demo)
    {
        await db.Database.MigrateAsync();
        if (await db.Businesses.AnyAsync()) return;
        db.Businesses.Add(new Business());
        if (await db.Accounts.AnyAsync()) { await db.SaveChangesAsync(); return; }
        if (!demo)
        {
            if (secret is not { Length: >= 16 and <= 128 }) throw new Exception("Set ADMIN_PASSWORD (16–128 characters)");
            db.Add(Auth.User("admin@example.test", secret, "Admin", "Alex Morgan"));
        }
        string[] clients = ["Orbit Studio", "Westline", "Pine & Co", "Archway", "Keystone", "Fieldwork", "Modular", "Ridge Labs", "Northstar", "Cobalt", "Lumen Works", "Forma Health", "Atlas Supply", "Juniper"];
        string[] names = ["Brand identity", "Storefront redesign", "Analytics portal", "Mobile checkout", "Customer research", "Design system", "Product launch", "Member dashboard", "Growth strategy", "iOS application", "Marketing site", "Patient portal", "Catalog refresh", "Motion toolkit"];
        var team = new[] { "Mia Chen", "Jon Bell", "Ava Khan" }.Select((n, i) => new Account { Name = n, Email = $"team{i}@example.test", Role = "Member" }).ToArray();
        var labels = new[] { "Design", "Research", "Engineering" }.Select(x => new Label { Name = x }).ToArray();
        var now = DateTime.UtcNow; var today = DateOnly.FromDateTime(now);
        for (int i = 0; i < clients.Length; i++)
        {
            var c = new Client { Name = clients[i], Status = i == 13 ? "Inactive" : "Active", Email = $"hello{i}@example.test", Contact = new[] { "Sam Lee", "June Hall", "Kate Wu", "Ray Fox" }[i % 4], Address = $"{20 + i} Park Avenue, Seattle", Created = now.AddDays(-375 + i * 27) };
            var p = new Project { Name = names[i], Client = c, Team = [team[i % 3]], Status = i < 8 ? "In Progress" : i < 11 ? "Completed" : i == 11 ? "On Hold" : "Planned", Due = today.AddDays(i * 3 + 1), Start = today.AddDays(-15), Priority = i % 3 == 0 ? "High" : "Medium", Notes = "Discovery, design and delivery for " + c.Name + "." };
            db.Add(p);
            for (int j = 0; j < 5; j++)
            {
                var done = p.Status == "Completed" || i < 8 && j < i % 4 + 1;
                db.Add(new Job { Name = new[] { "Prepare scope", "Map user journeys", "Review prototype", "Run accessibility checks", "Deliver final files" }[j] + " · " + c.Name, Project = p, Assignee = team[(i + j) % 3], Labels = [labels[j % 3]], Status = done ? "Completed" : Changes.Columns[(i + j) % 4], Position = (5 * i + j) * 1024, Completed = done ? now.AddDays(-i * 6 - j) : null, Due = today.AddDays(i + j - 2), Priority = j == 3 ? "High" : "Medium" });
            }
            db.Add(new Audit { Actor = team[i % 3].Name, Kind = "projects", Action = "Created " + p.Name, At = now.AddHours(-5 * i - 1) });
        }
        await db.SaveChangesAsync();
        var projects = await db.Projects.Include(x => x.Client).OrderBy(x => x.Id).ToListAsync();
        foreach (var a in db.Logs.Local) a.RecordId = projects.First(x => a.Action == "Created " + x.Name).Id;
        for (int i = 0; i < 72; i++)
        {
            var p = projects[(i * 5) % 14]; var issue = today.AddDays(-5 * i);
            var inv = new Invoice { Name = "INV-" + (1999 - i), Client = p.Client, Project = p, Issue = issue, Due = issue.AddDays(25), Created = now.AddDays(-5 * i), Status = i == 1 ? "Draft" : i == 15 ? "Void" : "Sent", Items = [new Item { Description = p.Name + " · Studio services", Quantity = 8 + i % 11, Price = 125 + i % 7 * 20 }, new Item { Description = "Project coordination", Price = 350, Quantity = 1 }], Tax = 5 };
            inv.Calculate();
            if (inv.Status == "Sent" && (i > 8 || i == 2 || i == 4))
            {
                inv.Paid = i == 2 ? 900 : inv.Total;
                inv.Payments.Add(new Payment { Amount = inv.Paid, At = inv.Created.AddDays(4) });
            }
            db.Add(inv);
        }
        await db.SaveChangesAsync();
    }
}
