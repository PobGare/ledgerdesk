using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using System.Security.Claims;
using Microsoft.AspNetCore.RateLimiting;

var builder=WebApplication.CreateBuilder(args);
var config=builder.Configuration;
builder.Services.AddDbContext<Desk>(o=>o.UseNpgsql(config["DATABASE"]??throw new Exception("Set DATABASE")));
builder.Services.AddAuthentication("desk").AddCookie("desk",o=>{
    o.Cookie.Name="ledgerdesk";
    o.Cookie.SameSite=SameSiteMode.Strict;
    o.Cookie.SecurePolicy=builder.Environment.IsDevelopment()?CookieSecurePolicy.SameAsRequest:CookieSecurePolicy.Always;
    o.ExpireTimeSpan=TimeSpan.FromHours(4);
    o.Events.OnRedirectToLogin=c=>{c.Response.StatusCode=401;return Task.CompletedTask;};
    o.Events.OnRedirectToAccessDenied=c=>{c.Response.StatusCode=403;return Task.CompletedTask;};
});
builder.Services.AddAuthorization();
builder.Services.AddRateLimiter(o=>{
    o.RejectionStatusCode=429;
    o.AddFixedWindowLimiter("login",x=>{x.Window=TimeSpan.FromMinutes(1);x.PermitLimit=30;});
});
builder.Services.AddProblemDetails();
var app=builder.Build();
using(var scope=app.Services.CreateScope()){
    var secret=config["ADMIN_PASSWORD"];
    if(secret is not {Length:>=16})throw new Exception("Set ADMIN_PASSWORD (16+ characters)");
    await scope.ServiceProvider.GetRequiredService<Desk>().Seed(secret);
}
app.UseExceptionHandler();
app.Use(async(c,next)=>{
    c.Response.Headers.ContentSecurityPolicy="default-src 'self'; frame-ancestors 'none'; base-uri 'none'";
    c.Response.Headers.XContentTypeOptions="nosniff";
    if(c.Request.Path.StartsWithSegments("/api")){
        c.Response.Headers.CacheControl="no-store";
        if(c.Request.Method!="GET"&&c.Request.Headers["X-Desk"]!="1"){c.Response.StatusCode=400;return;}
    }
    await next();
});
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();
app.MapGet("/health",()=>Results.Ok());
app.MapPost("/api/login",async Task<IResult>(Login input,Desk db,HttpContext ctx)=>{
    var email=input.Email?.Trim().ToLowerInvariant();
    var user=await db.Accounts.SingleOrDefaultAsync(a=>a.Email==email);
    if(user==null||input.Password is not {Length:<=128}||new PasswordHasher<Account>().VerifyHashedPassword(user,user.Hash,input.Password)==PasswordVerificationResult.Failed)return Results.Unauthorized();
    await ctx.SignInAsync("desk",new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.Name,user.Email),new Claim(ClaimTypes.Role,user.Role)],"desk")));
    db.Logs.Add(new Audit{Actor=user.Email,Action="Signed in"});
    await db.SaveChangesAsync();
    return Results.Ok();
}).RequireRateLimiting("login");
app.MapPost("/api/demo",async (HttpContext ctx)=>{
    await ctx.SignInAsync("desk",new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.Name,"visitor@example.test"),new Claim(ClaimTypes.Role,"Viewer")],"desk")));
    return Results.Ok();
});
var api=app.MapGroup("/api").RequireAuthorization();
api.MapPost("/logout",(HttpContext c)=>c.SignOutAsync("desk"));
api.MapGet("/me",(ClaimsPrincipal u)=>new {email=u.Identity!.Name,viewer=u.IsInRole("Viewer"),admin=u.IsInRole("Admin"),states=Desk.States});
api.MapPost("/accounts",async Task<IResult>(Login data,Desk db,ClaimsPrincipal u)=>{
    if(!u.IsInRole("Admin"))return Results.Forbid();
    if(!Desk.ValidEmail(data.Email)||data.Password is not {Length:>=12 and <=128}||data.Role is not ("Admin" or "Member"))return Results.BadRequest("Check email, role and password (12–128 characters).");
    var email=data.Email.Trim().ToLowerInvariant();
    db.AddUser(email,data.Password,data.Role);
    return await Save(db,u,"Added "+data.Role+" "+email);
});
api.MapGet("/overview",async(Desk db)=>{
    var rows=db.Entries;
    var invoices=rows.Where(x=>x.Kind=="invoices");
    return new {
        paid=await invoices.Where(x=>x.Status=="Paid").SumAsync(x=>x.Amount),
        unpaid=await invoices.Where(x=>x.Status=="Unpaid").SumAsync(x=>x.Amount),
        clients=await rows.CountAsync(x=>x.Kind=="clients"&&x.Status=="Active"),
        tasks=await rows.CountAsync(x=>x.Kind=="tasks"&&x.Status!="Done"),
        projects=await rows.Where(x=>x.Kind=="projects").OrderByDescending(x=>x.Id).Select(x=>new{x.Name,client=x.Parent!.Name,x.Status,
            done=rows.Count(t=>t.ParentId==x.Id&&t.Status=="Done"),total=rows.Count(t=>t.ParentId==x.Id)}).Take(6).ToListAsync(),
        balances=await invoices.Where(x=>x.Status=="Unpaid").OrderBy(x=>x.Due).Select(x=>new{x.Name,x.Amount,x.Due,client=x.Parent!.Name}).Take(6).ToListAsync()
    };
});
api.MapGet("/options/{kind}",(string kind,Desk db)=>db.Entries.Where(x=>x.Kind==kind).OrderBy(x=>x.Name).Select(x=>new{x.Id,x.Name}).ToListAsync());
api.MapGet("/{kind}",async Task<IResult>(string kind,Desk db,ClaimsPrincipal u,string? q,string? status,int page=1)=>{
    if(page<1||page>100000||q?.Length>100)return Results.BadRequest();
    int skip=(page-1)*10;
    q=q?.ToLowerInvariant()??"";
    if(kind=="activity"||kind=="accounts"){
        if(!u.IsInRole("Admin"))return Results.Forbid();
        if(kind=="accounts"){
            var users=db.Accounts.Where(x=>x.Email.Contains(q));
            return Results.Ok(new{count=await users.CountAsync(),items=await users.OrderBy(x=>x.Email).Skip(skip).Take(10).Select(x=>new{x.Id,x.Email,x.Role}).ToArrayAsync()});
        }
        var logs=db.Logs.Where(x=>x.Action.ToLower().Contains(q)||x.Actor.Contains(q));
        return Results.Ok(new{count=await logs.CountAsync(),items=await logs.OrderByDescending(x=>x.Id).Skip(skip).Take(10).ToArrayAsync()});
    }
    if(!Desk.States.ContainsKey(kind))return Results.NotFound();
    var rows=db.Entries.Where(x=>x.Kind==kind&&(string.IsNullOrEmpty(status)||x.Status==status)&&(x.Name.ToLower().Contains(q)||x.Parent!.Name.ToLower().Contains(q)||x.Email!.ToLower().Contains(q)));
    return Results.Ok(new{count=await rows.CountAsync(),items=await rows.OrderByDescending(x=>x.Id).Skip(skip).Take(10).Select(x=>new{x.Id,x.Name,x.ParentId,parent=x.Parent!.Name,x.Status,x.Amount,x.Due,x.Email}).ToArrayAsync()});
});
api.MapPost("/{kind}",(string kind,Edit edit,Desk db,ClaimsPrincipal u)=>Change(kind,null,edit,db,u));
api.MapPut("/{kind}/{id:int}",(string kind,int id,Edit edit,Desk db,ClaimsPrincipal u)=>Change(kind,id,edit,db,u));
api.MapDelete("/{kind}/{id:int}",async Task<IResult>(string kind,int id,Desk db,ClaimsPrincipal u)=>{
    if(!u.IsInRole("Admin"))return Results.Forbid();
    var row=await db.Entries.FirstOrDefaultAsync(x=>x.Id==id&&x.Kind==kind);
    if(row==null)return Results.NotFound();
    db.Remove(row);
    return await Save(db,u,$"Deleted {kind} #{id} {row.Name}");
});
app.Run();
static async Task<IResult> Change(string kind,int? id,Edit edit,Desk db,ClaimsPrincipal u){
    if(!Desk.States.ContainsKey(kind))return Results.NotFound();
    if(u.IsInRole("Viewer")||kind=="invoices"&&!u.IsInRole("Admin"))return Results.Forbid();
    if(await db.Validate(kind,edit) is string error)return Results.BadRequest(error);
    var row=id==null?new Entry{Kind=kind,Name="",Status=""}:await db.Entries.FirstOrDefaultAsync(x=>x.Id==id&&x.Kind==kind);
    if(row==null)return Results.NotFound();
    if(id==null)db.Add(row);
    var before=row.Status;
    row.Name=edit.Name.Trim();row.Status=edit.Status;row.ParentId=edit.ParentId;
    row.Email=kind=="clients"?edit.Email:null;
    row.Amount=kind=="invoices"?edit.Amount:null;row.Due=edit.Due;
    return await Save(db,u,$"{(id==null?"Created":"Updated")} {kind} {row.Name} {before} to {row.Status}",row);
}
static async Task<IResult> Save(Desk db,ClaimsPrincipal user,string action,Entry? row=null){
    db.Logs.Add(new Audit{Actor=user.Identity!.Name!,Action=action});
    try{await db.SaveChangesAsync();return Results.Ok(new{id=row?.Id});}
    catch(DbUpdateException){return Results.Conflict("Check for duplicate accounts or linked records.");}
}
