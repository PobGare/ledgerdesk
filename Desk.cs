using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Identity;
using System.ComponentModel.DataAnnotations;

public class Account {
    public int Id {get;set;}
    public required string Email {get;set;}
    public required string Role {get;set;}
    public string Hash {get;set;}="";
}
public record Login(string Email,string Password,string? Role);
public class Entry {
    public int Id {get;set;}
    public required string Kind {get;set;}
    public required string Name {get;set;}
    public required string Status {get;set;}
    public int? ParentId {get;set;}
    public Entry? Parent {get;set;}
    public decimal? Amount {get;set;}
    public DateOnly? Due {get;set;}
    public string? Email {get;set;}
}
public record Edit(string Name,string Status,int? ParentId,decimal? Amount,DateOnly? Due,string? Email);
public class Audit {
    public int Id {get;set;}
    public required string Actor {get;set;}
    public required string Action {get;set;}
    public DateTime At {get;set;}=DateTime.UtcNow;
}
public class Desk(DbContextOptions<Desk> options):DbContext(options) {
    public DbSet<Entry> Entries => Set<Entry>();
    public DbSet<Account> Accounts => Set<Account>();
    public DbSet<Audit> Logs => Set<Audit>();
    protected override void OnModelCreating(ModelBuilder m){
        m.Entity<Account>().HasIndex(x=>x.Email).IsUnique();
        m.Entity<Entry>().HasOne(x=>x.Parent).WithMany().HasForeignKey(x=>x.ParentId).OnDelete(DeleteBehavior.Restrict);
        m.Entity<Entry>().Property(x=>x.Amount).HasPrecision(12,2);
    }
    public static readonly Dictionary<string,string[]> States=new(){
        ["clients"]=["Active","Inactive"], ["projects"]=["In progress","Planned","Complete"],
        ["tasks"]=["To do","Doing","Done"], ["invoices"]=["Unpaid","Paid","Void"]
    };
    public static bool ValidEmail(string? email)=> email is {Length:<=160} && new EmailAddressAttribute().IsValid(email);
    public void AddUser(string email,string password,string role){
        var a=new Account{Email=email,Role=role};
        a.Hash=new PasswordHasher<Account>().HashPassword(a,password);
        Accounts.Add(a);
    }
    public async Task<string?> Validate(string kind,Edit e){
        if(string.IsNullOrWhiteSpace(e.Name)||e.Name.Length>90||!States[kind].Contains(e.Status)) return "Check the name and status.";
        if(kind=="clients")return ValidEmail(e.Email)&&e.ParentId==null?null:"A valid client email is required.";
        var target=kind=="tasks"?"projects":"clients";
        if(e.ParentId==null||!await Entries.AnyAsync(x=>x.Id==e.ParentId&&x.Kind==target))return "Select a valid related record.";
        if(kind=="invoices"&&(e.Amount is not (>0 and <=9999999999m)||decimal.Round(e.Amount.Value,2)!=e.Amount||e.Due==null))return "Enter a positive USD amount and due date.";
        return null;
    }
    public async Task Seed(string password){
        await Database.EnsureCreatedAsync();
        if(await Accounts.AnyAsync())return;
        AddUser("admin@example.test",password,"Admin");
        string[] jobs=["Brand identity","Storefront redesign","Analytics portal","Mobile checkout","Customer research","Design system","Product launch","Member dashboard"];
        int i=0;
        foreach(var name in new[]{"Orbit Studio","Westline","Pine & Co","Archway","Keystone","Fieldwork","Modular","Ridge Labs"}){
            var client=new Entry{Kind="clients",Name=name,Status="Active",Email=$"team{i}@example.test"};
            var project=new Entry{Kind="projects",Name=jobs[i],Parent=client,Status=States["projects"][i%3]};
            Entries.AddRange(client,project,new Entry{Kind="invoices",Name=$"INV-{1042+i}",Parent=client,Amount=1200+350*i,Due=DateOnly.FromDateTime(DateTime.UtcNow).AddDays(i*4-9),Status=i%3==1?"Unpaid":"Paid"});
            foreach(var task in new[]{"Prepare scope","Review prototype","Deliver files"})
                Entries.Add(new Entry{Kind="tasks",Name=task,Parent=project,Status=project.Status=="Complete"?"Done":task=="Prepare scope"?"Done":"To do"});
            i++;
        }
        Logs.Add(new Audit{Actor="System",Action="Created fictional demo workspace"});
        await SaveChangesAsync();
    }
}
