using System.Text.Json.Serialization;
public class Account
{
    public int Id { get; set; }
    public string Email { get; set; } = "";
    public string Role { get; set; } = "Member";
    [JsonIgnore] public string Hash { get; set; } = "";
    public string Name { get; set; } = "";
    [JsonIgnore] public int Stamp { get; set; }
}
public class Business
{
    public int Id { get; set; }
    public string Name { get; set; } = "Forma Studio";
    public string Address { get; set; } = "45 Market Street, Portland, OR";
    public string Email { get; set; } = "studio@example.test";
}
public class Audit
{
    public int Id { get; set; }
    public string Actor { get; set; } = "";
    public string Action { get; set; } = "";
    public string Kind { get; set; } = "";
    public int RecordId { get; set; }
    public DateTime At { get; set; } = DateTime.UtcNow;
}
public abstract class Record
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string Status { get; set; } = "";
    public string Notes { get; set; } = "";
    public DateTime Created { get; set; } = DateTime.UtcNow;
    public DateTime Updated { get; set; } = DateTime.UtcNow;
    [ConcurrencyCheck] public int Version { get; set; }
}
public class Client : Record
{
    public string Contact { get; set; } = "";
    public string Phone { get; set; } = "";
    public string Website { get; set; } = "";
    public string Address { get; set; } = "";
    public string Email { get; set; } = "";
}
public class Project : Record
{
    public int ClientId { get; set; }
    [JsonIgnore] public Client Client { get; set; } = null!;
    public List<Account> Team { get; set; } = [];
    public DateOnly? Start { get; set; }
    public DateOnly? Due { get; set; }
    public string Priority { get; set; } = "Medium";
}
public class Label { public int Id { get; set; } public string Name { get; set; } = ""; }
public class Job : Record
{
    public int ProjectId { get; set; }
    [JsonIgnore] public Project Project { get; set; } = null!;
    public int? AssigneeId { get; set; }
    public Account? Assignee { get; set; }
    public DateOnly? Due { get; set; }
    public DateTime? Completed { get; set; }
    public string Priority { get; set; } = "Medium";
    public long Position { get; set; }
    public List<Label> Labels { get; set; } = [];
}
public class Invoice : Record
{
    public int ClientId { get; set; }
    public Client Client { get; set; } = null!;
    public int? ProjectId { get; set; }
    public Project? Project { get; set; }
    public DateOnly Issue { get; set; }
    public DateOnly Due { get; set; }
    public List<Item> Items { get; set; } = [];
    public List<Payment> Payments { get; set; } = [];
    public decimal Discount { get; set; }
    public decimal Tax { get; set; }
    public decimal Subtotal { get; set; }
    public decimal Total { get; set; }
    public decimal Paid { get; set; }
    public void Calculate()
    {
        Subtotal = Items.Sum(i => i.Quantity * i.Price);
        Total = decimal.Round((Subtotal - Discount) * (1 + Tax / 100), 2, MidpointRounding.AwayFromZero);
    }
}
public class Item
{
    public int Id { get; set; }
    public int InvoiceId { get; set; }
    public string Description { get; set; } = "";
    public int Quantity { get; set; }
    public decimal Price { get; set; }
}
public class Payment
{
    public Guid Id { get; set; }
    public int InvoiceId { get; set; }
    public decimal Amount { get; set; }
    public DateTime At { get; set; } = DateTime.UtcNow;
}
